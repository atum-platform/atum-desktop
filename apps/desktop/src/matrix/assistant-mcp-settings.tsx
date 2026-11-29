import { useMemo } from 'react'

import { ChevronLeft } from '@/lib/icons'

import type {
  MatrixAgentMcpBridge,
  MatrixAgentMcpRequest,
  MatrixMcpResult,
  MatrixMcpSettingsCapabilities,
  MatrixMcpSettingsClient,
  MatrixMcpSnapshot
} from '../../shared/matrix-mcp-settings'
import { MatrixMcpSettings } from '../matrix-pages/mcp-settings'

/** A cloud assistant's Hermes: no browser sign-in or live reload through the owner route (agent-mcp.ts). */
export const MATRIX_MCP_CLOUD_CAPABILITIES: MatrixMcpSettingsCapabilities = {
  authenticate: false,
  reload: false,
  oauth: false,
  tools: true
}

function unsupported(): Promise<MatrixMcpResult> {
  return Promise.resolve({ status: 'cancelled' })
}

/** The MCP page's client for one cloud assistant: each call is one closed request to main. */
export function createMatrixAgentMcpClient(principal: string, bridge: MatrixAgentMcpBridge): MatrixMcpSettingsClient {
  const send = async (request: MatrixAgentMcpRequest) => {
    try {
      return await bridge.request(principal, request)
    } catch (error) {
      // The page has its own words for a busy assistant; every other failure reads as "refresh and retry".
      if (error instanceof Error && error.message.includes('matrix_agent_mcp_busy')) {
        throw new Error('pages_agent_busy')
      }

      throw error
    }
  }

  const result = (request: MatrixAgentMcpRequest) => send(request) as Promise<MatrixMcpResult>

  return {
    capabilities: MATRIX_MCP_CLOUD_CAPABILITIES,
    snapshot: () => send({ kind: 'snapshot' }) as Promise<MatrixMcpSnapshot>,
    add: input => result({ kind: 'add', input }),
    remove: name => result({ kind: 'remove', name }),
    test: name => result({ kind: 'test', name }),
    setEnabled: (name, enabled) => result({ kind: 'enabled', name, enabled }),
    setToolEnabled: (name, tool, enabled) => result({ kind: 'tool', name, tool, enabled }),
    install: (name, env) => result({ kind: 'install', name, env }),
    authenticate: unsupported,
    authStatus: unsupported,
    cancelAuth: unsupported,
    installStatus: unsupported,
    reload: unsupported
  }
}

/**
 * Settings › Advanced › MCP servers for one cloud assistant: the same MCP page the Mac's Hermes has, on the
 * assistant's own Hermes. One row back to Advanced above it.
 */
export function AssistantMcpSettings({
  agentName,
  backLabel,
  bridge = window.atumMatrix?.agentMcp,
  onBack,
  principal
}: {
  agentName: string
  backLabel: string
  bridge?: MatrixAgentMcpBridge
  onBack(): void
  principal: string
}) {
  const client = useMemo(() => (bridge ? createMatrixAgentMcpClient(principal, bridge) : null), [bridge, principal])

  return (
    <div data-matrix-assistant-mcp={principal}>
      <button className="atum-settings-row atum-settings-link" data-matrix-assistant-mcp-back onClick={onBack} type="button">
        <ChevronLeft aria-hidden className="atum-settings-chevron" />
        <span className="atum-settings-row-text">
          <span className="atum-settings-row-title">{backLabel}</span>
        </span>
      </button>
      {client && <MatrixMcpSettings agentName={agentName} client={client} cloud key={principal} />}
    </div>
  )
}
