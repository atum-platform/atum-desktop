import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixAgentMcpBridge, MatrixMcpSnapshot } from '../../shared/matrix-mcp-settings'
import { mcpSettingsCopy } from '../matrix-pages/mcp-copy'

import { AssistantMcpSettings, createMatrixAgentMcpClient } from './assistant-mcp-settings'

const principal = '2a2a2a2a-2a2a-4a2a-8a2a-2a2a2a2a2a2a'
const copy = mcpSettingsCopy.en

const snapshot: MatrixMcpSnapshot = {
  servers: [{ name: 'docs', transport: 'stdio', auth: 'none', enabled: true }],
  catalog: [
    {
      name: 'context7',
      description: 'Library docs.',
      transport: 'http',
      auth: 'none',
      installed: false,
      enabled: false,
      needsInstall: false,
      requiredEnv: []
    }
  ]
}

function bridge(overrides: Partial<Record<string, unknown>> = {}) {
  const request = vi.fn(async (_principal: string, request: { kind: string }) => {
    if (request.kind in overrides) {
      const value = overrides[request.kind]

      if (value instanceof Error) {
        throw value
      }

      return value
    }

    if (request.kind === 'snapshot') {
      return snapshot
    }

    if (request.kind === 'test') {
      return {
        status: 'tested',
        ok: true,
        toolCount: 2,
        prompts: 0,
        resources: 0,
        tools: [
          { name: 'read_page', enabled: true },
          { name: 'write_page', enabled: true }
        ],
        log: ['docs: ready']
      }
    }

    return { status: 'applied' }
  })

  return { request } as MatrixAgentMcpBridge & { request: typeof request }
}

function mount(value = bridge()) {
  const onBack = vi.fn()
  render(
    <I18nProvider initialLocale="en">
      <AssistantMcpSettings agentName="Luna" backLabel="Advanced" bridge={value} onBack={onBack} principal={principal} />
    </I18nProvider>
  )

  return { bridge: value, onBack }
}

beforeAll(() => Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: () => {} }))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Settings › Advanced › MCP servers for a cloud assistant', () => {
  it('lists its servers and catalog from its own Hermes, scoped to the cloud, with no reload or sign-in', async () => {
    const { bridge: value, onBack } = mount()
    await waitFor(() => expect(screen.getByText('docs')).toBeTruthy())
    expect(value.request).toHaveBeenCalledWith(principal, { kind: 'snapshot' })
    expect(screen.getByText(copy.cloudScope('Luna'))).toBeTruthy()
    expect(screen.getByText(copy.cloudApply)).toBeTruthy()
    expect(screen.getByText('context7')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Reload MCP' })).toBeNull()
    expect(screen.queryByRole('button', { name: /authenticate|sign in/i })).toBeNull()
    fireEvent.click(screen.getByText('Advanced'))
    expect(onBack).toHaveBeenCalled()
  })

  it('probes a server, shows its last log line and switches one tool without losing the list', async () => {
    const { bridge: value } = mount()
    await waitFor(() => expect(screen.getByText('docs')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(screen.getByText(`${copy.lastLog} · docs: ready`)).toBeTruthy())
    expect(value.request).toHaveBeenCalledWith(principal, { kind: 'test', name: 'docs' })
    const write = screen.getByRole('switch', { name: copy.toolSwitch('write_page') })
    fireEvent.click(write)
    await waitFor(() =>
      expect(value.request).toHaveBeenCalledWith(principal, { kind: 'tool', name: 'docs', tool: 'write_page', enabled: false })
    )
    await waitFor(() => expect(screen.getByRole('switch', { name: copy.toolSwitch('write_page') }).getAttribute('aria-checked')).toBe('false'))
    expect(screen.getByRole('switch', { name: copy.toolSwitch('read_page') })).toBeTruthy()
    // Switching a tool does not re-read the whole page.
    expect(value.request.mock.calls.filter(([, request]) => request.kind === 'snapshot')).toHaveLength(1)
  })

  it('shows the probe’s own failure line, and says so when a tool did not change', async () => {
    mount(
      bridge({
        test: { status: 'tested', ok: true, toolCount: 1, prompts: 0, resources: 0, tools: [{ name: 'read_page', enabled: true }], log: [] },
        tool: new Error('matrix_agent_mcp_conflict')
      })
    )
    await waitFor(() => expect(screen.getByText('docs')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    fireEvent.click(await screen.findByRole('switch', { name: copy.toolSwitch('read_page') }))
    await waitFor(() => expect(screen.getByText(copy.toolFailed)).toBeTruthy())
    cleanup()

    mount(bridge({ test: { status: 'tested', ok: false, toolCount: 0, prompts: 0, resources: 0, error: 'OAuth authentication required', log: [] } }))
    await waitFor(() => expect(screen.getByText('docs')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(screen.getByText(/OAuth authentication required/)).toBeTruthy())
  })

  it('offers no browser sign-in when adding a server, and reads a busy assistant as busy', async () => {
    const client = createMatrixAgentMcpClient(principal, bridge({ remove: new Error('Error invoking remote method: matrix_agent_mcp_busy') }))
    expect(client.capabilities).toMatchObject({ authenticate: false, reload: false, oauth: false, tools: true })
    await expect(client.remove('docs')).rejects.toThrow('pages_agent_busy')
    await expect(client.reload()).resolves.toEqual({ status: 'cancelled' })
  })
})
