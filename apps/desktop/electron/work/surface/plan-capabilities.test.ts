import { describe, expect, it, vi } from 'vitest'

import { projectPlanCapabilities } from './plan-capabilities'

const model = { slug: 'model-id', name: 'Model Name', isCustom: false }

const provider = (driver: string, type: string) => ({
  driver, instanceId: driver, enabled: true, installed: true, status: 'ready',
  auth: { status: 'authenticated', type, email: 'fixture@invalid' },
  models: [model]
})

describe('projecting T3 plan capabilities', () => {
  it('publishes only native Go models from the authenticated built-in OpenCode instance', () => {
    const go = { ...model, slug: 'opencode-go/deepseek-v4.1-flash' }
    const row = { ...provider('opencode', 'oauth'), models: [model, go, { ...go, slug: 'opencode-go/custom', isCustom: true }] }
    expect(projectPlanCapabilities([row])).toEqual({ 'opencode-go': { state: 'connected',
      models: [{ id: go.slug, displayName: go.name }] } })
    expect(projectPlanCapabilities([{ ...row, instanceId: 'custom' }])).toEqual({})
    expect(projectPlanCapabilities([{ ...row, models: [model] }])).toEqual({ 'opencode-go': { state: 'disconnected' } })
  })

  it('uses the three built-in authenticated instances and publishes only native model ids and labels', () => {
    const codex = provider('codex', 'chatgpt')
    const custom = { slug: 'custom-model', name: 'Custom', isCustom: true }
    const namedWithEmail = { slug: 'safe-id', name: 'fixture@invalid', isCustom: false }

    expect(projectPlanCapabilities([
      { ...codex, models: [model, model, custom, namedWithEmail, { ...model, slug: 'fixture@invalid' }] },
      provider('claudeAgent', 'pro'),
      provider('antigravity', 'oauth-personal'),
      { ...codex, instanceId: 'another-instance' }
    ])).toEqual({
      codex: { state: 'connected', models: [{ id: 'model-id', displayName: 'Model Name' }, { id: 'safe-id', displayName: 'safe-id' }] },
      claude: { state: 'connected', models: [{ id: 'model-id', displayName: 'Model Name' }] },
      antigravity: { state: 'connected', models: [{ id: 'model-id', displayName: 'Model Name' }] }
    })
  })

  it('projects only the matching native reasoning option and its advertised default', () => {
    const descriptor = {
      id: 'effort', type: 'select', currentValue: 'high',
      options: [{ id: 'medium' }, { id: 'high' }, { id: 'xhigh' }, { id: 'max' }]
    }
    const withNative = { ...model, slug: 'claude-sonnet-5-5',
      capabilities: { optionDescriptors: [descriptor, { id: 'fastMode', type: 'boolean' }] } }
    const withNoLevels = { ...model, slug: 'claude-legacy', capabilities: null }

    expect(projectPlanCapabilities([
      { ...provider('claudeAgent', 'pro'), models: [withNative, withNoLevels] },
      { ...provider('antigravity', 'oauth-personal'), models: [withNative] }
    ])).toEqual({
      claude: { state: 'connected', models: [
        { id: 'claude-sonnet-5-5', displayName: 'Model Name', efforts: ['medium', 'high', 'xhigh', 'max'], defaultEffort: 'high' },
        { id: 'claude-legacy', displayName: 'Model Name' }
      ] },
      antigravity: { state: 'connected', models: [{ id: 'claude-sonnet-5-5', displayName: 'Model Name' }] }
    })
  })

  it('takes sign-out and disablement from native status even if T3 still lists models', () => {
    const codex = provider('codex', 'chatgpt')

    expect(projectPlanCapabilities([
      { ...codex, auth: { status: 'unauthenticated' } },
      { ...provider('claudeAgent', 'pro'), enabled: false },
      provider('antigravity', 'gemini-api-key')
    ])).toEqual({
      codex: { state: 'disconnected' },
      claude: { state: 'disconnected' },
      antigravity: { state: 'disconnected' }
    })
  })

  it('leaves unknown statuses alone and reports an authenticated plan with a pending catalog', () => {
    expect(projectPlanCapabilities([
      { ...provider('codex', 'chatgpt'), auth: { status: 'unknown' } },
      { ...provider('claudeAgent', 'pro'), models: [] },
      null
    ])).toEqual({ claude: { state: 'connected' } })
    expect(projectPlanCapabilities(undefined)).toEqual({})
  })

  it('reports a safe diagnostic for each built-in plan without publishing a failed native probe', () => {
    const log = vi.fn()

    expect(projectPlanCapabilities([
      { ...provider('antigravity', 'oauth-personal'), status: 'error' },
      { ...provider('claudeAgent', 'pro'), auth: { status: 'unauthenticated' } }
    ], log)).toEqual({ claude: { state: 'disconnected' } })
    expect(log.mock.calls).toEqual([
      ['codex', 'unknown', 'native_status_missing'],
      ['claude', 'disconnected', 'signed_out'],
      ['antigravity', 'unknown', 'probe_error'],
      ['opencode-go', 'unknown', 'native_status_missing']
    ])
  })
})

describe('projectPlanLabels (first run)', () => {
  it('never presents a failed probe, API key or Bedrock login as a locally ready subscription', async () => {
    const { pickWorkSubscription, projectPlanLabels } = await import('./plan-capabilities')
    for (const [driver, type, status] of [
      ['codex', 'apiKey', 'ready'], ['claudeAgent', 'bedrock', 'ready'],
      ['claudeAgent', 'apiKey', 'ready'], ['claudeAgent', 'customEndpoint', 'ready'], ['codex', 'chatgpt', 'error']
    ]) {
      const rows = [{ instanceId: driver, driver, enabled: true, installed: true, status,
        models: [{ slug: 'claude-sonnet-5-5', name: 'Claude Sonnet', isCustom: false }],
        auth: { status: 'authenticated', type } }]
      expect(projectPlanLabels(rows)).toEqual({})
      expect(pickWorkSubscription(rows)).toBeUndefined()
    }
  })

  it('uses the native Codex route when classifying a cached ChatGPT subscription', async () => {
    const { pickWorkSubscription, projectPlanLabels } = await import('./plan-capabilities')
    const codex = provider('codex', 'chatgpt')
    const native = {
      ...codex, auth: { ...codex.auth, label: 'ChatGPT Plus Subscription' },
      models: [{ ...model, slug: 'gpt-6.2-sol' }]
    }
    const redirected = { ...native, auth: { ...native.auth, endpoint: 'https://custom.example.test' } }

    expect(pickWorkSubscription([native])).toEqual({ instanceId: 'codex', model: 'gpt-6.2-sol' })
    expect(pickWorkSubscription([redirected])).toBeUndefined()
    expect(projectPlanLabels([redirected])).toEqual({})
    expect(projectPlanCapabilities([redirected])).toEqual({ codex: { state: 'disconnected' } })
  })

  it('reads the four connections and T3 plan names, never an address', async () => {
    const { projectPlanLabels } = await import('./plan-capabilities')
    const provider = (instanceId: string, extra: Record<string, unknown>) => ({
      instanceId, driver: instanceId, enabled: true, installed: true, status: 'ready', models: [], auth: { status: 'authenticated' }, ...extra
    })

    expect(projectPlanLabels([
      provider('claudeAgent', { auth: { status: 'authenticated', type: 'claude.ai', label: 'Claude Pro' } }),
      provider('codex', { auth: { status: 'authenticated', type: 'chatgpt', label: ['owner', 'mail.test'].join(String.fromCharCode(64)) } }),
      provider('antigravity', { installed: false }),
      provider('opencode', { auth: { status: 'unauthenticated' } }),
      provider('cursor', {})
    ])).toEqual({
      claude: { state: 'ready', label: 'Claude Pro' },
      codex: { state: 'ready' },
      antigravity: { state: 'not_installed' },
      opencode: { state: 'signed_out' }
    })
  })
})
