"""Hold the Work home lock and retire children when Electron's pipe closes."""
from contextlib import closing
from datetime import UTC, datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import resource
import secrets
import select
import signal
import socket
import subprocess
import sys
import tempfile
import time


def publish(kind, **values):
    print(json.dumps(dict(kind=kind, **values)), flush=True)


class MainHeartbeat:
    """Count only contiguous, awake time. A suspended observer isn't evidence against its parent."""
    def __init__(self):
        self.previous = None
        self.missed = 0

    def tick(self, now, wall, received):
        if self.previous is not None:
            elapsed = now - self.previous[0]
            skew = wall - self.previous[1] - elapsed
            if received or not 0 <= elapsed <= 7 or abs(skew) > 1:
                self.missed = 0
            else:
                self.missed += elapsed
        self.previous = (now, wall)
        return self.missed >= 60

    def resume(self, now, wall):
        """Our own bounded pause (sampling) is neither a missed beat nor a suspended observer. Sleep still is."""
        elapsed = now - self.previous[0]
        if not 0 <= elapsed <= 45 or abs(wall - self.previous[1] - elapsed) > 1:
            self.missed = 0
        self.previous = (now, wall)


def work_idle(homes):
    """Same active projection as Work's recovery index. Unknown or locked is busy."""
    import sqlite3
    for home in homes:
        path = Path(home) / "userdata" / "statev2.sqlite"
        try:
            with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=0.25)) as db:
                if db.execute("SELECT 1 FROM orchestration_v2_projection_runs "
                              "WHERE status IN ('queued','preparing','starting','running','waiting') LIMIT 1").fetchone():
                    return False
        except (sqlite3.Error, OSError, ValueError):
            return False
    return True


def reserve_restart(marker, now):
    # Persist the circuit breaker across app launches. If it can't be recorded, don't kill.
    try:
        if now - marker.lstat().st_mtime < 900:
            return False
    except FileNotFoundError:
        pass
    with tempfile.NamedTemporaryFile(dir=marker.parent, delete=False) as handle:
        handle.write(b"main_watchdog_restart\n")
    os.replace(handle.name, marker)
    return True


def watch_main(parent, logs):
    # An independent process, never the owner of Work's lock or any of its children.
    bundle = Path(__file__).resolve().parents[3]
    if parent <= 1 or bundle.suffix != ".app" or sys.platform != "darwin":
        return
    observer = MainHeartbeat()
    pending = b""
    homes = None
    diagnosed = False
    idle_since = None

    def record(event):
        try:
            fd = os.open(logs / "main-watchdog.log", os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
            with os.fdopen(fd, "a") as log:
                log.write(f"{datetime.now(UTC).isoformat()} pid={parent} {event}\n")
        except OSError:
            pass

    while os.getppid() == parent:
        readable = select.select([0], [], [], 3)[0]
        if readable:
            chunk = os.read(0, 65536)
            if not chunk:
                return  # explicit quit, update or ordinary parent exit
            pending += chunk
            while b"\n" in pending:
                frame, pending = pending.split(b"\n", 1)
                homes = json.loads(frame)
        now, wall = time.monotonic(), time.time()
        if not observer.tick(now, wall, bool(readable)):
            idle_since = None
            diagnosed = False
            continue
        if homes is None or pending:
            continue
        if not diagnosed:
            diagnosed = True
            record("main_heartbeat_lost awake_s=60")
            sample = None
            try:
                with tempfile.NamedTemporaryFile(dir=logs, delete=False) as handle:
                    sample = handle.name
                # A first, cold sample of Electron takes well over ten seconds to symbolicate.
                subprocess.run(["/usr/bin/sample", str(parent), "1", "-file", sample],
                               timeout=30, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                os.replace(sample, logs / "main-watchdog.sample")
            except (OSError, subprocess.SubprocessError):
                record("main_sample_failed")
                try:
                    if sample:
                        os.unlink(sample)
                except OSError:
                    pass
            # Sampling outlasts one tick. Counting it as a suspended observer would reset the
            # window after every diagnosis and the frozen app would never be restarted.
            observer.resume(time.monotonic(), time.time())
            continue
        if not work_idle(homes):
            if idle_since is not False:
                record("restart_deferred work_busy_or_unknown")
            idle_since = False
            continue
        if not idle_since:
            idle_since = now
        if now - idle_since < 15:
            continue
        try:
            if not reserve_restart(logs / ".main-restart", wall):
                continue
        except OSError:
            record("restart_deferred storage_unavailable")
            idle_since = None
            continue
        # Recheck after file I/O. Never act on a delayed heartbeat, EOF, a wake jump, or a recycled PID.
        record("main_restart_requested work_idle")
        if (not work_idle(homes) or time.monotonic() - now > 1 or abs(time.time() - wall) > 1
                or select.select([0], [], [], 0)[0] or os.getppid() != parent):
            continue
        with closing(select.kqueue()) as queue:
            event = select.kevent(parent, filter=select.KQ_FILTER_PROC, flags=select.KQ_EV_ADD,
                                  fflags=select.KQ_NOTE_EXIT)
            queue.control([event], 0, 0)
            if os.getppid() != parent:
                return
            os.kill(parent, signal.SIGTERM)
            if not queue.control(None, 1, 5):
                if (time.monotonic() - now > 7 or abs(time.time() - wall) > 7 or not work_idle(homes)
                        or select.select([0], [], [], 0)[0] or os.getppid() != parent):
                    continue
                os.kill(parent, signal.SIGKILL)
                if not queue.control(None, 1, 10):
                    record("main_exit_unconfirmed")
                    return
        record("main_relaunch")
        for _attempt in range(3):
            try:
                subprocess.run(["/usr/bin/open", str(bundle)], timeout=15, check=True)
                return
            except (OSError, subprocess.SubprocessError):
                # LaunchServices may still be retiring the instance that just exited (-600).
                record("main_relaunch_retry")
                time.sleep(2)
        return


def processes():
    output = subprocess.check_output(
        ["/bin/ps", "-axo", "pid=,ppid=,rss=,lstart="], text=True, timeout=5,
    )
    return {int(pid): (int(parent), int(rss), started) for pid, parent, rss, started in
            (line.split(maxsplit=3) for line in output.splitlines() if line.strip())}


OWNER_VARIABLE = "ATUM_WORK_OWNER"
ATTEMPT_VARIABLE = "ATUM_WORK_ATTEMPT"


def tagged(token, variable=OWNER_VARIABLE):
    """Pids whose environment carries this supervisor's owner (or attempt) token.

    A helper that detaches (setsid, a double fork) is reparented to launchd and leaves the leader's process tree, so a
    walk down from the leaders cannot find it. Every child is started with the token in its environment and a
    descendant inherits it, so the token names the helper wherever it went. (Environment of Apple platform binaries is
    hidden from `ps`; none of the shipped helpers is one.)
    """
    output = subprocess.check_output(["/bin/ps", "-axwwE", "-o", "pid=,command="], text=True, timeout=3)
    needle = f"{variable}={token}"
    found = set()
    for line in output.splitlines():
        if needle in line:
            head = line.split(maxsplit=1)[0]
            if head.isdigit():
                found.add(int(head))
    found.discard(os.getpid())
    return found


class Children:
    def __init__(self):
        self.leaders = []
        self.seen = {}
        self.token = secrets.token_hex(16)
        self.tagged_at = 0.0
        self.scanned_at = 0.0
        self.rss = 0

    def start(self, argv, env, cwd, stdout=subprocess.DEVNULL, pass_fds=()):
        env = {**env, OWNER_VARIABLE: self.token}
        child = subprocess.Popen(argv, cwd=cwd, env=env, start_new_session=True,
                                 stdin=subprocess.DEVNULL, stdout=stdout, stderr=subprocess.DEVNULL,
                                 pass_fds=pass_fds)
        self.leaders.append(child)
        return child

    def scan(self, force=False):
        now = time.monotonic()
        if not force and now - self.scanned_at < 2:
            return self.rss
        self.scanned_at = now
        try:
            table = processes()
        except (OSError, subprocess.SubprocessError):
            # A busy host may not schedule ps before its deadline. Keep the
            # last ownership snapshot; a missed observation is not child death.
            return self.rss
        owned = {child.pid for child in self.leaders if child.returncode is None and child.pid in table}
        owned.update(pid for pid, started in self.seen.items()
                     if pid in table and table[pid][2] == started)
        now = time.monotonic()
        if force or now - self.tagged_at >= 2:
            # Detached helpers, found by the token they inherited (rate limited: it reads every environment).
            self.tagged_at = now
            try:
                owned.update(pid for pid in tagged(self.token) if pid in table)
            except (OSError, subprocess.SubprocessError):
                pass
        while True:
            descendants = {pid for pid, (parent, _, _) in table.items() if parent in owned}
            if descendants <= owned:
                break
            owned.update(descendants)
        self.seen = {pid: table[pid][2] for pid in owned if pid in table}
        self.rss = sum(table[pid][1] for pid in self.seen)
        return self.rss

    def retire_leader(self, child, attempt_token=None):
        """Retire a single failed leader and its entire process group (plus any detached helpers)."""
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=0.6)
            except subprocess.TimeoutExpired:
                pass
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
        detached_pids = set()
        if attempt_token:
            try:
                for pid in tagged(attempt_token, ATTEMPT_VARIABLE):
                    detached_pids.add(pid)
                    try:
                        os.kill(pid, signal.SIGKILL)
                    except (ProcessLookupError, PermissionError):
                        pass
            except (OSError, subprocess.SubprocessError):
                pass
        deadline = time.monotonic() + 0.5
        pgroup_alive = True
        while time.monotonic() < deadline:
            if pgroup_alive:
                try:
                    os.killpg(child.pid, 0)
                except (ProcessLookupError, PermissionError):
                    pgroup_alive = False
            still_alive = set()
            for pid in detached_pids:
                try:
                    os.kill(pid, 0)
                    still_alive.add(pid)
                except (ProcessLookupError, PermissionError):
                    pass
            detached_pids = still_alive
            if not pgroup_alive and not detached_pids:
                break
            time.sleep(0.02)
        try:
            self.leaders.remove(child)
        except ValueError:
            pass
        self.seen.pop(child.pid, None)
        for pid in detached_pids:
            self.seen.pop(pid, None)

    def stop(self):
        try:
            self.scan(force=True)
        except (OSError, subprocess.SubprocessError):
            pass
        for child in reversed(self.leaders):
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=0.6)
                except subprocess.TimeoutExpired:
                    pass
            # Retire descendants that stayed in this process group as well.
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        try:
            table = processes()
        except (OSError, subprocess.SubprocessError):
            return
        for pid, started in self.seen.items():
            if pid in table and table[pid][2] == started:
                try:
                    os.kill(pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
        # A helper that detached while the leaders were stopping: the token still names it.
        try:
            for pid in tagged(self.token):
                if pid in table:
                    try:
                        os.kill(pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
        except (OSError, subprocess.SubprocessError):
            pass


def choose_port(preferred=None):
    """Try the account's preferred loopback port first; fall back to port 0 on any bind failure."""
    if isinstance(preferred, int) and not isinstance(preferred, bool) and 1 <= preferred <= 65535:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
                probe.bind(("127.0.0.1", preferred))
                return probe.getsockname()[1], True
        except OSError:
            pass
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1], False


def _sidecar_registered_pid(t3_home, expected_pid):
    if not t3_home or not expected_pid:
        return False
    try:
        data = json.loads((Path(t3_home) / "userdata" / "server-runtime.json").read_text(encoding="utf-8"))
        return isinstance(data, dict) and data.get("pid") == expected_pid
    except (OSError, ValueError):
        return False


def run(spec, children, channel):
    # A per-child file descriptor / core dump bound. The supervisor applies
    # the process-count and RSS budgets to the entire owned tree separately.
    for limit, soft in [(resource.RLIMIT_CORE, 0), (resource.RLIMIT_NOFILE, 2048)]:
        _, hard = resource.getrlimit(limit)
        resource.setrlimit(limit, (soft if hard < 0 else min(soft, hard), hard))
    gateway = spec["gateway"]
    gateway_child = children.start([sys.executable, "-P", "-B", "-X", "utf8", "-m",
                                    "hermes_cli.main", "gateway", "run"], gateway, spec["cwd"])
    env = spec["environment"]
    if spec.get("trial"):
        env = {**env, "T3_SERVICE_LAUNCHER_CONTEXT": json.dumps(spec["trial"])}
    env = {**env, **channel}
    token = spec.pop("connectorToken", None)
    desktop = spec.pop("desktop", None)
    preferred_port = spec.pop("preferredPort", None)
    t3_home = (desktop.get("t3Home") if isinstance(desktop, dict) else None) or env.get("T3CODE_HOME")
    inherited = [int(channel["NODE_CHANNEL_FD"])] if channel else []
    if desktop:
        inherited.extend([desktop['desktopTelemetryFd'], desktop['desktopTelemetryControlFd']])

    def close_inherited():
        while inherited:
            fd = inherited.pop()
            try:
                os.close(fd)
            except OSError:
                pass

    def spawn_sidecar(port):
        attempt_token = secrets.token_hex(12)
        attempt_env = {**env, ATTEMPT_VARIABLE: attempt_token}
        attempt_passed = list(inherited)
        ephemeral_fds = []
        try:
            if desktop:
                attempt_desktop = {**desktop, "port": port}
                with tempfile.TemporaryFile() as bootstrap:
                    bootstrap.write(json.dumps(attempt_desktop).encode('utf-8') + b'\n')
                    bootstrap.seek(0)
                    bootstrap_fd = os.dup(bootstrap.fileno())
                ephemeral_fds.append(bootstrap_fd)
                attempt_passed.append(bootstrap_fd)
                args = [spec['executable'], '--bootstrap-fd', str(bootstrap_fd), '--auto-bootstrap-project-from-cwd']
            else:
                args = [spec["executable"], "--mode", "web", "--no-browser", "--host", "127.0.0.1"]
                if port is not None:
                    args.extend(["--port", str(port)])
            if token:
                read_fd, write_fd = os.pipe()
                ephemeral_fds.append(read_fd)
                attempt_passed.append(read_fd)
                try:
                    os.write(write_fd, token.encode("ascii"))
                finally:
                    os.close(write_fd)
                attempt_env = {**attempt_env, "ATUM_WORK_CONNECTOR_FD": str(read_fd)}
            return children.start(
                args, attempt_env, spec["cwd"], subprocess.PIPE, tuple(attempt_passed),
            ), attempt_token
        finally:
            for fd in ephemeral_fds:
                try:
                    os.close(fd)
                except OSError:
                    pass

    try:
        if desktop is not None or preferred_port is not None:
            chosen_port, used_preferred = choose_port(preferred_port)
        else:
            chosen_port, used_preferred = None, False

        sidecar, attempt_token = spawn_sidecar(chosen_port)
        if not used_preferred:
            close_inherited()
        publish("spawned", pid=sidecar.pid)
        assert sidecar.stdout is not None
        line_buffer = b""
        pairing_seen = False
        retried = False
        while True:
            if used_preferred and not retried and inherited and (
                pairing_seen or _sidecar_registered_pid(t3_home, sidecar.pid)
            ):
                close_inherited()
            if gateway_child.poll() is not None:
                return
            if sidecar.poll() is not None:
                was_ready = pairing_seen or _sidecar_registered_pid(t3_home, sidecar.pid)
                if used_preferred and not retried and not was_ready and sidecar.returncode != 0:
                    children.retire_leader(sidecar, attempt_token)
                    try:
                        sidecar.stdout.close()
                    except OSError:
                        pass
                    retried = True
                    fallback_port, _ = choose_port(None)
                    sidecar, attempt_token = spawn_sidecar(fallback_port)
                    close_inherited()
                    assert sidecar.stdout is not None
                    line_buffer = b""
                    publish("spawned", pid=sidecar.pid, retry=True)
                    continue
                return
            readable, _, _ = select.select([0, sidecar.stdout], [], [], 0.2)
            if 0 in readable:
                return
            if sidecar.stdout in readable:
                chunk = os.read(sidecar.stdout.fileno(), 4096)
                if not chunk:
                    if used_preferred and not retried and not pairing_seen:
                        try:
                            sidecar.wait(timeout=1.0)
                        except subprocess.TimeoutExpired:
                            return
                        continue
                    return
                if desktop is None and not pairing_seen:
                    line_buffer += chunk
                    while b"\n" in line_buffer:
                        line, line_buffer = line_buffer.split(b"\n", 1)
                        if line.lstrip().startswith(b"pairingUrl:"):
                            pairing_seen = True
                            line_buffer = b""
                            publish("pairing", url=line.strip().removeprefix(b"pairingUrl:").strip().decode("ascii"))
                            break
                    if not pairing_seen and len(line_buffer) > 65536:
                        raise RuntimeError("work_stdout_limit")
            rss = children.scan()
            if len(children.seen) > 128:
                raise RuntimeError("work_process_limit")
            if rss > 4 * 1024 * 1024:
                raise RuntimeError("work_memory_limit")
    finally:
        close_inherited()


def work_provider_instances(saved, defaults, brokers):
    saved = saved if isinstance(saved, dict) else {}
    instances = {**defaults, **saved, **brokers}
    for instance_id in ("atum-managed-delegated", "atum-relay-codex"):
        instances.pop(instance_id, None)
    # Migrate the legacy Codex and Claude stubs, enabled or not (re-enabling a stub
    # in Settings kept the /usr/bin/false binary). Other configs belong to the account.
    for instance_id in ("codex", "claudeAgent"):
        instance = saved.get(instance_id)
        if (isinstance(instance, dict) and instance.get("driver") == instance_id
                and instance.get("config") == {"binaryPath": "/usr/bin/false"}):
            instances[instance_id] = defaults[instance_id]
    codex = instances["codex"]
    if isinstance(codex, dict) and codex.get("driver") == "codex" and codex.get("config") == {"setupMode": "managed"}:
        instances["codex"] = {**codex, "config": {"setupMode": "existing"}}
    free_router = instances.get("openrouter-free")
    # Older profiles need the same native per-instance environment as new ones.
    # Work's Free driver changes that environment to enforce its own provider policy.
    if isinstance(free_router, dict) and free_router.get("driver") == "opencode" and not free_router.get("environment"):
        instances["openrouter-free"] = {**free_router, "environment": defaults["openrouter-free"]["environment"]}
    return instances


def seed_work_theme(settings_path, settings, theme, theme_bytes, digest):
    # Packaging validated these exact bytes with the pinned Work CLI. Work
    # reads its native theme directory and default setting when it starts.
    receipt = theme.with_name("atum-theme.sha256")
    if not receipt.is_file() or receipt.read_bytes().strip() != digest.encode("ascii"):
        return False
    directory = settings_path.with_name("themes")
    try:
        directory.mkdir(mode=0o700)
    except FileExistsError:
        return False
    (directory / theme.name).write_bytes(theme_bytes)
    settings["defaultTheme"] = theme.stem
    settings["defaultThemeSetAt"] = datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    return True


def main():
    spec = json.loads(sys.stdin.buffer.readline(262144))
    # Electron created the Node IPC channel. Only the Work server inherits it.
    # Its native messages travel directly over that channel.
    channel = {name: os.environ.pop(name) for name in
               ("NODE_CHANNEL_FD", "NODE_CHANNEL_SERIALIZATION_MODE") if name in os.environ}
    if spec.get("trial") and not channel:
        raise RuntimeError("work_trial_channel_missing")
    children = Children()
    with Path(spec["lock"]).open("a", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            # Settings writes occur after the kernel lock and before any
            # server can open the home, including after an app crash.
            settings_path = Path(spec["settingsPath"])
            fresh_settings = False
            try:
                with settings_path.open(encoding="utf-8") as file:
                    loaded_settings = json.load(file)
                if not isinstance(loaded_settings, dict):
                    raise ValueError("work_settings_not_object")
                settings = loaded_settings
            except FileNotFoundError:
                settings = {}
                fresh_settings = True
            except ValueError:
                # Only malformed content permits a reset. A failed read or
                # quarantine must leave the owner's original settings intact.
                backup = settings_path.with_name(f"{settings_path.name}.corrupt-{time.time_ns()}")
                settings_path.replace(backup)
                settings = {}
                fresh_settings = True
            import yaml

            profile_source = Path(spec["profileSource"])
            owner = yaml.safe_load((profile_source / "self-work.yaml").read_text())
            if not isinstance(owner, dict):
                owner = {}
            owner["model"] = {"provider": spec["managedProvider"], "default": spec["managedModelAlias"]}
            owner["gateway"] = {"standalone": True}
            plugins = owner.get("plugins")
            owner["plugins"] = {
                **(plugins if isinstance(plugins, dict) else {}),
                "auto_update_check_hours": 0,
                "load_timeout_seconds": 120,
            }
            security = owner.get("security")
            owner["security"] = {
                **(security if isinstance(security, dict) else {}),
                "allow_lazy_installs": False,
            }
            config_path = Path(spec["gateway"]["HERMES_HOME"]) / "config.yaml"
            config_temp = config_path.with_name(f"{config_path.name}.work-next-{os.getpid()}")
            fd = os.open(config_temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            try:
                os.fchmod(fd, 0o600)
                with os.fdopen(fd, "w", encoding="utf-8") as handle:
                    handle.write(yaml.safe_dump(owner))
                    handle.flush()
                    os.fsync(handle.fileno())
            except BaseException:
                try:
                    os.unlink(config_temp)
                except OSError:
                    pass
                raise
            os.replace(config_temp, config_path)
            if spec.get("companyMode", {}).get("enabled"):
                # Company homes have no personal defaults or saved provider instances.
                instances = {"atum-managed": spec["settings"]["providerInstances"]["atum-managed"]}
            else:
                instances = work_provider_instances(
                    settings.get("providerInstances", {}), spec["planProviderDefaults"],
                    spec["settings"]["providerInstances"],
                )
            continuation = spec.pop('continuation', False)
            settings.update(spec["settings"])
            if spec.get('trial') and not continuation:
                settings.setdefault("continueThreadsAfterServerUpdate", False)
            settings["providerInstances"] = instances
            settings["textGenerators"] = {}
            overrides = settings.get("projectSettingsOverrides")
            if isinstance(overrides, dict):
                for override in overrides.values():
                    if isinstance(override, dict):
                        override.pop("textGenerationModelSelection", None)
                        override.pop("providerInstances", None)
            theme_marker = settings_path.with_name(".atum-theme-installed")
            theme = Path(spec["executable"]).with_name("atum.json")
            theme_bytes = theme.read_bytes() if theme.is_file() else None
            digest = hashlib.sha256(theme_bytes).hexdigest() if theme_bytes is not None else None
            seeded = (fresh_settings and digest is not None
                      and seed_work_theme(settings_path, settings, theme, theme_bytes, digest))
            temp = settings_path.with_name(settings_path.name + ".work-next")
            temp.write_text(json.dumps(settings), encoding="utf-8")
            os.chmod(temp, 0o600)
            temp.replace(settings_path)
            # The Atum theme (generated from the Kit) is published and set as the default whenever
            # the shipped file differs from the one last set. The same theme is never set twice, so
            # an owner who picks another theme keeps it until the Atum theme itself changes.
            installed = theme_marker.read_text(encoding="ascii").strip() if theme_marker.exists() else None
            if digest is not None and (fresh_settings or installed != digest):
                if not seeded:
                    child = children.start(
                        [spec["executable"], "theme", "set", str(theme)], spec["environment"], spec["cwd"],
                    )
                    child.wait(timeout=15)
                    children.leaders.remove(child)
                    if child.returncode:
                        raise RuntimeError("work_theme_failed")
                theme_marker.write_text(digest, encoding="ascii")
                theme_marker.chmod(0o600)
            run(spec, children, channel)
        finally:
            children.stop()


if __name__ == "__main__":
    try:
        if sys.argv[1:2] == ["--watch-main"]:
            watch_main(int(sys.argv[2]), Path(sys.argv[3]))
        else:
            main()
    except Exception:
        # No child output, credentials, paths or spec are forwarded to Electron logs.
        sys.exit(1)
