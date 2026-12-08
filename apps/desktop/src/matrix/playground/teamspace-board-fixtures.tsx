import { useMemo } from 'react'

import { TeamSpaceBoard } from '../team-space/board-wave-a/board'
import { approval, BOT, COMPANY, id, waveAMemoryServer, waveCard } from '../team-space/board-wave-a/memory-server'

/**
 * Teamspace Wave A board on an in-memory route (dev only): `?view=teamspace-board` for the grouped board,
 * `?view=teamspace-board-off` for the flag-off fallback to the existing board.
 */
const MEMBERS = [
  { memberRef: 'member-lan', displayName: 'Lan Nguyen' },
  { memberRef: 'member-minh', displayName: 'Minh Tran' },
  { memberRef: 'member-an', displayName: 'An Pham' }
]

const AGENTS = [
  { agentId: BOT, name: 'Gemini 4 Neon' },
  { agentId: id(801), name: 'GPT-6 Luna' }
]

function fixtureServer(off: boolean) {
  const server = waveAMemoryServer({
    keyPrefix: 'TSK',
    cards: [
      waveCard(1, { title: 'Draft the Q1 launch brief', priority: 'high', labels: ['launch', 'marketing'], owners: ['member-lan'],
        due: { kind: 'date', date: '2026-12-12' }, ball: { kind: 'human', reason: 'needs_action', actor: 'member-lan' },
        documents: [{ path: '/Shared/launch/q1-brief.md', kind: 'source' }], blocks: [id(4)] }),
      waveCard(2, { title: 'Pick the pricing page hero image', priority: 'low', labels: ['design'], owners: ['member-minh'],
        ball: { kind: 'human', reason: 'review_needed', actor: 'member-minh' } }),
      waveCard(3, { title: 'Research competitor onboarding flows', status: 'in_progress', stateGroup: 'started', priority: 'medium',
        executorBot: BOT, ball: { kind: 'bot', reason: 'bot_running', actor: BOT }, owners: ['member-an'], labels: ['research'] }),
      waveCard(4, { title: 'Publish the launch announcement to the press list', status: 'blocked', stateGroup: 'blocked', priority: 'urgent',
        blockedBy: [id(1)], owners: ['member-lan'], due: { kind: 'date', date: '2026-12-01' },
        ball: { kind: 'human', reason: 'approval_needed', actor: 'member-lan' },
        approvals: [approval(1, { summary: 'Email the announcement to 240 press contacts from GPT-6 Luna', payload: {
          agentId: id(801), category: 'outreach', recipients: 240, template: 'launch-announcement-v3', sendAt: '2026-12-08T02:00:00Z'
        } })] }),
      waveCard(5, { title: 'Clean up the Leadership folder index', status: 'done', stateGroup: 'completed', owners: ['member-an'] }),
      waveCard(6, { title: 'Customer asked for a CSV export of invoices', status: 'suggested', stateGroup: 'triage',
        ball: { kind: 'human', reason: 'triage', actor: null } }),
      waveCard(7, { title: 'Old idea: weekly digest bot', status: 'cancelled', stateGroup: 'cancelled' }),
      ...Array.from({ length: 28 }, (_, index) => waveCard(20 + index, {
        title: `Follow up with partner ${index + 1}`, priority: index % 3 === 0 ? 'medium' : 'none',
        owners: [MEMBERS[index % 3]!.memberRef], labels: index % 4 === 0 ? ['partners'] : []
      }))
    ],
    views: [
      { id: id(700), scope: 'company', channel: null, name: 'Urgent across the company',
        definition: { layout: 'list', group_by: 'priority', sort: 'due', filters: {}, display_properties: ['short_key', 'priority', 'owners', 'due', 'ball'] },
        revision: 1 },
      { id: id(701), scope: 'personal', channel: null, name: 'My board',
        definition: { layout: 'board', group_by: 'state_group', sort: 'rank', filters: {}, display_properties: ['short_key', 'priority', 'labels', 'owners'] },
        revision: 1 }
    ],
    options: {
      agentIds: [BOT, id(801)],
      categories: [
        { category: 'research', label: 'Research', autoComplete: false, spendsMoney: false, externalSend: false },
        { category: 'outreach', label: 'Outreach', autoComplete: false, spendsMoney: false, externalSend: true },
        { category: 'ads', label: 'Ad buying', autoComplete: false, spendsMoney: true, externalSend: false }
      ]
    }
  })

  if (off) {
    server.off()
  }

  return server
}

export function PlaygroundTeamspaceBoard({ off = false }: { off?: boolean }) {
  const server = useMemo(() => fixtureServer(off), [off])

  return (
    // The shell frame the board sits in, so its right card draws as it does in Team space.
    <main className="atum-shell relative flex h-dvh min-h-0 w-full overflow-hidden p-2 text-(--atum-ink)" data-atum-shell>
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-(--atum-r-panel) bg-(--atum-main-bg)">
        <TeamSpaceBoard
        agents={AGENTS}
        citationChannels={{ [id(600)]: 'launch', [id(601)]: 'design' }}
        client={server.client}
        companyId={COMPANY}
        members={MEMBERS}
        projects={[{ id: id(650), displayName: 'Q1 launch' }]}
        scope={`playground-${off ? 'off' : 'on'}`}
        viewerManages
          viewerMemberRef="member-lan"
        />
      </div>
    </main>
  )
}
