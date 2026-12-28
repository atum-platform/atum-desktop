import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

// The supervisor's child ownership, run for real with Python: a helper that detaches (new session, reparented to
// launchd) is still found by its owner token and stopped with the rest.

const python = ['/opt/homebrew/bin/python3', '/usr/local/bin/python3'].find(candidate => {
  try {
    execFileSync(candidate, ['-c', ''])

    return true
  } catch {
    return false
  }
})

const supervisor = join(__dirname, 'supervisor.py')
const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe.skipIf(!python || process.platform !== 'darwin')('supervisor child ownership', () => {
  it('requires a sustained awake freeze, an idle projection for every home and a durable restart budget', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-watchdog-'))
    dirs.push(dir)
    execFileSync(python!, ['-I', '-B', '-c', `
import importlib.util, sqlite3, sys, time
from pathlib import Path
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)
watch = s.MainHeartbeat()
assert not watch.tick(0, 0, True)
for n in range(3, 60, 3):
    assert not watch.tick(n, n, False)
assert not watch.tick(60, 3660, False)  # lid sleep, monotonic clock paused
assert not watch.tick(3660, 7260, False)  # observer itself descheduled
for n in range(3, 60, 3):
    assert not watch.tick(3660+n, 7260+n, False)
assert watch.tick(3720, 7320, False)
assert not watch.tick(3721, 7321, True)
# The watchdog's own slow sample keeps the window. Sleep during it still resets.
for n in range(3724, 3784, 3):
    watch.tick(n, n + 3600, False)
watch.resume(3802, 7402)
assert watch.tick(3805, 7405, False)
watch.resume(3810, 11010)
assert not watch.tick(3813, 11013, False)
home = Path(sys.argv[2]).resolve()  # the watchdog resolves its bundle; macOS temp is a symlink
assert not s.work_idle([home])
(home / "userdata").mkdir()
db = sqlite3.connect(home / "userdata" / "statev2.sqlite")
db.execute("CREATE TABLE orchestration_v2_projection_runs (status TEXT)")
assert s.work_idle([home])
for status in ['running','waiting','preparing','starting','queued']:
    db.execute("INSERT INTO orchestration_v2_projection_runs VALUES (?)", (status,))
    db.commit()
    assert not s.work_idle([home])
    db.execute("DELETE FROM orchestration_v2_projection_runs")
db.commit()
assert s.work_idle([home]) and not s.work_idle([home, home / 'other'])
marker = home / "backoff"
assert s.reserve_restart(marker, time.time())
assert not s.reserve_restart(marker, time.time()+899)
assert s.reserve_restart(marker, time.time()+901)

# Drive the real recovery loop with a virtual clock and intercepted OS effects.
from unittest.mock import MagicMock, patch
s.__file__ = str(home / 'Fixture.app/Contents/Resources/work-runtime/supervisor.py')
clock = [0]
def poll(readable, _w, _e, timeout):
    clock[0] += timeout
    assert clock[0] < 200
    return ([0] if clock[0] == 3 else [], [], [])
queue = MagicMock(spec_set=s.select.kqueue)
queue.control.side_effect = [[], [], [True]]
with (patch.object(s.select, "select", poll), patch.object(s.select, "kqueue", return_value=queue),
      patch.object(s.time, "monotonic", lambda: clock[0]), patch.object(s.time, "time", lambda: clock[0]),
      patch.object(s.os, "read", return_value=b'[]\\n'), patch.object(s.os, "getppid", return_value=12345),
      patch.object(s.os, "kill") as kill, patch.object(s.subprocess, "run") as run,
      patch.object(s.time, "sleep") as pause):
    opened = []
    def ran(argv, **_):
        if argv[0] == '/usr/bin/sample':
            clock[0] += 20  # a cold sample of Electron outlasts several ticks
        elif not opened:
            opened.append(argv)  # LaunchServices is still retiring the killed instance
            raise s.subprocess.CalledProcessError(1, argv)
    run.side_effect = ran
    s.watch_main(12345, home)
    queue.close.assert_called_once()
    assert clock[0] == 101
    assert [c.args for c in kill.call_args_list] == [(12345, s.signal.SIGTERM), (12345, s.signal.SIGKILL)]
    assert run.call_args.args[0] == ['/usr/bin/open', str(home / 'Fixture.app')] == opened[0]
    pause.assert_called_once_with(2)
`, supervisor, dir])
  })

  it('passes the private Node channel only to the ordinary Work server', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-ipc-'))
    dirs.push(dir)
    mkdirSync(join(dir, 'hermes_cli'))
    writeFileSync(join(dir, 'hermes_cli', 'main.py'), `
import os, time
assert 'NODE_CHANNEL_FD' not in os.environ
with open('gateway-ready', 'w'): pass
time.sleep(60)
`)
    const sidecar = join(dir, 'work-fixture')
    writeFileSync(sidecar, `#!${process.execPath}
const assert = require('node:assert/strict')
assert.equal(process.env.T3_SERVICE_LAUNCHER_CONTEXT, undefined)
process.on('message', message => process.send({ ...message, accepted: true }))
process.send({ type: 'work-deliverable-pin' })
`, { mode: 0o700 })

    const child = spawn(python!, ['-I', '-B', '-c', `
import importlib.util, json, os, sys
module = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
supervisor = importlib.util.module_from_spec(module)
module.loader.exec_module(supervisor)
spec = json.loads(sys.stdin.buffer.readline(262144))
channel = {name: os.environ.pop(name) for name in
           ("NODE_CHANNEL_FD", "NODE_CHANNEL_SERIALIZATION_MODE")}
children = supervisor.Children()
try:
    supervisor.run(spec, children, channel)
finally:
    children.stop()
`, supervisor], { stdio: ['pipe', 'ignore', 'ignore', 'ipc'] })

    const exit = once(child, 'close')
    child.stdin.write(JSON.stringify({ cwd: dir, executable: sidecar, gateway: { PYTHONPATH: dir }, environment: {} }) + '\n')

    try {
      const options = { signal: AbortSignal.timeout(8_000) }
      expect((await once(child, 'message', options))[0]).toEqual({ type: 'work-deliverable-pin' })
      const response = once(child, 'message', options)
      child.send({ type: 'work-deliverable-pinned' })
      expect((await response)[0]).toEqual({ type: 'work-deliverable-pinned', accepted: true })
      await vi.waitFor(() => expect(existsSync(join(dir, 'gateway-ready'))).toBe(true))
    } finally {
      child.stdin.end()
      await exit
    }
  }, 15_000)

  it('finds and kills a helper that detached and was reparented, which a walk down the process tree cannot see', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-sup-'))
    dirs.push(dir)
    const script = join(dir, 'drive.py')

    writeFileSync(
      script,
      `
import importlib.util, os, subprocess, sys, time
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)

children = sup.Children()
# the leader starts a helper in its own session and exits at once: the helper is reparented to launchd
leader = children.start([sys.executable, "-c", "import subprocess, sys; p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)'], start_new_session=True); print(p.pid, flush=True)"],
                        dict(os.environ), os.getcwd(), stdout=subprocess.PIPE)
helper = int(leader.stdout.readline())
leader.wait()
time.sleep(0.3)
table = sup.processes()
assert table[helper][0] == 1, "the helper must have been reparented away from the leader"
children.scan(force=True)
assert helper in children.seen, "the helper is owned"
children.stop()
time.sleep(0.3)
try:
    os.kill(helper, 0)
    print("ALIVE")
except ProcessLookupError:
    print("DEAD")
`
    )

    const result = spawnSync(python!, ['-I', script, supervisor], { encoding: 'utf8', timeout: 30_000 })

    expect(result.stderr).toBe('')
    expect(result.stdout.trim()).toBe('DEAD')
  })

  it('keeps children alive through slow process-health scans and observes them afterwards', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-sup-'))
    dirs.push(dir)
    const script = join(dir, 'drive.py')
    writeFileSync(script, `
import importlib.util, os, subprocess, sys
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)
children = sup.Children()
child = children.start([sys.executable, "-c", "import time; time.sleep(120)"], dict(os.environ), os.getcwd())
real = sup.processes
try:
    children.scan(force=True)
    observed, rss = dict(children.seen), children.rss
    def slow():
        raise subprocess.TimeoutExpired("ps", 5)
    sup.processes = slow
    for _ in range(3):
        assert children.scan(force=True) == rss
        assert children.seen == observed
        assert child.poll() is None
    sup.processes = real
    children.scan(force=True)
    assert child.pid in children.seen
    print("RECOVERED")
finally:
    sup.processes = real
    children.stop()
`)
    const result = spawnSync(python!, ['-I', script, supervisor], { encoding: 'utf8', timeout: 30_000 })
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('RECOVERED')
  })

  it('returns when the server exits unexpectedly so Electron can recover the whole incarnation', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-sup-'))
    dirs.push(dir)
    const script = join(dir, 'drive.py')
    const server = join(dir, 'server')
    writeFileSync(server, '#!/bin/sh\nsleep 0.1\nexit 7\n', { mode: 0o700 })
    writeFileSync(script, `
import importlib.util, os, sys
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)
# Keep Electron's control pipe open: this must be a child exit, not stdin EOF.
r, w = os.pipe()
os.dup2(r, 0)
class Children(sup.Children):
    def start(self, argv, *args):
        if argv[-2:] == ["gateway", "run"]:
            argv = [sys.executable, "-c", "import time; time.sleep(120)"]
        return super().start(argv, *args)
children = Children()
try:
    sup.run(dict(settingsPath=os.path.join(os.getcwd(), "fixture-settings.json"), gateway=dict(os.environ), environment=dict(os.environ), executable=sys.argv[2], cwd=os.getcwd()), children, {})
    children.leaders[-1].wait(timeout=5)
    assert children.leaders[-1].returncode == 7
    print("SERVER_EXITED")
finally:
    children.stop()
    os.close(w)
`)
    const result = spawnSync(python!, ['-I', script, supervisor, server], { encoding: 'utf8', timeout: 30_000 })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('SERVER_EXITED')
  })

  it('does not own an unrelated process', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-sup-'))
    dirs.push(dir)
    const script = join(dir, 'drive.py')

    writeFileSync(
      script,
      `
import importlib.util, subprocess, sys
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)
bystander = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
children = sup.Children()
children.scan(force=True)
print("OWNED" if bystander.pid in children.seen else "NOT_OWNED")
bystander.kill()
`
    )

    const result = spawnSync(python!, ['-I', script, supervisor], { encoding: 'utf8', timeout: 30_000 })

    expect(result.stdout.trim()).toBe('NOT_OWNED')
  })
})


it.skipIf(!python)('starts the native server alongside only the owner gateway', () => {
  const result = execFileSync(python!, ['-I', '-c', `
import importlib.util, io, os, sys
module = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(module); module.loader.exec_module(sup)
class Child:
    pid = 123
    stdout = io.BytesIO()
    def poll(self): return None
class Children:
    leaders = []
    seen = {}
    calls = []
    def start(self, argv, *args):
        self.calls.append(argv)
        return Child()
    def scan(self): return 0
children = Children()
sup.publish = lambda *args, **kw: None
sup.select.select = lambda *args: ([0], [], [])
sup.run(dict(settingsPath=os.path.join(os.getcwd(), "fixture-settings.json"), gateway={}, environment={}, executable="t3", cwd=os.getcwd()), children, {})
assert len(children.calls) == 2
assert children.calls[0][-3:] == ["hermes_cli.main", "gateway", "run"]
assert children.calls[-1][0] == "t3"
print("ok")
`, supervisor], { encoding: 'utf8' })

  expect(result.trim()).toBe('ok')
})

it.skipIf(!python)('writes v1.0.8 plugin and lazy-install safeguards while preserving existing plugins/security keys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ws-owner-cfg-'))
  dirs.push(dir)
  const profilesDir = join(dir, 'profiles')
  const hermesHome = join(dir, 'owner-home')
  const userdataDir = join(dir, 'userdata')
  mkdirSync(profilesDir, { recursive: true })
  mkdirSync(hermesHome, { recursive: true })
  mkdirSync(userdataDir, { recursive: true })

  // Pure-Python yaml shim backed by JSON so this test does not depend on system PyYAML.
  writeFileSync(
    join(dir, 'yaml.py'),
    `import json
def safe_load(text):
    return json.loads(text)
def safe_dump(value):
    return json.dumps(value)
`
  )
  writeFileSync(
    join(profilesDir, 'self-work.yaml'),
    JSON.stringify({
      plugins: { auto_update_check_hours: 24, load_timeout_seconds: 10, extra_flag: true },
      security: { allow_lazy_installs: true, custom_policy: 'strict' }
    })
  )

  const script = join(dir, 'drive.py')
  writeFileSync(
    script,
    `
import importlib.util, io, json, sys
from pathlib import Path

sys.path.insert(0, sys.argv[2])
module = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(module)
module.loader.exec_module(sup)

spec = {
    "lock": str(Path(sys.argv[2]) / "sidecar.lock"),
    "profileSource": str(Path(sys.argv[2]) / "profiles"),
    "settingsPath": str(Path(sys.argv[2]) / "userdata" / "settings.json"),
    "settings": {"providerInstances": {"atum-managed": {"driver": "acpRegistry"}}},
    "planProviderDefaults": {},
    "companyMode": {"enabled": True},
    "managedProvider": "atum-managed",
    "managedModelAlias": "nguyet-thuc",
    "gateway": {"HERMES_HOME": str(Path(sys.argv[2]) / "owner-home")},
    "executable": str(Path(sys.argv[2]) / "t3"),
    "environment": {},
    "cwd": sys.argv[2],
}

sys.stdin = io.TextIOWrapper(io.BytesIO((json.dumps(spec) + "\\n").encode("utf-8")))
sup.run = lambda *args, **kw: None
sup.Children.stop = lambda self: None
sup.main()

written = json.loads((Path(sys.argv[2]) / "owner-home" / "config.yaml").read_text(encoding="utf-8"))
assert written["plugins"] == {
    "auto_update_check_hours": 0,
    "load_timeout_seconds": 120,
    "extra_flag": True,
}, written
assert written["security"] == {
    "allow_lazy_installs": False,
    "custom_policy": "strict",
}, written

# Non-dict plugins/security in self-work.yaml are safely replaced with dicts.
(Path(sys.argv[2]) / "profiles" / "self-work.yaml").write_text(
    json.dumps({"plugins": "invalid", "security": None}),
    encoding="utf-8",
)
sys.stdin = io.TextIOWrapper(io.BytesIO((json.dumps(spec) + "\\n").encode("utf-8")))
sup.main()

written_nondict = json.loads((Path(sys.argv[2]) / "owner-home" / "config.yaml").read_text(encoding="utf-8"))
assert written_nondict["plugins"] == {
    "auto_update_check_hours": 0,
    "load_timeout_seconds": 120,
}, written_nondict
assert written_nondict["security"] == {
    "allow_lazy_installs": False,
}, written_nondict
print("OWNER_CONFIG_OK")
`
  )

  const result = spawnSync(python!, ['-I', script, supervisor, dir], { encoding: 'utf8', timeout: 30_000 })
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  expect(result.stdout.trim()).toBe('OWNER_CONFIG_OK')
})

describe.skipIf(!python || process.platform !== 'darwin')('supervisor stable loopback port and fallback', () => {
  it('reuses a free preferredPort and falls back to port 0 with zero connections when a dummy server holds preferredPort', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-port-'))
    dirs.push(dir)
    const script = join(dir, 'drive.py')

    writeFileSync(script, `
import importlib.util, socket, sys, threading
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)

# Allocate a free port, release it, then prove choose_port reuses that exact port.
with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
    probe.bind(("127.0.0.1", 0))
    free_port = probe.getsockname()[1]

chosen, used = sup.choose_port(free_port)
assert chosen == free_port and used is True, f"expected reuse of {free_port}, got {(chosen, used)}"

# Now occupy a port with a dummy server that counts any connection attempt.
connections = []
dummy = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
dummy.bind(("127.0.0.1", 0))
dummy.listen(5)
dummy.settimeout(0.05)
occupied = dummy.getsockname()[1]
stop_flag = False
def accept_loop():
    while not stop_flag:
        try:
            conn, addr = dummy.accept()
            connections.append(addr)
            conn.close()
        except socket.timeout:
            pass
        except OSError:
            break

t = threading.Thread(target=accept_loop, daemon=True)
t.start()
try:
    fallback, used_pref = sup.choose_port(occupied)
    assert fallback != occupied and 1 <= fallback <= 65535
    assert used_pref is False
    # Also verify invalid preferred ports fall back safely.
    bad, bad_used = sup.choose_port(70000)
    assert 1 <= bad <= 65535 and bad_used is False
finally:
    stop_flag = True
    dummy.close()
    t.join(timeout=2)

assert len(connections) == 0, f"dummy server recorded unexpected connections: {connections}"
print("PORT_FALLBACK_OK")
`)

    const result = spawnSync(python!, ['-I', script, supervisor], { encoding: 'utf8', timeout: 30_000 })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('PORT_FALLBACK_OK')
  })

  it('retries once on port 0 when the preferred port is lost to a bind race between probe and child start', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-race-'))
    dirs.push(dir)
    const server = join(dir, 'race-server')
    const logFile = join(dir, 'attempts.log')
    const script = join(dir, 'drive.py')

    // Fake Work server: exits non-zero when handed the preferred port (simulating EADDRINUSE bind race),
    // and succeeds with a pairingUrl when retried on a different ephemeral port.
    writeFileSync(server, `#!${python!}
import os, sys, time
port = None
if "--port" in sys.argv:
    port = int(sys.argv[sys.argv.index("--port") + 1])
with open(os.environ["ATTEMPTS_LOG"], "a") as f:
    f.write(f"{port}\\n")
if str(port) == os.environ["FAIL_PORT"]:
    sys.exit(1)
print(f"pairingUrl: http://127.0.0.1:{port}/pair#token=retry_ok", flush=True)
time.sleep(30)
`, { mode: 0o700 })

    writeFileSync(script, `
import importlib.util, json, os, socket, sys, threading, time
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)

with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
    probe.bind(("127.0.0.1", 0))
    preferred = probe.getsockname()[1]

events = []
r, w = os.pipe()
os.dup2(r, 0)
os.close(r)

orig_publish = sup.publish
def capture(kind, **values):
    events.append((kind, values))
    if kind == "pairing":
        os.close(w)
sup.publish = capture

class Children(sup.Children):
    def start(self, argv, *args):
        if argv[-2:] == ["gateway", "run"]:
            argv = [sys.executable, "-c", "import time; time.sleep(120)"]
        return super().start(argv, *args)

children = Children()
env = {**os.environ, "FAIL_PORT": str(preferred), "ATTEMPTS_LOG": sys.argv[3]}
try:
    sup.run(dict(
        settingsPath=os.path.join(os.getcwd(), "fixture-settings.json"),
        gateway=dict(os.environ),
        environment=env,
        executable=sys.argv[2],
        cwd=os.getcwd(),
        preferredPort=preferred,
    ), children, {})
finally:
    children.stop()

attempts = [int(x) for x in open(sys.argv[3]).read().splitlines() if x.strip()]
assert len(attempts) == 2, f"expected 2 attempts, got {attempts}"
assert attempts[0] == preferred
assert attempts[1] != preferred and 1 <= attempts[1] <= 65535
spawned = [v for k, v in events if k == "spawned"]
pairings = [v for k, v in events if k == "pairing"]
assert len(spawned) == 2 and spawned[1].get("retry") is True and spawned[1]["pid"] != spawned[0]["pid"]
assert len(pairings) == 1 and f"http://127.0.0.1:{attempts[1]}/pair#token=retry_ok" == pairings[0]["url"]
print("BIND_RACE_RETRY_OK")
`)

    const result = spawnSync(python!, ['-I', script, supervisor, server, logFile], { encoding: 'utf8', timeout: 30_000 })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('BIND_RACE_RETRY_OK')
  })

  it('caps bind-race fallback to strictly one retry and exits if attempt 2 also fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-race-cap-'))
    dirs.push(dir)
    const server = join(dir, 'always-fail-server')
    const logFile = join(dir, 'attempts.log')
    const script = join(dir, 'drive.py')

    writeFileSync(server, `#!${python!}
import os, sys
with open(os.environ["ATTEMPTS_LOG"], "a") as f:
    f.write("attempt\\n")
sys.exit(1)
`, { mode: 0o700 })

    writeFileSync(script, `
import importlib.util, os, socket, sys
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)

with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
    probe.bind(("127.0.0.1", 0))
    preferred = probe.getsockname()[1]

r, w = os.pipe()
os.dup2(r, 0)
os.close(r)

class Children(sup.Children):
    def start(self, argv, *args):
        if argv[-2:] == ["gateway", "run"]:
            argv = [sys.executable, "-c", "import time; time.sleep(120)"]
        return super().start(argv, *args)

children = Children()
env = {**os.environ, "ATTEMPTS_LOG": sys.argv[3]}
try:
    sup.run(dict(
        settingsPath=os.path.join(os.getcwd(), "fixture-settings.json"),
        gateway=dict(os.environ),
        environment=env,
        executable=sys.argv[2],
        cwd=os.getcwd(),
        preferredPort=preferred,
    ), children, {})
finally:
    children.stop()
    os.close(w)

attempts = [x for x in open(sys.argv[3]).read().splitlines() if x.strip()]
assert len(attempts) == 2, f"expected strictly 2 attempts (1 initial + 1 retry), got {len(attempts)}"
print("RETRY_CAP_OK")
`)

    const result = spawnSync(python!, ['-I', script, supervisor, server, logFile], { encoding: 'utf8', timeout: 30_000 })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('RETRY_CAP_OK')
    const jsonEvents = result.stdout
      .split('\n')
      .filter(line => line.startsWith('{'))
      .map(line => JSON.parse(line) as { kind: string; retry?: boolean })
    expect(jsonEvents).toHaveLength(2)
    expect(jsonEvents[0]?.kind).toBe('spawned')
    expect(jsonEvents[1]).toMatchObject({ kind: 'spawned', retry: true })
  })

  it('retires helper subprocesses spawned by a failed bind-race attempt before spawning the port-0 fallback', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-race-helper-'))
    dirs.push(dir)
    const server = join(dir, 'race-with-helper')
    const helperPidFile = join(dir, 'helper.pid')
    const helperStatusFile = join(dir, 'helper.status')
    const script = join(dir, 'drive.py')

    // Attempt 1 (on FAIL_PORT) spawns a long-lived helper subprocess in its process group,
    // records the helper's PID, then exits non-zero (simulating EADDRINUSE after spawning a helper).
    // Attempt 2 (port-0 fallback) checks immediately on startup whether that helper PID is already dead.
    writeFileSync(server, `#!${python!}
import os, subprocess, sys, time
port = int(sys.argv[sys.argv.index("--port") + 1])
if str(port) == os.environ["FAIL_PORT"]:
    helper = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
    with open(os.environ["HELPER_PID_FILE"], "w") as f:
        f.write(str(helper.pid))
    sys.exit(1)
helper_pid = int(open(os.environ["HELPER_PID_FILE"]).read().strip())
try:
    os.kill(helper_pid, 0)
    status = "ALIVE"
except ProcessLookupError:
    status = "DEAD"
with open(os.environ["HELPER_STATUS_FILE"], "w") as f:
    f.write(status)
print(f"pairingUrl: http://127.0.0.1:{port}/pair#token=helper_clean", flush=True)
time.sleep(30)
`, { mode: 0o700 })

    writeFileSync(script, `
import importlib.util, os, socket, sys
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)

with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
    probe.bind(("127.0.0.1", 0))
    preferred = probe.getsockname()[1]

r, w = os.pipe()
os.dup2(r, 0)
os.close(r)

def capture(kind, **values):
    if kind == "pairing":
        os.close(w)
sup.publish = capture

class Children(sup.Children):
    def start(self, argv, *args):
        if argv[-2:] == ["gateway", "run"]:
            argv = [sys.executable, "-c", "import time; time.sleep(120)"]
        return super().start(argv, *args)

children = Children()
env = {
    **os.environ,
    "FAIL_PORT": str(preferred),
    "HELPER_PID_FILE": sys.argv[3],
    "HELPER_STATUS_FILE": sys.argv[4],
}
try:
    sup.run(dict(
        settingsPath=os.path.join(os.getcwd(), "fixture-settings.json"),
        gateway=dict(os.environ),
        environment=env,
        executable=sys.argv[2],
        cwd=os.getcwd(),
        preferredPort=preferred,
    ), children, {})
finally:
    children.stop()

status = open(sys.argv[4]).read().strip()
assert status == "DEAD", f"failed attempt helper survived into fallback: {status}"
print("HELPER_RETIRED_BEFORE_FALLBACK")
`)

    const result = spawnSync(python!, ['-I', script, supervisor, server, helperPidFile, helperStatusFile], {
      encoding: 'utf8',
      timeout: 30_000
    })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('HELPER_RETIRED_BEFORE_FALLBACK')
  })

  it('waits until a detached helper (start_new_session=True) spawned by a failed bind-race attempt is completely gone before attempt 2 spawns', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-race-detached-'))
    dirs.push(dir)
    const server = join(dir, 'race-with-detached-helper')
    const helperPidFile = join(dir, 'detached.pid')
    const helperStatusFile = join(dir, 'detached.status')
    const script = join(dir, 'drive.py')

    // Attempt 1 (on FAIL_PORT) spawns a DETACHED helper in its own session (start_new_session=True,
    // outside attempt 1's process group), records its PID, and exits non-zero.
    // Attempt 2 checks immediately on startup that the detached helper is completely gone (ProcessLookupError).
    writeFileSync(server, `#!${python!}
import os, subprocess, sys, time
port = int(sys.argv[sys.argv.index("--port") + 1])
if str(port) == os.environ["FAIL_PORT"]:
    helper = subprocess.Popen(
        [sys.executable, "-c", "import time; time.sleep(120)"],
        start_new_session=True,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    with open(os.environ["HELPER_PID_FILE"], "w") as f:
        f.write(str(helper.pid))
    sys.exit(1)
helper_pid = int(open(os.environ["HELPER_PID_FILE"]).read().strip())
try:
    os.kill(helper_pid, 0)
    status = "ALIVE"
except ProcessLookupError:
    status = "DEAD"
with open(os.environ["HELPER_STATUS_FILE"], "w") as f:
    f.write(status)
print(f"pairingUrl: http://127.0.0.1:{port}/pair#token=detached_clean", flush=True)
time.sleep(30)
`, { mode: 0o700 })

    writeFileSync(script, `
import importlib.util, os, socket, sys
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)

with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
    probe.bind(("127.0.0.1", 0))
    preferred = probe.getsockname()[1]

r, w = os.pipe()
os.dup2(r, 0)
os.close(r)

def capture(kind, **values):
    if kind == "pairing":
        os.close(w)
sup.publish = capture

class Children(sup.Children):
    def start(self, argv, *args):
        if argv[-2:] == ["gateway", "run"]:
            argv = [sys.executable, "-c", "import time; time.sleep(120)"]
        return super().start(argv, *args)

children = Children()
env = {
    **os.environ,
    "FAIL_PORT": str(preferred),
    "HELPER_PID_FILE": sys.argv[3],
    "HELPER_STATUS_FILE": sys.argv[4],
}
try:
    sup.run(dict(
        settingsPath=os.path.join(os.getcwd(), "fixture-settings.json"),
        gateway=dict(os.environ),
        environment=env,
        executable=sys.argv[2],
        cwd=os.getcwd(),
        preferredPort=preferred,
    ), children, {})
finally:
    children.stop()

status = open(sys.argv[4]).read().strip()
assert status == "DEAD", f"detached helper survived into fallback: {status}"
print("DETACHED_HELPER_RETIRED_BEFORE_FALLBACK")
`)

    const result = spawnSync(python!, ['-I', script, supervisor, server, helperPidFile, helperStatusFile], {
      encoding: 'utf8',
      timeout: 30_000
    })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('DETACHED_HELPER_RETIRED_BEFORE_FALLBACK')
  })

  it('drains >64 KiB stdout lines after pairingUrl and in desktop mode without throwing work_stdout_limit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-sup-stdout-'))
    dirs.push(dir)
    const server = join(dir, 'noisy-server')
    writeFileSync(server, `#!${python}
import sys, time
if "--bootstrap-fd" not in sys.argv:
    print("pairingUrl: http://127.0.0.1:43210/pair#token=ok", flush=True)
sys.stdout.write("x" * 131072)
sys.stdout.flush()
time.sleep(0.1)
`, { mode: 0o700 })

    const script = join(dir, 'drive.py')
    writeFileSync(script, `
import importlib.util, os, sys
spec = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(spec); spec.loader.exec_module(sup)

class Children(sup.Children):
    def start(self, argv, *args):
        if argv[-2:] == ["gateway", "run"]:
            argv = [sys.executable, "-c", "import time; time.sleep(30)"]
        return super().start(argv, *args)

for mode in ("web", "desktop"):
    r, w = os.pipe()
    os.dup2(r, 0)
    os.close(r)
    children = Children()
    seen = []
    sup.publish = lambda kind, **kw: seen.append((kind, kw))
    t_r1, t_w1 = os.pipe()
    t_r2, t_w2 = os.pipe()
    spec_dict = dict(
        settingsPath=os.path.join(os.getcwd(), "settings.json"),
        gateway=dict(os.environ),
        environment=dict(os.environ),
        executable=sys.argv[2],
        cwd=os.getcwd(),
    )
    if mode == "desktop":
        spec_dict["desktop"] = {"desktopTelemetryFd": t_r1, "desktopTelemetryControlFd": t_r2}
    try:
        sup.run(spec_dict, children, {})
    finally:
        children.stop()
        os.close(w)
        for fd in (t_w1, t_w2):
            try: os.close(fd)
            except OSError: pass
        for fd in (t_r1, t_r2):
            try: os.close(fd)
            except OSError: pass
    if mode == "web":
        assert any(k == "pairing" for k, _ in seen), f"expected pairing in web mode: {seen}"
print("DRAINED_OK")
`)

    const result = spawnSync(python!, ['-I', script, supervisor, server], { encoding: 'utf8', timeout: 30_000 })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('DRAINED_OK')
  })

  it('recovers from corrupt or non-object settings.json by backing it up and writes config.yaml atomically at 0o600', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-sup-corrupt-'))
    dirs.push(dir)
    const profilesDir = join(dir, 'profiles')
    const hermesHome = join(dir, 'owner-home')
    const userdataDir = join(dir, 'userdata')
    mkdirSync(profilesDir, { recursive: true })
    mkdirSync(hermesHome, { recursive: true })
    mkdirSync(userdataDir, { recursive: true })

    writeFileSync(
      join(dir, 'yaml.py'),
      'import json\ndef safe_load(text): return json.loads(text)\ndef safe_dump(value): return json.dumps(value)\n'
    )
    writeFileSync(join(profilesDir, 'self-work.yaml'), JSON.stringify({}))
    writeFileSync(join(userdataDir, 'settings.json'), '{truncated')

    const script = join(dir, 'drive.py')
    writeFileSync(script, `
import importlib.util, io, json, os, stat, sys
from pathlib import Path

sys.path.insert(0, sys.argv[2])
module = importlib.util.spec_from_file_location("supervisor", sys.argv[1])
sup = importlib.util.module_from_spec(module)
module.loader.exec_module(sup)

spec = {
    "lock": str(Path(sys.argv[2]) / "sidecar.lock"),
    "profileSource": str(Path(sys.argv[2]) / "profiles"),
    "settingsPath": str(Path(sys.argv[2]) / "userdata" / "settings.json"),
    "settings": {"providerInstances": {"atum-managed": {"driver": "acpRegistry"}}},
    "planProviderDefaults": {},
    "companyMode": {"enabled": True},
    "managedProvider": "atum-managed",
    "managedModelAlias": "nguyet-thuc",
    "gateway": {"HERMES_HOME": str(Path(sys.argv[2]) / "owner-home")},
    "executable": str(Path(sys.argv[2]) / "t3"),
    "environment": {},
    "cwd": sys.argv[2],
}

sys.stdin = io.TextIOWrapper(io.BytesIO((json.dumps(spec) + "\\n").encode("utf-8")))
sup.run = lambda *args, **kw: None
sup.Children.stop = lambda self: None
sup.main()

userdata = Path(sys.argv[2]) / "userdata"
backups = list(userdata.glob("settings.json.corrupt-*"))
assert len(backups) == 1, f"expected corrupt backup, got {backups}"
assert backups[0].read_text(encoding="utf-8") == "{truncated"
rebuilt = json.loads((userdata / "settings.json").read_text(encoding="utf-8"))
assert isinstance(rebuilt, dict) and "providerInstances" in rebuilt

# Also verify non-dict JSON recovers cleanly.
(userdata / "settings.json").write_text("[1, 2, 3]", encoding="utf-8")
sys.stdin = io.TextIOWrapper(io.BytesIO((json.dumps(spec) + "\\n").encode("utf-8")))
sup.main()
rebuilt2 = json.loads((userdata / "settings.json").read_text(encoding="utf-8"))
assert isinstance(rebuilt2, dict)
assert len(list(userdata.glob("settings.json.corrupt-*"))) == 2

# A transient read error must not reset valid owner preferences.
from unittest.mock import patch
settings = userdata / "settings.json"
settings.write_text('{"ownerPreference":true}', encoding="utf-8")
sys.stdin = io.TextIOWrapper(io.BytesIO((json.dumps(spec) + "\\n").encode("utf-8")))
with patch.object(sup.json, "load", side_effect=PermissionError("read unavailable")):
    try:
        sup.main()
    except PermissionError:
        pass
    else:
        raise AssertionError("read error treated as corrupt settings")
assert json.loads(settings.read_text()) == {"ownerPreference": True}

cfg = Path(sys.argv[2]) / "owner-home" / "config.yaml"
config = json.loads(cfg.read_text())
assert config["plugins"]["load_timeout_seconds"] == 120
assert config["security"]["allow_lazy_installs"] is False
assert stat.S_IMODE(cfg.stat().st_mode) == 0o600
assert not list((Path(sys.argv[2]) / "owner-home").glob("config.yaml.work-next-*"))
print("RECOVERED_AND_ATOMIC")
`)

    const result = spawnSync(python!, ['-I', script, supervisor, dir], { encoding: 'utf8', timeout: 30_000 })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('RECOVERED_AND_ATOMIC')
  })
})
