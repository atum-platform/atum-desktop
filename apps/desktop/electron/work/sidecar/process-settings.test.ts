import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { workSessionPaths } from '../session/paths'

import { WorkSidecar } from './process'

function systemPython() {
  try {
    return execFileSync('python3', ['-I', '-B', '-c', 'import sys, yaml; print(sys.executable)'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
  } catch {
    return undefined
  }
}

const python = systemPython()

describe.skipIf(!python || process.platform === 'win32')('Work startup settings', () => {
  it('seeds native defaults and preserves account settings across Work restarts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'work-settings-'))
    const resources = join(root, 'resources')
    const paths = workSessionPaths({ root })
    const settingsPath = join(paths.userdata, 'settings.json')
    const observed = join(root, 'observed.json')
    const pythonBin = join(resources, 'runtime', 'python', 'bin')
    const workAuthoring = join(resources, 'runtime', 'work-authoring')
    const workRuntime = join(resources, 'work-runtime')
    const profiles = join(resources, 'runtime', 'hermes-agent', 'acp_adapter', 'profiles')

    const grantsFile = join(paths.work, 'native-forward.json')
    const macId = 'fixture-mac-id-1'
    const sidecar = new WorkSidecar({
      resources,
      account: { key: 'fixture', generation: 1, root },
      current: () => true,
      gatewayEnvironment: () => ({
        ATUM_MANAGED_MODEL_DEFAULT: 'old-default',
        HERMES_DISABLE_LAZY_INSTALLS: '0',
        ATUM_WORK_CONNECTOR_URL: 'http://127.0.0.1:43210/ask',
        ATUM_WORK_CONNECTOR_TOKEN: 'fixture-connector-token',
        ATUM_WORK_FORWARD_GRANTS_FILE: grantsFile,
        ATUM_WORK_POLICY_OWNER: 'fixture',
        ATUM_WORK_MAC_ID: macId
      }),
      revokeCredentials: () => undefined
    })

    vi.stubEnv('CODEX_HOME', join(root, 'fixture-codex'))

    try {
      await Promise.all([pythonBin, workAuthoring, workRuntime, profiles, paths.userdata].map(directory => mkdir(directory, { recursive: true })))
      // A symlink relocates a venv interpreter away from pyvenv.cfg and loses
      // its site-packages (PyYAML in CI). Invoke the original path instead.
      const quotedPython = "'" + python!.replaceAll("'", "'\\''") + "'"
      await writeFile(join(pythonBin, 'python3.14'), `#!/bin/sh\nexec ${quotedPython} "$@"\n`, { mode: 0o700 })
      await writeFile(join(workAuthoring, 'validate-pptx.py'), '# fixture\n')
      await writeFile(join(workAuthoring, 'validate-xlsx.py'), '# fixture\n')
      await copyFile(join(__dirname, 'supervisor.py'), join(workRuntime, 'actual_supervisor.py'))

      await copyFile(resolve(__dirname, '../../../../../acp_adapter/profiles/self-work.yaml'), join(profiles, 'self-work.yaml'))
      await writeFile(join(paths.userdata, '.atum-theme-installed'), '')
      // Execute the real supervisor up to provider launch. The fixture only publishes
      // a loopback listener and inspects the gateway profiles in the temporary home.
      await writeFile(join(workRuntime, 'supervisor.py'), `
import http.server, importlib.util, json, os, sys, threading
from pathlib import Path
import yaml

module = importlib.util.spec_from_file_location("actual_supervisor", Path(__file__).with_name("actual_supervisor.py"))
actual = importlib.util.module_from_spec(module)
module.loader.exec_module(actual)
class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()

def run(spec, children, channel):
    env = spec["gateway"]
    owner_config = yaml.safe_load((Path(env["HERMES_HOME"]) / "config.yaml").read_text())
    authoring_keys = ("ATUM_WORK_PYTHON", "ATUM_WORK_VALIDATE_PPTX", "ATUM_WORK_VALIDATE_XLSX")
    Path(${JSON.stringify(observed)}).write_text(json.dumps({
        "gatewayProfile": [env["ATUM_MANAGED_MODEL_DEFAULT"], owner_config["model"], env["HOME"]],
        "ownerPlugins": owner_config.get("plugins"),
        "ownerSecurity": owner_config.get("security"),
        "gatewayDisableLazyInstalls": env.get("HERMES_DISABLE_LAZY_INSTALLS"),
        "ownerToolsets": owner_config.get("platform_toolsets"),
        "ownerPlatformHint": (owner_config.get("agent") or {}).get("platform_hint"),
        "workAuthoringEnv": {k: spec["environment"].get(k) for k in authoring_keys},
        "gatewayAuthoringEnv": {k: env.get(k) for k in authoring_keys},
        "workThreadMcpOrigin": spec["environment"].get("T3CODE_THREAD_MCP_ORIGIN"),
        "gatewayThreadMcpOrigin": env.get("T3CODE_THREAD_MCP_ORIGIN"),
        "workForwardGrantsEnv": {
            "ATUM_WORK_FORWARD_GRANTS_FILE": spec["environment"].get("ATUM_WORK_FORWARD_GRANTS_FILE"),
            "ATUM_WORK_DESKTOP_PEER_ENABLED": spec["environment"].get("ATUM_WORK_DESKTOP_PEER_ENABLED"),
            "ATUM_WORK_MAC_ID": spec["environment"].get("ATUM_WORK_MAC_ID"),
            "ATUM_WORK_POLICY_OWNER": spec["environment"].get("ATUM_WORK_POLICY_OWNER"),
            "ATUM_WORK_CONNECTOR_URL": spec["environment"].get("ATUM_WORK_CONNECTOR_URL"),
        },
        "gatewayForwardGrantsEnv": {
            "ATUM_WORK_FORWARD_GRANTS_FILE": env.get("ATUM_WORK_FORWARD_GRANTS_FILE"),
            "ATUM_WORK_MAC_ID": env.get("ATUM_WORK_MAC_ID"),
            "ATUM_WORK_POLICY_OWNER": env.get("ATUM_WORK_POLICY_OWNER"),
            "ATUM_WORK_CONNECTOR_URL": env.get("ATUM_WORK_CONNECTOR_URL"),
            "ATUM_WORK_CONNECTOR_TOKEN": env.get("ATUM_WORK_CONNECTOR_TOKEN"),
        },
    }))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        origin = f"http://127.0.0.1:{server.server_port}"
        Path(spec["settingsPath"]).with_name("server-runtime.json").write_text(json.dumps({"pid": os.getpid(), "origin": origin}))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        actual.publish("spawned", pid=os.getpid())
        actual.publish("pairing", url=origin + "/pair#token=fixture")
        sys.stdin.buffer.read()

actual.run = run
actual.Children.stop = lambda self: None
actual.main()
`)
      // A stub the person re-enabled in Settings still points at /usr/bin/false.
      const blocked = (driver: string) => ({ driver, enabled: true, config: { binaryPath: '/usr/bin/false' } })
      await writeFile(settingsPath, JSON.stringify({
        providerInstances: { codex: { driver: 'codex', enabled: true, config: { setupMode: 'managed' } }, claudeAgent: blocked('claudeAgent') }
      }))

      await sidecar.start({ continuation: false })
      const settings = JSON.parse(await readFile(settingsPath, 'utf8'))
      expect(settings.defaultModelSelection).toEqual({ instanceId: 'atum-managed', model: 'atum-managed:nguyet-thuc' })
      expect(settings.textGenerationModelSelection).toEqual(settings.defaultModelSelection)
      const defaultProfile = ['nguyet-thuc', { provider: 'atum-managed', default: 'nguyet-thuc' }]

      const expectedAuthoring = {
        ATUM_WORK_PYTHON: join(pythonBin, 'python3.14'),
        ATUM_WORK_VALIDATE_PPTX: join(workAuthoring, 'validate-pptx.py'),
        ATUM_WORK_VALIDATE_XLSX: join(workAuthoring, 'validate-xlsx.py')
      }

      expect(JSON.parse(await readFile(observed, 'utf8'))).toEqual({
        gatewayProfile: [...defaultProfile, homedir()],
        ownerPlugins: { auto_update_check_hours: 0, load_timeout_seconds: 120 },
        ownerSecurity: { allow_lazy_installs: false },
        gatewayDisableLazyInstalls: '1',
        ownerToolsets: { acp: ['hermes-work'] },
        ownerPlatformHint: 'atum_work',
        workAuthoringEnv: expectedAuthoring,
        gatewayAuthoringEnv: expectedAuthoring,
        workThreadMcpOrigin: 'https://modeb-ta.atumplatform.com',
        gatewayThreadMcpOrigin: null,
        workForwardGrantsEnv: {
          ATUM_WORK_FORWARD_GRANTS_FILE: grantsFile,
          ATUM_WORK_DESKTOP_PEER_ENABLED: '1',
          ATUM_WORK_MAC_ID: macId,
          ATUM_WORK_POLICY_OWNER: 'fixture',
          ATUM_WORK_CONNECTOR_URL: 'http://127.0.0.1:43210/ask'
        },
        gatewayForwardGrantsEnv: {
          ATUM_WORK_FORWARD_GRANTS_FILE: null,
          ATUM_WORK_MAC_ID: null,
          ATUM_WORK_POLICY_OWNER: null,
          ATUM_WORK_CONNECTOR_URL: null,
          ATUM_WORK_CONNECTOR_TOKEN: null
        }
      })
      expect(settings.providerInstances.codex).toEqual({ driver: 'codex', enabled: true, config: { setupMode: 'existing' } })
      expect(settings.providerInstances.claudeAgent).toEqual({ driver: 'claudeAgent', enabled: true })
      expect(settings.providerInstances.antigravity).toEqual({ driver: 'antigravity', enabled: true })
      expect(settings.providerInstances.opencode).toEqual({
        driver: 'opencode', enabled: true
      })
      expect(settings.providerInstances.copilot).toMatchObject({
        driver: 'acpRegistry', enabled: true, config: { source: 'local', commandPath: 'copilot', commandArgs: ['--acp'] }
      })
      expect(settings.providerInstances.kiro).toEqual({ driver: 'kiro', enabled: true })
      const freeEnvironment = [{ name: 'OPENCODE_DISABLE_PROJECT_CONFIG', value: '1', sensitive: false }]
      expect(settings.providerInstances['openrouter-free']).toMatchObject({
        driver: 'opencode', enabled: true, environment: freeEnvironment
      })
      expect(settings.providerInstances['atum-managed-delegated']).toBeUndefined()
      expect(settings.providerInstances['atum-relay-codex']).toBeUndefined()
      expect(settings.providerInstances['atum-managed'].environment.some((entry: { name: string }) => entry.name === 'HOME')).toBe(false)
      expect(settings.providerInstances['atum-managed'].environment).toContainEqual({
        name: 'HERMES_DISABLE_LAZY_INSTALLS',
        value: '1',
        sensitive: false
      })

      await sidecar.stop()

      const custom = {
        driver: 'opencode', displayName: 'Custom OpenCode', enabled: true, showInPicker: false,
        config: { binaryPath: '/opt/example/bin/opencode' }
      }

      const disabledOpenCode = { driver: 'opencode', enabled: false, config: { binaryPath: '/usr/bin/false' } }
      const disabledOptional = { driver: 'cursor', config: { enabled: false } }
      settings.providerInstances['custom-opencode'] = custom
      settings.providerInstances.cursor = disabledOptional
      settings.providerInstances.opencode = disabledOpenCode
      settings.providerInstances.claudeAgent.config = { binaryPath: '/opt/example/bin/claude' }
      settings.providerInstances.antigravity.enabled = false
      settings.providerInstances['openrouter-free'] = { driver: 'opencode', enabled: false, displayName: 'My Free provider' }
      settings.providerInstances.codex = { driver: 'pi', displayName: 'Custom Pi', enabled: false }
      settings.providerInstances['atum-managed-delegated'] = { driver: 'acpRegistry', enabled: true, showInPicker: true }
      settings.providerInstances['atum-relay-codex'] = { driver: 'opencode', enabled: true, showInPicker: true }
      await writeFile(settingsPath, JSON.stringify(settings))

      await sidecar.start({ continuation: false })
      const restarted = JSON.parse(await readFile(settingsPath, 'utf8'))
      expect(restarted.providerInstances['custom-opencode']).toEqual(custom)
      expect(restarted.providerInstances.cursor).toEqual(disabledOptional)
      expect(restarted.providerInstances.opencode).toEqual(disabledOpenCode)
      expect(restarted.providerInstances.codex).toEqual(settings.providerInstances.codex)
      expect(restarted.providerInstances.claudeAgent.config).toEqual(settings.providerInstances.claudeAgent.config)
      expect(restarted.providerInstances.antigravity.enabled).toBe(false)
      expect(restarted.providerInstances['openrouter-free']).toEqual({
        ...settings.providerInstances['openrouter-free'], environment: freeEnvironment
      })
      expect(restarted.providerInstances['atum-managed-delegated']).toBeUndefined()
      expect(restarted.providerInstances['atum-relay-codex']).toBeUndefined()
    } finally {
      await sidecar.stop()
      vi.unstubAllEnvs()
      await rm(root, { recursive: true, force: true })
    }
  })
})
