import type { MatrixSnapshot } from '../../../shared/matrix'
import type { MatrixAgentMcpBridge, MatrixMcpSnapshot } from '../../../shared/matrix-mcp-settings'

/**
 * `?mcp=1`: every assistant's Hermes runs in the cloud (S2 host runtime), and Settings › Advanced › MCP servers
 * answers from this fixture as the agent's own Hermes would through the owner route (agent-mcp.ts).
 */
export function playgroundMcpMode(params: URLSearchParams): boolean {
  return params.get('mcp') === '1'
}

export function withPlaygroundMcp(snapshot: MatrixSnapshot, on: boolean): MatrixSnapshot {
  return on && snapshot.agents
    ? { ...snapshot, agents: snapshot.agents.map(agent => ({ ...agent, runtime: 'hermes' as const })) }
    : snapshot
}

export function playgroundAgentMcp(): MatrixAgentMcpBridge {
  const state: MatrixMcpSnapshot = {
    servers: [
      { name: 'github', transport: 'http', auth: 'header', enabled: true },
      { name: 'linear', transport: 'http', auth: 'oauth', enabled: true },
      { name: 'filesystem', transport: 'stdio', auth: 'none', enabled: false }
    ],
    catalog: [
      {
        name: 'context7',
        description: 'Up-to-date, version-specific library docs and code examples.',
        transport: 'http',
        auth: 'none',
        installed: false,
        enabled: false,
        needsInstall: false,
        requiredEnv: []
      },
      {
        name: 'exa',
        description: 'Web search and page contents for research.',
        transport: 'http',
        auth: 'api_key',
        installed: false,
        enabled: false,
        needsInstall: false,
        requiredEnv: [{ name: 'EXA_API_KEY', prompt: 'Exa API key', required: true }]
      }
    ]
  }

  const tools: Record<string, { name: string; enabled: boolean }[]> = {
    github: [
      { name: 'search_repositories', enabled: true },
      { name: 'get_pull_request', enabled: true },
      { name: 'create_issue', enabled: false },
      { name: 'merge_pull_request', enabled: false }
    ]
  }

  return {
    request: async (_principal, request) => {
      await new Promise(resolve => setTimeout(resolve, 150))

      switch (request.kind) {
        case 'snapshot':
          return structuredClone(state)

        case 'test':
          return request.name === 'linear'
            ? {
                status: 'tested',
                ok: false,
                toolCount: 0,
                prompts: 0,
                resources: 0,
                error: 'OAuth authentication required — no token found.',
                log: ['linear: authorization required']
              }
            : {
                status: 'tested',
                ok: true,
                toolCount: tools[request.name]?.length ?? 0,
                prompts: 0,
                resources: 2,
                tools: structuredClone(tools[request.name] ?? []),
                log: [`${request.name}: connected over streamable HTTP`]
              }

        case 'tool':
          tools[request.name] = (tools[request.name] ?? []).map(each =>
            each.name === request.tool ? { ...each, enabled: request.enabled } : each
          )

          return { status: 'applied' }

        case 'enabled':
          state.servers = state.servers.map(each => (each.name === request.name ? { ...each, enabled: request.enabled } : each))

          return { status: 'applied' }

        default:
          return { status: 'applied' }
      }
    }
  }
}
