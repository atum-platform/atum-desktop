import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { HIGH_RTT_NODE_OPTION } from '../../network-family-timeout'

import {
  buildCompanyWorkStartConfig,
  companyWorkRuntimeEnvironment,
  workAuthoringEnvironment,
  workPairingOrigin,
  workProvider,
  workRuntimeEnvironment,
  workThreadMcpEnvironment
} from './process'

describe('Work pairing handoff', () => {
  it('accepts the pinned loopback form and returns only the origin', () => {
    expect(workPairingOrigin('http://127.0.0.1:61275/pair#token=abc_DEF-xyz')).toBe('http://127.0.0.1:61275')
  })

  it.each([
    'http://127.0.0.1.evil.example:61275/pair#token=abc',
    'http://127.0.0.1:65536/pair#token=abc',
    'http://127.0.0.1:61275/pair?redirect=x#token=abc',
    'http://127.0.0.1:61275/pair#token=abc&other=true',
    'http://127.0.0.1:61275/pair#token=',
    'http://user@127.0.0.1:61275/pair#token=abc'
  ])('rejects a malformed grant URL (%s)', url => {
    expect(workPairingOrigin(url)).toBeUndefined()
  })
})

describe('Work thread MCP environment', () => {
  const first = 'https://modeb-fixture.atumplatform.com'
  const second = 'https://modeb-fixture-two.atumplatform.com'

  it('joins the exact approved origins and drops invalid entries', () => {
    expect(workThreadMcpEnvironment([
      first,
      'not a URL',
      'http://modeb-fixture.atumplatform.com',
      'https://atumplatform.com',
      'https://notatumplatform.com',
      'https://modeb-fixture.atumplatform.com.example',
      'https://.atumplatform.com',
      `https://user@${new URL(first).hostname}`,
      `${first}:443`,
      `${first}:8443`,
      `${first}/`,
      `${first}/a/fixture/mcp`,
      `${first}?`,
      `${first}#`,
      second
    ])).toEqual({ T3CODE_THREAD_MCP_ORIGIN: `${first},${second}` })
  })

  it('omits the variable when there are no valid origins', () => {
    expect(workThreadMcpEnvironment([])).not.toHaveProperty('T3CODE_THREAD_MCP_ORIGIN')
    expect(workThreadMcpEnvironment(['https://example.org'])).not.toHaveProperty('T3CODE_THREAD_MCP_ORIGIN')
  })
})


it('starts the owner provider with the managed gateway wait and lazy-install opt-out enabled', () => {
  const provider = workProvider('/python', '/account/work/owner')
  expect(provider.config.commandArgs.slice(-3)).toEqual(['-m', 'acp_adapter.managed', '--wait-for-gateway'])
  expect(provider.environment).toEqual([
    { name: 'HERMES_HOME', value: '/account/work/owner', sensitive: false },
    { name: 'HERMES_DISABLE_LAZY_INSTALLS', value: '1', sensitive: false }
  ])
})

describe('Work Hermes lazy-install safeguard', () => {
  it('sets HERMES_DISABLE_LAZY_INSTALLS=1 for personal and company sidecar and gateway environments', () => {
    expect(workRuntimeEnvironment('/account/work', '/resources').HERMES_DISABLE_LAZY_INSTALLS).toBe('1')
    expect(companyWorkRuntimeEnvironment('/company/work', '/resources').HERMES_DISABLE_LAZY_INSTALLS).toBe('1')

    const companyConfig = buildCompanyWorkStartConfig({
      companyHomeRoot: '/company/work',
      resources: '/resources',
      companyId: 'company-1',
      companyProjectId: 'proj-1',
      workProjectId: 'work-proj-1',
      designationId: 'desig-1',
      designationEpoch: 1,
      homeId: 'home-1',
      companyProfile: {},
      companyProfileDigest: 'a'.repeat(64),
      companyProxyBaseUrl: 'http://127.0.0.1:49000/v1',
      companyProxyKey: 'company-key',
      companyConnectorUrl: 'http://127.0.0.1:49001',
      companyConnectorToken: 'company-token',
      mountDoor: false
    })

    const gateway = companyConfig.gateway as Record<string, string>
    expect(gateway.HERMES_DISABLE_LAZY_INSTALLS).toBe('1')
    const launchEnv = JSON.parse((companyConfig.environment as Record<string, string>).ATUM_COMPANY_LAUNCH_ENV_JSON) as Record<string, string>
    expect(launchEnv.HERMES_DISABLE_LAZY_INSTALLS).toBe('1')
  })
})

describe('Work authoring environment', () => {
  it('exports bundled Python and Office validators only when staged under resources/runtime', () => {
    const root = mkdtempSync(join(tmpdir(), 'work-authoring-env-'))

    try {
      expect(workAuthoringEnvironment(root)).toEqual({})

      const pythonDir = join(root, 'runtime', 'python', 'bin')
      const authoringDir = join(root, 'runtime', 'work-authoring')
      mkdirSync(pythonDir, { recursive: true })
      mkdirSync(authoringDir, { recursive: true })

      const python = join(pythonDir, 'python3.14')
      const validatePptx = join(authoringDir, 'validate-pptx.py')
      const validateXlsx = join(authoringDir, 'validate-xlsx.py')
      writeFileSync(python, '')
      expect(workAuthoringEnvironment(root)).toEqual({ ATUM_WORK_PYTHON: python })

      writeFileSync(validatePptx, '')
      writeFileSync(validateXlsx, '')
      expect(workAuthoringEnvironment(root)).toEqual({
        ATUM_WORK_PYTHON: python,
        ATUM_WORK_VALIDATE_PPTX: validatePptx,
        ATUM_WORK_VALIDATE_XLSX: validateXlsx
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('Work high-RTT Node options', () => {
  it('sets the Happy Eyeballs timeout flag on personal and company sidecar environments without inheriting process NODE_OPTIONS', () => {
    const previous = process.env.NODE_OPTIONS
    process.env.NODE_OPTIONS = '--inspect=9229'

    try {
      expect(workRuntimeEnvironment('/account/work', '/resources').NODE_OPTIONS).toBe(HIGH_RTT_NODE_OPTION)
      expect(companyWorkRuntimeEnvironment('/company/work', '/resources').NODE_OPTIONS).toBe(HIGH_RTT_NODE_OPTION)
    } finally {
      if (previous === undefined) {
        delete process.env.NODE_OPTIONS
      } else {
        process.env.NODE_OPTIONS = previous
      }
    }
  })
})
