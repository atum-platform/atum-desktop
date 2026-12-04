import '../../styles.css'

import { createRoot } from 'react-dom/client'

import { AtumMainHeaderSurface } from '@/app/atum/shell-surface'
import { I18nProvider } from '@/i18n'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../../shared/matrix-assistant-room'
import type { WorkAgentPlans } from '../../../shared/matrix-work'
import type { WorkRelayMachine } from '../../../shared/matrix-work-relay'
import { MatrixAgentTitlePlace } from '../agent-home-control'
import { MatrixAppearance } from '../appearance'
import { MatrixProfileAvatar } from '../profile-avatar'
import { MatrixRosterConversations } from '../roster-conversations'

/**
 * The place icon beside assistant names (agent-place.ts), dev only, on fixture data: the real roster
 * and the real header layout leaf with six cloud assistants, one on an Atum model (the cloud), one
 * on a Claude plan through the Mac mini, one through a MacBook Air, one whose only Mac (a Mac Studio)
 * is off, and two whose plan two Macs serve: one with this Mac among them (this Mac), one without
 * (a generic Mac, "Working on your Macs"). The rows mix long and short previews, unread badges and
 * one row with neither a preview nor a badge, so the icon's place at a row's bottom right can be
 * checked against all of them (owner 2026-11-29). Each latest message is dated at its row's top
 * right (owner 2026-12-03): a clock today, a weekday this week, a short date beyond. The full playground cannot load in a
 * plain browser (relay-entry.tsx says why), so the screenshots come from here (agent-place-fixture.html).
 */
const OWNER = '@owner:atum.invalid'
const MINI: WorkRelayMachine = { id: 'svc-mini', name: 'Mac mini', kind: 'mac-mini', online: true }
const AIR: WorkRelayMachine = { id: 'svc-air', name: 'MacBook Air', kind: 'laptop', online: true }

const agent = (principal: string, name: string, title?: string): MatrixAgentView => ({
  principal,
  userId: `@${principal}:atum.invalid`,
  name,
  title,
  isDefault: false,
  ready: true,
  hermes: 'ready',
  atumModel: true,
  answering: 'cloud'
})

const AGENTS = [
  agent('sky', 'Sky', 'Research'),
  agent('rin', 'Rin', 'Engineering'),
  agent('lan', 'Lan', 'Writing'),
  agent('kai', 'Kai', 'Design'),
  // Two serving Macs on (owner 2026-11-29: these showed no icon): this Mac among them, then neither.
  agent('ray', 'Ray'),
  agent('axe', 'Axe', 'Sales')
]

const PLANS: Record<string, WorkAgentPlans> = {
  sky: { published: true, plans: {}, selection: null },
  rin: {
    published: true,
    plans: { claude: { state: 'connected' } },
    selection: { provider: 'atum-work', plan: 'claude', model: 'claude-opus', revision: 1 },
    machines: { claude: [MINI, { ...AIR, online: false }] }
  },
  lan: {
    published: true,
    plans: { codex: { state: 'connected' } },
    selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-sol', revision: 1 },
    machines: { codex: [AIR] }
  },
  // Its only Mac is off: the turn waits or falls back, and the icon is dimmed as in the picker.
  kai: {
    published: true,
    plans: { antigravity: { state: 'connected' } },
    selection: { provider: 'atum-work', plan: 'antigravity', model: 'gemini', revision: 1 },
    machines: { antigravity: [{ id: 'svc-studio', name: 'Mac Studio', kind: 'mac-studio', online: false }] }
  },
  ray: {
    published: true,
    plans: { claude: { state: 'connected' } },
    selection: { provider: 'atum-work', plan: 'claude', model: 'claude-opus', revision: 1 },
    machines: { claude: [MINI, { ...AIR, name: 'MacBook Pro', thisMac: true }] }
  },
  axe: {
    published: true,
    plans: { codex: { state: 'connected' } },
    selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-sol', revision: 1 },
    machines: { codex: [MINI, AIR] }
  }
}

const room = (each: MatrixAgentView, at: number, text?: string, unread: Partial<MatrixRoom> = {}): MatrixRoom => ({
  id: `!${each.principal}:atum.invalid`,
  name: each.name ?? each.principal,
  membership: 'join',
  encrypted: true,
  roomType: MATRIX_ASSISTANT_ROOM_TYPE,
  agentPrincipal: each.principal,
  assistant: true,
  lastActiveAt: at,
  ...(text ? { preview: { kind: 'text' as const, text, own: false, at } } : {}),
  ...unread,
  participants: [
    { userId: OWNER, membership: 'join' },
    { userId: each.userId, membership: 'join' }
  ]
})

const MINUTE_MS = 60_000
const NOW = Date.now()
const ago = (minutes: number) => NOW - minutes * MINUTE_MS

const SNAPSHOT = {
  state: 'ready',
  identity: { userId: OWNER, deviceId: 'OWNER' },
  ownProfile: { userId: OWNER, displayName: 'Owner', avatarMxc: null },
  agents: AGENTS,
  rooms: [
    room(AGENTS[0]!, ago(4), 'Three sources agree on the date, and the fourth one only disagrees about the time zone.', { unreadNotifications: 3 }),
    room(AGENTS[1]!, ago(95), 'The tests pass on the branch.', { highlights: 1, unreadNotifications: 1 }),
    room(AGENTS[2]!, ago(26 * 60), 'Draft two is in Drive with the comments from the review folded in.'),
    room(AGENTS[3]!, ago(3 * 24 * 60), 'Two layouts to compare.', { unread: true }),
    // Neither a preview nor a badge: only the name, and the icon at the bottom right.
    room(AGENTS[4]!, ago(4 * 24 * 60)),
    room(AGENTS[5]!, ago(12 * 24 * 60), 'Three leads to follow up.', { unreadNotifications: 12 })
  ],
  roomId: '!rin:atum.invalid'
} as unknown as MatrixSnapshot

;(window as unknown as { atumMatrix: unknown }).atumMatrix = {
  command: async () => null,
  work: { readAgentPlans: async (principal: string) => PLANS[principal] ?? null }
}

function Header({ who }: { who: MatrixAgentView }) {
  return (
    <AtumMainHeaderSurface data-agent-place-fixture-header={who.principal} leadsRow={false} reserveOverlay={false}>
      <div className="flex min-w-0 flex-1 items-center gap-2.5" data-matrix-header-identity>
        <button
          aria-describedby={`place-${who.principal}`}
          className="atum-header-identity -ms-1.5 flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-0.5"
          type="button"
        >
          <MatrixProfileAvatar
            className="size-[22px] shrink-0 rounded-lg text-xs"
            id={who.principal}
            name={who.name ?? ''}
            scopeKey={OWNER}
            target={{ kind: 'agent', principal: who.principal }}
          />
          <span className="max-w-full shrink-0 truncate [font:var(--ak-t-headline)]">{who.name}</span>
        </button>
        {/* As app.tsx lays out the title bar: the place right after the name's button, then the title. */}
        <span className="-ms-2.5 flex shrink-0 items-center empty:hidden">
          <MatrixAgentTitlePlace accountUserId={OWNER} agent={who} labelId={`place-${who.principal}`} />
        </span>
        <span className="truncate text-[0.8125rem] text-(--atum-ink-faint)">{who.title}</span>
      </div>
    </AtumMainHeaderSurface>
  )
}

createRoot(document.getElementById('root')!).render(
  <I18nProvider configClient={null} initialLocale="en">
    <MatrixAppearance />
    <main className="atum-shell atum-window-ground flex h-dvh min-h-0 gap-6 overflow-hidden p-6 text-(--atum-ink)">
      <aside className="w-72 shrink-0 overflow-hidden rounded-xl border border-(--atum-line) px-2 py-2" data-agent-place-fixture-roster>
        <MatrixRosterConversations
          assistantOpening={false}
          cloudOnly
          fail={() => undefined}
          onOpen={() => undefined}
          openAgentChat={() => undefined}
          openAssistant={() => undefined}
          snapshot={SNAPSHOT}
        />
      </aside>
      <section className="flex min-w-0 flex-1 flex-col gap-3" data-agent-place-fixture-headers>
        {AGENTS.map(each => (
          <div className="overflow-hidden rounded-xl border border-(--atum-line)" key={each.principal}>
            <Header who={each} />
          </div>
        ))}
      </section>
    </main>
  </I18nProvider>
)
