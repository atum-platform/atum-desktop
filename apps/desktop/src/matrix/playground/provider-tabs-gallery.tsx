import { useState } from 'react'

import { resetAccountConnections } from '@/app/connections/store'
import { $work } from '@/app/work/store'

import type { AccountConnectionsView } from '../../../shared/account-connections'
import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../../shared/account-connections'
import type { MatrixRoom } from '../../../shared/matrix'
import type { MatrixWorkViewState, WorkAgentPlans } from '../../../shared/matrix-work'
import { MatrixModelPicker } from '../model-picker'

/**
 * A cloud assistant's picker while Claude is in each state its tab can have, on fixture data (dev only):
 * `picker-relay-fixture.html?relay=tab-<state>[&levels=0][&lang=vi]`. GPT-6 Luna answers, as in the report the states come from.
 * The bridge writes what it was asked to `window.__asked`, for model-picker.browser-proof.mjs.
 */
export const PROVIDER_TAB_STATES = [
  'tab-signed-out',
  'tab-expired',
  'tab-empty',
  'tab-work-off',
  'tab-work-offline',
  'tab-work-starting',
  'tab-loading',
  'tab-error',
  'tab-connected'
] as const
export type ProviderTabState = (typeof PROVIDER_TAB_STATES)[number]

const AGENT = '00000000-0000-4000-8000-00000000c0df'

const ROOM: MatrixRoom = {
  id: '!tabs:atum.invalid',
  name: 'Rin',
  membership: 'join',
  encrypted: false,
  assistant: true
}

const WORK_VIEW: Partial<Record<ProviderTabState, MatrixWorkViewState>> = {
  'tab-work-off': 'off',
  'tab-work-offline': 'unavailable',
  'tab-work-starting': 'starting'
}

const CLAUDE_MODELS = [
  'Fable 5.2',
  'Opus 5.5',
  'Sonnet 5.5',
  'Haiku 5.5',
  'Opus 5',
  'Sonnet 5',
  'Haiku 5',
  'Opus 4.8',
  'Sonnet 4.8',
  'Haiku 4.8',
  'Opus 4.5',
  'Sonnet 4.5'
]

function plansFor(state: ProviderTabState, levels: boolean): WorkAgentPlans {
  if (state === 'tab-error') {
    return { published: false, plans: {}, selection: null, status: 'error', errorCode: 'fixture' }
  }

  return {
    published: state !== 'tab-loading',
    plans: {
      codex: {
        state: 'connected',
        models: [
          { id: 'gpt-6-luna', displayName: 'GPT-6 Luna', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }
        ]
      },
      claude: {
        state: state === 'tab-signed-out' || state === 'tab-expired' ? 'disconnected' : 'connected',
        models:
          state === 'tab-connected'
            ? CLAUDE_MODELS.map(name => ({
                id: `claude-${name.toLowerCase().replaceAll(/[ .]/gu, '-')}`,
                displayName: `Claude ${name}`,
                efforts: ['low', 'medium', 'high', 'max'] as const,
                defaultEffort: 'high' as const
              }))
            : []
      }
    },
    ...(levels ? { efforts: ['low', 'medium', 'high', 'max'] as const } : {}),
    selection: {
      provider: 'atum-work',
      plan: 'codex',
      model: 'gpt-6-luna',
      revision: 2,
      ...(levels ? { effort: 'medium' as const } : {})
    },
    status: 'ok'
  }
}

function connectionsFor(state: ProviderTabState): AccountConnectionsView {
  const status =
    state === 'tab-signed-out' ? 'not_connected' : state === 'tab-expired' ? 'needs_attention' : 'connected'

  return {
    ...ACCOUNT_CONNECTIONS_FIXTURE,
    connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(each =>
      each.id === 'claude' && each.kind === 'plan'
        ? { ...each, status, ...(status === 'not_connected' ? { devices: [] } : {}) }
        : each
    )
  }
}

function stubBridge(state: ProviderTabState, levels: boolean) {
  const asked: string[] = []

  const plans = plansFor(state, levels)

  ;(window as unknown as { __asked: string[] }).__asked = asked

  Object.assign(window.atumMatrix as unknown as Record<string, unknown>, {
    work: {
      readAgentPlans: async () => plans,
      readConnections: async () => connectionsFor(state),
      selectRelay: async (_agent: string, model: string, plan: string) => ({
        provider: 'atum-work',
        plan,
        model,
        revision: 3
      }),
      setWork: async (on: boolean) => void asked.push(`setWork:${on}`),
      open: async () => {
        asked.push('open')
        $work.set({ view: 'starting', protons: 'ok' })
      },
      retry: async () => void asked.push('retry'),
      openPlanConnect: async (plan: string) => void asked.push(`openPlanConnect:${plan}`)
    }
  })

  resetAccountConnections()
  $work.set({
    view: WORK_VIEW[state] ?? 'ready',
    plansReady: state !== 'tab-work-starting',
    protons: 'ok',
    ...(state === 'tab-loading' ? { publicationPending: true } : {})
  })
}

export function ProviderTabPicker({ state }: { state: ProviderTabState }) {
  const [ready] = useState(() => {
    stubBridge(state, new URLSearchParams(location.search).get('levels') !== '0')

    return true
  })

  return ready ? (
    <div className="flex flex-1 items-end justify-end p-8">
      <MatrixModelPicker
        agentPrincipal={AGENT}
        cloud
        cloudChoice={{ offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nguyet-thuc' }}
        disabled={false}
        fail={() => {}}
        here="cloud"
        local
        managed
        onSubscriptions={() => {}}
        room={ROOM}
        side="top"
      />
    </div>
  ) : null
}
