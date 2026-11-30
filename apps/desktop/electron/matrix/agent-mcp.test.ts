import { describe, expect, it, vi } from 'vitest'

import {
  MatrixAgentMcp,
  matrixAgentMcpAnswer,
  matrixAgentMcpCommand,
  MatrixAgentMcpRequestError,
  registerMatrixAgentMcpIpc,
  requestNativeAgentMcp
} from './agent-mcp'

const principal = '2a2a2a2a-2a2a-4a2a-8a2a-2a2a2a2a2a2a'
const answer = (mcp: unknown) => ({ action: 'mcp_admin', mcp })

describe('a cloud assistant’s MCP servers through its own Hermes', () => {
  it('turns each window request into one closed native command', () => {
    expect(matrixAgentMcpCommand({ kind: 'snapshot' })).toEqual({ operation: 'list' })
    expect(matrixAgentMcpCommand({ kind: 'tool', name: 'docs', tool: 'read_page', enabled: false })).toEqual({
      operation: 'tool',
      name: 'docs',
      tool: 'read_page',
      enabled: false
    })
    expect(matrixAgentMcpCommand({ kind: 'install', name: 'context7', env: { API_KEY: 'k' } })).toEqual({
      operation: 'install',
      name: 'context7',
      env: { API_KEY: 'k' }
    })
    expect(
      matrixAgentMcpCommand({
        kind: 'add',
        input: { name: 'docs', transport: 'http', url: 'https://mcp.example/mcp', auth: 'header', bearerToken: 't' }
      })
    ).toEqual({ operation: 'add', name: 'docs', server: { url: 'https://mcp.example/mcp', auth: 'header', bearer_token: 't' } })
    expect(
      matrixAgentMcpCommand({
        kind: 'add',
        input: { name: 'local', transport: 'stdio', command: 'npx', args: ['-y', 'x'], env: {} }
      })
    ).toEqual({ operation: 'add', name: 'local', server: { command: 'npx', args: ['-y', 'x'], env: {} } })
  })

  it('refuses anything outside that set before it leaves the Mac', () => {
    for (const request of [
      { kind: 'reload' },
      { kind: 'snapshot', profile: 'other' },
      { kind: 'test', name: '../docs' },
      { kind: 'tool', name: 'docs', tool: 'read_*', enabled: false },
      { kind: 'enabled', name: 'docs', enabled: 'no' },
      { kind: 'install', name: 'docs', env: { lower: 'x' } },
      // A browser sign-in cannot finish through the owner route.
      { kind: 'add', input: { name: 'docs', transport: 'http', url: 'https://mcp.example/mcp', auth: 'oauth' } },
      { kind: 'add', input: { name: 'docs', transport: 'http', url: `https://u:${'p'}@mcp.example/mcp`, auth: 'none' } }
    ]) {
      expect(() => matrixAgentMcpCommand(request), JSON.stringify(request)).toThrow(MatrixAgentMcpRequestError)
    }
  })

  it('answers in the MCP page’s own shapes and keeps only names, switches and one-line diagnostics', () => {
    expect(
      matrixAgentMcpAnswer(
        { operation: 'list' },
        answer({
          servers: [{ name: 'docs', transport: 'stdio', auth: 'none', enabled: false, plugin: false }],
          catalog: [
            {
              name: 'context7',
              description: 'Docs',
              transport: 'http',
              auth_type: 'none',
              installed: false,
              enabled: false,
              needs_install: false,
              required_env: [{ name: 'API_KEY', prompt: 'Key', required: false }]
            }
          ]
        })
      )
    ).toEqual({
      servers: [{ name: 'docs', transport: 'stdio', auth: 'none', enabled: false }],
      catalog: [
        {
          name: 'context7',
          description: 'Docs',
          transport: 'http',
          auth: 'none',
          installed: false,
          enabled: false,
          needsInstall: false,
          requiredEnv: [{ name: 'API_KEY', prompt: 'Key', required: false }]
        }
      ]
    })
    expect(
      matrixAgentMcpAnswer(
        { operation: 'test', name: 'docs' },
        answer({
          ok: true,
          error: '',
          tools: [
            { name: 'read_page', enabled: true },
            { name: 'write_page', enabled: false },
            { name: 'bad*', enabled: true }
          ],
          prompts: 1,
          resources: 0,
          log: ['started', 'listening\u0007 on stdio']
        })
      )
    ).toEqual({
      status: 'tested',
      ok: true,
      toolCount: 2,
      prompts: 1,
      resources: 0,
      tools: [
        { name: 'read_page', enabled: true },
        { name: 'write_page', enabled: false }
      ],
      log: ['started', 'listening on stdio']
    })
    expect(
      matrixAgentMcpAnswer(
        { operation: 'test', name: 'docs' },
        answer({ ok: false, error: 'OAuth authentication required\n— no token found.', tools: [], prompts: 0, resources: 0, log: [] })
      )
    ).toMatchObject({ ok: false, toolCount: 0, error: 'OAuth authentication required — no token found.' })
    expect(matrixAgentMcpAnswer({ operation: 'remove', name: 'docs' }, answer({ applied: true }))).toEqual({ status: 'applied' })
    // The answer kind must match the command.
    expect(() => matrixAgentMcpAnswer({ operation: 'list' }, answer({ applied: true }))).toThrow(MatrixAgentMcpRequestError)
    expect(() => matrixAgentMcpAnswer({ operation: 'remove', name: 'docs' }, { action: 'pause', changed: 1 })).toThrow()
  })

  it('posts one owner agent-control request and maps the Shell’s refusals', async () => {
    const fetcher = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json(answer({ applied: true })))
    const signal = new AbortController().signal
    await requestNativeAgentMcp('https://shell.example', 'bearer', principal, { operation: 'remove', name: 'docs' }, signal, fetcher as typeof fetch)
    const [url, init] = fetcher.mock.calls[0]!
    expect(String(url)).toBe('https://shell.example/api/host/agent-control')
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer bearer', 'X-Atum-Host-Bridge-Contract': 'atum.s2.host-bridge/1.0.0' })
    expect(JSON.parse(String(init?.body))).toEqual({ agent: principal, action: 'mcp_admin', command: { operation: 'remove', name: 'docs' } })

    for (const [status, code] of [
      [409, 'conflict'],
      [429, 'busy'],
      [503, 'offline'],
      [404, 'missing']
    ] as const) {
      await expect(
        requestNativeAgentMcp('https://shell.example', 'bearer', principal, { operation: 'list' }, signal, (async () =>
          new Response('{}', { status })) as typeof fetch)
      ).rejects.toMatchObject({ code })
    }

    await expect(
      requestNativeAgentMcp('http://shell.example', 'bearer', principal, { operation: 'list' }, signal, fetcher as typeof fetch)
    ).rejects.toMatchObject({ code: 'invalid' })
  })

  it('serves only the owner’s hosted assistants and one change at a time for each', async () => {
    let finish!: (value: unknown) => void

    const request = vi.fn(
      (_principal: string, command: { operation: string }) =>
        command.operation === 'enabled' ? new Promise(resolve => (finish = resolve)) : Promise.resolve(answer({ servers: [], catalog: [] }))
    )

    const failureLog = vi.fn()
    const mcp = new MatrixAgentMcp({ agents: () => [principal], request, failureLog })

    await expect(mcp.request('3b3b3b3b-3b3b-4b3b-8b3b-3b3b3b3b3b3b', { kind: 'snapshot' })).rejects.toMatchObject({ code: 'denied' })
    expect(request).not.toHaveBeenCalled()

    const change = mcp.request(principal, { kind: 'enabled', name: 'docs', enabled: false })
    await expect(mcp.request(principal, { kind: 'remove', name: 'docs' })).rejects.toMatchObject({ code: 'busy' })
    // A read never waits behind a change.
    await expect(mcp.request(principal, { kind: 'snapshot' })).resolves.toEqual({ servers: [], catalog: [] })
    finish(answer({ applied: true }))
    await expect(change).resolves.toEqual({ status: 'applied' })
    request.mockImplementationOnce(() => Promise.reject(new MatrixAgentMcpRequestError('conflict')))
    await expect(mcp.request(principal, { kind: 'tool', name: 'docs', tool: 'read_page', enabled: true })).rejects.toMatchObject({
      code: 'conflict'
    })
    // Diagnostics name the operation and code, never the server or tool.
    expect(failureLog).toHaveBeenCalledWith('[Matrix] assistant MCP tool failed code=conflict')
    expect(failureLog.mock.calls.flat().join(' ')).not.toContain('docs')
  })

  it('carries only an error code across IPC', async () => {
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    const mcp = new MatrixAgentMcp({ agents: () => [principal], request: async () => { throw new MatrixAgentMcpRequestError('conflict') } })
    registerMatrixAgentMcpIpc({ handle: (channel: string, fn: never) => void handlers.set(channel, fn) } as never, mcp, () => {})
    await expect(handlers.get('matrix:agent-mcp:request')!({}, principal, { kind: 'snapshot' })).rejects.toThrow('matrix_agent_mcp_conflict')
  })
})
