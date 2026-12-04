import { describe, expect, it } from 'vitest'

import type { MatrixSnapshot } from './matrix'
import { matrixAssistantInviter, matrixBlockableInviter } from './matrix-invitation'

const facts: Pick<
  MatrixSnapshot,
  'identity' | 'assistant' | 'agents' | 'apps' | 'appParticipants' | 'officialAccounts' | 'founder'
> = {
  identity: { userId: '@alice:atum.example', deviceId: 'ALICE' },
  assistant: { userId: '@atum:atum.example', deviceId: 'ATUM' },
  agents: [
    { principal: 'local', userId: '@agent-local:atum.example', isDefault: false, ready: true, hermes: 'ready', atumModel: true },
    { principal: 'remote', userId: '@agent-remote:evil.org', isDefault: false, ready: true, hermes: 'ready', atumModel: true }
  ],
  apps: {
    state: 'ready',
    apps: [
      {
        app_id: 'moon',
        app: 'moon',
        availability: 'available',
        name: { en: 'Moon' },
        roster_order: 1,
        link: { state: 'linked' },
        bot: {
          user_id: '@moon-bot:atum.example',
          display_name: 'Moon',
          state: 'active',
          device: 'MOON',
          consent: 'accepted',
          groups: true
        }
      } as unknown as NonNullable<MatrixSnapshot['apps']>['apps'][number]
    ],
    connections: {}
  },
  appParticipants: [{ appId: 'helper', userId: '@helper-bot:atum.example', name: 'Helper' }],
  officialAccounts: [{ userId: '@official:atum.example', tier: 'official' }],
  founder: { userId: '@founder:atum.example', verification: 'official' }
}

describe('matrixAssistantInviter', () => {
  it('matches only known local registered agents and app bots on the local homeserver', () => {
    expect(matrixAssistantInviter(facts, '@atum:atum.example')).toBe(true)
    expect(matrixAssistantInviter(facts, '@agent-local:atum.example')).toBe(true)
    expect(matrixAssistantInviter(facts, '@moon-bot:atum.example')).toBe(true)
    expect(matrixAssistantInviter(facts, '@helper-bot:atum.example')).toBe(true)
  })

  it('rejects federated lookalikes, unknown @agent-* locals, and malformed ids', () => {
    expect(matrixAssistantInviter(facts, '@agent-x:evil.org')).toBe(false)
    expect(matrixAssistantInviter(facts, '@agent-remote:evil.org')).toBe(false)
    expect(matrixAssistantInviter(facts, '@agent-spoof:atum.example')).toBe(false)
    expect(matrixAssistantInviter(facts, '@bob:atum.example')).toBe(false)
    expect(matrixAssistantInviter(facts, 'malformed')).toBe(false)
    expect(matrixAssistantInviter(facts, undefined)).toBe(false)
  })
})

describe('matrixBlockableInviter', () => {
  it('allows blocking ordinary local and federated human inviters', () => {
    expect(matrixBlockableInviter(facts, '@bob:atum.example')).toBe(true)
    expect(matrixBlockableInviter(facts, '@stranger:evil.org')).toBe(true)
  })

  it('refuses self, own agents, app bots, official accounts, and founder', () => {
    for (const protectedId of [
      '@alice:atum.example',
      '@atum:atum.example',
      '@agent-local:atum.example',
      '@moon-bot:atum.example',
      '@helper-bot:atum.example',
      '@official:atum.example',
      '@founder:atum.example',
      undefined
    ]) {
      expect(matrixBlockableInviter(facts, protectedId)).toBe(false)
    }
  })

  it('fails closed while the official-accounts directory has not loaded', () => {
    const unloaded = { ...facts, officialAccounts: undefined, founder: undefined }

    expect(matrixBlockableInviter(unloaded, '@bob:atum.example')).toBe(false)
    expect(matrixBlockableInviter(unloaded, '@official:atum.example')).toBe(false)
    expect(matrixBlockableInviter(unloaded, '@founder:atum.example')).toBe(false)

    // Once loaded (even if empty), ordinary inviters become blockable again.
    expect(matrixBlockableInviter({ ...unloaded, officialAccounts: [] }, '@bob:atum.example')).toBe(true)
  })
})
