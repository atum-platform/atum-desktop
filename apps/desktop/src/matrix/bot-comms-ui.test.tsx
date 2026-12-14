import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import type {
  MatrixAgentAttributionBridge,
  MatrixAgentAttributionResult,
  MatrixVerifiedAgentAttribution
} from '../../shared/matrix-agent-attribution'
import type { MatrixGuestContact, MatrixGuestIntroBridge } from '../../shared/matrix-guest-intro'
import type {
  MatrixPeerBotBridge,
  MatrixPeerBotRequest,
  MatrixPeerBotResponse,
  MatrixPeerBotRoom
} from '../../shared/matrix-peer-bots'

import {
  AGENT_ATTRIBUTION_DEBOUNCE_MS,
  AGENT_ATTRIBUTION_VERIFIED_TTL_MS,
  resetMatrixAgentAttributionStoreForTest
} from './agent-attribution-store'
import { GuestIntroRow } from './assistant-card/guest-intro-dialog'
import { PEER_BOT_INVITE_RETRY_DELAYS_MS, PeerBotsRow } from './assistant-card/peer-bots-panel'
import { botCommsCopies } from './bot-comms-copy'
import { ConversationMembership } from './conversation-controls'
import { resetMatrixGuestIntroStoreForTest } from './guest-intro-store'
import { resetMatrixPeerBotsStoreForTest } from './peer-bots-store'
import { resetMatrixHandlesForTest } from './person-handles'
import { MatrixRosterConversations } from './roster-conversations'
import { MatrixDirectAssistantAttribution, verifiedAssistantLabel } from './verified-assistant'

const OWNER = '@minh:atum.test'
const ASSISTANT_ID = '00000000-0000-4000-8000-aaaaaaaa1111'
const AGENT_PRINCIPAL = '00000000-0000-4000-8000-dddddddd4444'
const FRIEND_AGENT = '@agent-0123456789abcdef0123:atum.test'
const SPOOF_AGENT = '@agent-fedcba9876543210fedc:atum.test'
const BOB = '@bob:atum.test'

const bobsAssistant: MatrixVerifiedAgentAttribution = {
  ownerMxid: BOB,
  ownerDisplayName: 'Bob',
  assistantDisplayName: 'Pip',
  kind: 'assistant'
}

const lan: MatrixAgentView = {
  principal: AGENT_PRINCIPAL,
  userId: '@agent-aaaaaaaaaaaaaaaaaaaa:atum.test',
  name: 'Lan',
  isDefault: false,
  ready: true,
  hermes: 'ready',
  atumModel: true,
  assistantId: ASSISTANT_ID
}

function baseSnapshot(extra: Partial<MatrixSnapshot> = {}): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId: OWNER, deviceId: 'MAC' },
    ownProfile: { userId: OWNER, displayName: 'Minh', avatarMxc: null },
    agents: [lan],
    officialAccounts: [],
    rooms: [
      {
        id: '!bob:atum.test',
        name: 'Bob',
        membership: 'join',
        encrypted: false,
        direct: true,
        participants: [
          { userId: OWNER, membership: 'join' },
          { userId: BOB, membership: 'join' }
        ]
      }
    ],
    roomId: null,
    messages: [],
    error: null,
    ...extra
  } as MatrixSnapshot
}

function bridges(parts: {
  agentAttribution?: MatrixAgentAttributionBridge
  guestIntro?: MatrixGuestIntroBridge
  peerBots?: MatrixPeerBotBridge
}) {
  const command = vi.fn<MatrixUiBridge['command']>().mockResolvedValue(null)
  window.atumMatrix = { command, ...parts } as unknown as MatrixUiBridge

  return command
}

function show(child: ReactNode, locale: 'en' | 'vi' = 'en') {
  return render(
    <I18nProvider configClient={null} initialLocale={locale}>
      {child}
    </I18nProvider>
  )
}

const pendingIncoming: MatrixPeerBotRoom = {
  room: '!peer:atum.test',
  role: 'peer',
  state: 'pending_peer',
  myState: 'pending',
  peerState: 'active',
  myDailyTurns: 20,
  maxDepth: 3,
  myScope: null,
  peerOwnerMxid: BOB,
  peerOwnerDisplayName: 'Bob',
  peerAgentMxid: FRIEND_AGENT,
  revision: 1,
  createdAt: '2026-12-05T05:00:00Z',
  activatedAt: null,
  revokedAt: null
}

const pendingOutgoing: MatrixPeerBotRoom = {
  ...pendingIncoming,
  room: '!out:atum.test',
  role: 'initiator',
  myState: 'active',
  peerState: 'pending',
  myDailyTurns: 25,
  maxDepth: 2,
  myScope: 'Only discuss scheduling.',
  peerOwnerMxid: '@carol:atum.test',
  peerOwnerDisplayName: 'Carol',
  peerAgentMxid: null
}

const active: MatrixPeerBotRoom = {
  ...pendingIncoming,
  room: '!active:atum.test',
  role: 'initiator',
  state: 'active',
  myState: 'active',
  peerOwnerDisplayName: 'Dana',
  peerOwnerMxid: '@dana:atum.test'
}

const revoked: MatrixPeerBotRoom = {
  ...active,
  room: '!gone:atum.test',
  state: 'revoked',
  myState: 'revoked',
  peerOwnerDisplayName: 'Eve',
  peerOwnerMxid: '@eve:atum.test'
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  resetMatrixHandlesForTest()
  resetMatrixAgentAttributionStoreForTest()
  resetMatrixGuestIntroStoreForTest()
  resetMatrixPeerBotsStoreForTest()
})

afterEach(() => {
  cleanup()
  resetMatrixAgentAttributionStoreForTest()
  resetMatrixGuestIntroStoreForTest()
  resetMatrixPeerBotsStoreForTest()
  resetMatrixHandlesForTest()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'atumMatrix')
})

describe('verified assistant labels', () => {
  const copy = botCommsCopies.en

  it('names a person’s or an organization’s assistant, and the owner’s own as theirs', () => {
    expect(verifiedAssistantLabel(copy, bobsAssistant, OWNER)).toBe('Bob’s assistant')
    expect(verifiedAssistantLabel(copy, { ...bobsAssistant, ownerKind: 'organization', ownerMxid: null, ownerDisplayName: 'Acme' }, OWNER)).toBe(
      'Assistant from Acme'
    )
    expect(verifiedAssistantLabel(copy, { ...bobsAssistant, ownerMxid: OWNER }, OWNER)).toBe('Your assistant')
    expect(verifiedAssistantLabel(copy, { ...bobsAssistant, ownerDisplayName: '  ' }, OWNER)).toBe('Verified assistant')
    expect(verifiedAssistantLabel(botCommsCopies.vi, bobsAssistant, OWNER)).toBe('Trợ lý của Bob')
  })
})

describe('Requests inbox attribution', () => {
  function requests(rooms: MatrixRoom[], lookup: MatrixAgentAttributionBridge['lookup']) {
    bridges({ agentAttribution: { lookup } })
    const snapshot = baseSnapshot({ rooms: [...baseSnapshot().rooms, ...rooms] })

    return show(
      <MatrixRosterConversations
        agentActions={null}
        assistantOpening={false}
        fail={() => {}}
        onEditAgent={() => {}}
        onOpen={() => {}}
        openAgentChat={() => {}}
        openAssistant={() => {}}
        query=""
        snapshot={snapshot}
      />
    )
  }

  it('shows "Bob’s assistant" only from the platform, never from a spoofed display name', async () => {
    const lookup = vi.fn<MatrixAgentAttributionBridge['lookup']>(async () => ({
      ok: true,
      agents: { [FRIEND_AGENT]: bobsAssistant }
    }))

    const view = requests(
      [
        { id: '!friend:atum.test', name: 'Plans', membership: 'invite', encrypted: false, inviterId: FRIEND_AGENT },
        {
          id: '!spoof:atum.test',
          name: 'Hello',
          membership: 'invite',
          encrypted: false,
          inviterId: SPOOF_AGENT,
          inviterName: 'Alice’s assistant'
        },
        {
          id: '!human:atum.test',
          name: 'Hi',
          membership: 'invite',
          encrypted: false,
          inviterId: '@mallory:atum.test',
          inviterName: 'Alice’s assistant'
        }
      ],
      lookup
    )

    const friendRow = () => view.container.querySelector('[data-matrix-room="!friend:atum.test"]')!
    await waitFor(() => expect(friendRow().querySelector('[data-request-attribution-verified="true"]')).toBeTruthy())
    expect(within(friendRow() as HTMLElement).getByText('Bob’s assistant')).toBeTruthy()
    // Only same-server @agent-<20hex> IDs are ever asked about, the human never.
    expect(lookup).toHaveBeenCalledTimes(1)
    expect([...lookup.mock.calls[0][0]].sort()).toEqual([FRIEND_AGENT, SPOOF_AGENT].sort())

    // The platform did not vouch for the spoof: a neutral "Assistant", never an owner's name.
    const spoof = view.container.querySelector('[data-matrix-room="!spoof:atum.test"]')!
    expect(spoof.querySelector('[data-request-attribution-verified="false"]')?.textContent).toBe('Assistant')
    expect(spoof.querySelector('[data-verified-assistant="true"]')).toBeNull()

    const human = view.container.querySelector('[data-matrix-room="!human:atum.test"]')!
    expect(human.querySelector('[data-request-attribution]')).toBeNull()
    expect(view.container.querySelectorAll('[data-verified-assistant="true"]')).toHaveLength(1)
  })

  it('never turns a failed check into "unverified" on the row', async () => {
    const lookup = vi.fn<MatrixAgentAttributionBridge['lookup']>(async () => ({ ok: false, code: 'unavailable' }))

    const view = requests(
      [{ id: '!friend:atum.test', name: 'Plans', membership: 'invite', encrypted: false, inviterId: FRIEND_AGENT }],
      lookup
    )

    await waitFor(() => expect(lookup).toHaveBeenCalled())
    const row = view.container.querySelector('[data-matrix-room="!friend:atum.test"]')!
    await waitFor(() => expect(row.querySelector('[data-request-attribution]')).toBeNull())
    expect(row.textContent).not.toContain('Assistant')
  })
})

describe('Safe Invite Preview', () => {
  const invite: MatrixRoom = {
    id: '!peer:atum.test',
    name: 'Plans',
    membership: 'invite',
    encrypted: false,
    inviterId: FRIEND_AGENT,
    inviterName: 'Pip'
  }

  it('shows the verified owner and their exact ID', async () => {
    bridges({ agentAttribution: { lookup: vi.fn(async () => ({ ok: true as const, agents: { [FRIEND_AGENT]: bobsAssistant } })) } })
    const view = show(<ConversationMembership room={invite} snapshot={baseSnapshot()} />)

    await waitFor(() => expect(view.container.querySelector('[data-invite-attribution="verified"]')).toBeTruthy())
    expect(screen.getByText('Verified · Bob’s assistant')).toBeTruthy()
    expect(view.container.querySelector('[data-invite-owner-id]')?.textContent).toBe(BOB)
    expect(view.container.querySelector('[data-invite-inviter-id]')?.textContent).toBe(FRIEND_AGENT)
  })

  it('handles a nullable owner ID and an organization cleanly', async () => {
    bridges({
      agentAttribution: {
        lookup: vi.fn(async () => ({
          ok: true as const,
          agents: { [FRIEND_AGENT]: { ...bobsAssistant, ownerMxid: null, ownerDisplayName: 'Acme', ownerKind: 'organization' as const } }
        }))
      }
    })
    const view = show(<ConversationMembership room={invite} snapshot={baseSnapshot()} />)

    await waitFor(() => expect(screen.getByText('Verified · Assistant from Acme')).toBeTruthy())
    expect(view.container.querySelector('[data-invite-owner-id]')).toBeNull()
  })

  it('says a failed check as a failure with Retry, and keeps Accept, Decline and Decline & block usable', async () => {
    const lookup = vi
      .fn<MatrixAgentAttributionBridge['lookup']>()
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: true, agents: { [FRIEND_AGENT]: bobsAssistant } })

    bridges({ agentAttribution: { lookup } })
    const view = show(<ConversationMembership room={invite} snapshot={baseSnapshot()} />)

    const band = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-invite-attribution-error]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(band.getAttribute('data-error-code')).toBe('unavailable')
    expect(within(band).getByText('Couldn’t verify whether this is someone’s assistant.')).toBeTruthy()
    expect(view.container.querySelector('[data-invite-unverified]')).toBeNull()

    for (const name of ['Accept invitation', 'Decline invitation', 'Decline & block']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(false)
    }

    fireEvent.click(within(band).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByText('Verified · Bob’s assistant')).toBeTruthy())
    expect(lookup).toHaveBeenCalledTimes(2)
  })

  it('offers the pending bot-to-bot request inline, with cost and loop limits before Accept', async () => {
    const request = vi.fn<MatrixPeerBotBridge['request']>(async (input: MatrixPeerBotRequest) =>
      input.action === 'list'
        ? { ok: true, value: { kind: 'list', rooms: [pendingIncoming] } }
        : input.action === 'accept'
          ? {
              ok: true,
              value: { kind: 'accept', room: { ...pendingIncoming, state: 'active', myState: 'active' } }
            }
          : { ok: false, code: 'invalid' }
    )

    bridges({
      agentAttribution: { lookup: vi.fn(async () => ({ ok: true as const, agents: { [FRIEND_AGENT]: bobsAssistant } })) },
      peerBots: { request }
    })
    const view = show(<ConversationMembership room={invite} snapshot={baseSnapshot()} />)

    const banner = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-peer-bot-invite="!peer:atum.test"]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(within(banner).getByText('Bob would like their assistant to chat with Lan.')).toBeTruthy()
    expect(banner.querySelector('[data-peer-bot-invite-disclosure]')?.textContent).toContain(
      'Each owner pays for their own assistant.'
    )
    expect(banner.querySelector('[data-peer-bot-invite-disclosure]')?.textContent).toContain('3 replies in a row')

    fireEvent.click(within(banner).getByRole('button', { name: 'Review & accept' }))
    const dialog = await screen.findByRole('dialog', { name: 'Accept bot-to-bot chat' })
    expect(within(dialog).getByText('They set it to stop after 3 replies in a row.')).toBeTruthy()
    expect(within(dialog).getByText('Private to you — never shared with the other owner or their assistant.')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept' }))

    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        { action: 'list', assistantId: AGENT_PRINCIPAL },
        expect.anything()
      )
    )
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        { action: 'accept', assistantId: AGENT_PRINCIPAL, roomId: '!peer:atum.test', dailyTurns: 20, scope: null },
        expect.anything()
      )
    )
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ assistantId: ASSISTANT_ID }), expect.anything())
    // The Matrix invitation's own answers are untouched.
    expect(screen.getByRole('button', { name: 'Accept invitation' })).toBeTruthy()
  })

  it('drops cached invite consent when the roster record disappears and discovers the replacement principal', async () => {
    const replacement = { ...lan, name: 'Mai', principal: '00000000-0000-4000-8000-eeeeeeee5555' }
    const request = vi.fn<MatrixPeerBotBridge['request']>().mockResolvedValue({
      ok: true,
      value: { kind: 'list', rooms: [pendingIncoming] }
    })
    bridges({ peerBots: { request } })
    const preview = (agents: MatrixAgentView[]) => (
      <I18nProvider configClient={null} initialLocale="en">
        <ConversationMembership room={invite} snapshot={baseSnapshot({ agents })} />
      </I18nProvider>
    )

    const view = render(preview([lan]))
    fireEvent.click(await screen.findByRole('button', { name: 'Review & accept' }))
    expect(await screen.findByRole('dialog', { name: 'Accept bot-to-bot chat' })).toBeTruthy()

    view.rerender(preview([{ ...lan, assistantId: undefined }]))
    expect(view.container.querySelector('[data-peer-bot-invite]')).toBeNull()
    expect(screen.queryByRole('dialog', { name: 'Accept bot-to-bot chat' })).toBeNull()
    expect(request).toHaveBeenCalledTimes(1)

    view.rerender(preview([replacement]))
    expect(await screen.findByText('Bob would like their assistant to chat with Mai.')).toBeTruthy()
    expect(request).toHaveBeenLastCalledWith({ action: 'list', assistantId: replacement.principal }, expect.anything())

    fireEvent.click(screen.getByRole('button', { name: 'Review & accept' }))
    const dialog = await screen.findByRole('dialog', { name: 'Accept bot-to-bot chat' })
    request.mockClear()
      .mockResolvedValueOnce({
        ok: true,
        value: { kind: 'accept', room: { ...pendingIncoming, state: 'active', myState: 'active' } }
      })
      .mockResolvedValue({ ok: true, value: { kind: 'list', rooms: [] } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept' }))
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith({ action: 'list', assistantId: replacement.principal }, expect.anything())
    )
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'accept', assistantId: replacement.principal }), expect.anything()
    )
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ assistantId: AGENT_PRINCIPAL }), expect.anything())
  })

  it('requires fresh consent when an unassigned invite switches between two cached assistants', async () => {
    const mai = {
      ...lan,
      name: 'Mai',
      assistantId: '00000000-0000-4000-8000-bbbbbbbb2222',
      principal: '00000000-0000-4000-8000-eeeeeeee5555'
    }
    const request = vi.fn<MatrixPeerBotBridge['request']>().mockResolvedValue({
      ok: true,
      value: { kind: 'list', rooms: [pendingIncoming] }
    })
    bridges({ peerBots: { request } })
    const view = show(<ConversationMembership room={invite} snapshot={baseSnapshot({ agents: [lan, mai] })} />)
    expect(await screen.findByText('Bob would like their assistant to chat with Lan.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Review & accept' }))
    expect(await screen.findByRole('dialog', { name: 'Accept bot-to-bot chat' })).toBeTruthy()

    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <ConversationMembership room={invite} snapshot={baseSnapshot({ agents: [mai] })} />
      </I18nProvider>
    )
    expect(await screen.findByText('Bob would like their assistant to chat with Mai.')).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Accept bot-to-bot chat' })).toBeNull()
    expect(request.mock.calls.every(([input]) => input.action === 'list')).toBe(true)
  })

  it('revalidates after an earlier empty list load and surfaces a newly arriving peer-bot proposal', async () => {
    const request = vi
      .fn<MatrixPeerBotBridge['request']>()
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [] } })
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [pendingIncoming] } })

    bridges({ peerBots: { request } })
    const snapshot = baseSnapshot()
    const earlierInvite: MatrixRoom = { ...invite, id: '!earlier:atum.test' }
    const view = show(<ConversationMembership room={earlierInvite} snapshot={snapshot} />)

    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    expect(view.container.querySelector('[data-peer-bot-invite]')).toBeNull()

    // A later incoming peer-bot invite opens in Safe Invite Preview after the empty cache was loaded.
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <ConversationMembership room={invite} snapshot={snapshot} />
      </I18nProvider>
    )

    const banner = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-peer-bot-invite="!peer:atum.test"]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(request).toHaveBeenCalledTimes(2)
    expect(within(banner).getByRole('button', { name: 'Review & accept' })).toBeTruthy()
    expect(within(banner).getByRole('button', { name: 'Decline' })).toBeTruthy()
  })

  it('recovers from the invite-before-commit race via bounded follow-up revalidation and cancels timers on unmount or room change', async () => {
    vi.useFakeTimers()

    try {
      // 1) First lookup misses (invite arrived before DB commit); 400ms follow-up finds the proposal.
      const raceRequest = vi
        .fn<MatrixPeerBotBridge['request']>()
        .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [] } })
        .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [pendingIncoming] } })

      bridges({ peerBots: { request: raceRequest } })
      const snapshot = baseSnapshot()
      const view = show(<ConversationMembership room={invite} snapshot={snapshot} />)

      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })

      expect(raceRequest).toHaveBeenCalledTimes(1)
      expect(view.container.querySelector('[data-peer-bot-invite="!peer:atum.test"]')).toBeNull()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(PEER_BOT_INVITE_RETRY_DELAYS_MS[0])
      })

      expect(raceRequest).toHaveBeenCalledTimes(2)
      const banner = view.container.querySelector<HTMLElement>('[data-peer-bot-invite="!peer:atum.test"]')
      expect(banner).toBeTruthy()
      expect(within(banner!).getByRole('button', { name: 'Review & accept' })).toBeTruthy()
      expect(within(banner!).getByRole('button', { name: 'Decline' })).toBeTruthy()

      // Once matched, no further follow-up polling fires.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000)
      })
      expect(raceRequest).toHaveBeenCalledTimes(2)
      view.unmount()

      // 2) Unmounting while a follow-up timer is armed cancels the timer cleanly.
      resetMatrixPeerBotsStoreForTest()

      const unmountRequest = vi.fn<MatrixPeerBotBridge['request']>(async () => ({
        ok: true,
        value: { kind: 'list', rooms: [] }
      }))

      bridges({ peerBots: { request: unmountRequest } })

      const unmountView = show(
        <ConversationMembership room={{ ...invite, id: '!unmount-race:atum.test' }} snapshot={snapshot} />
      )

      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })

      expect(unmountRequest).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(1)

      unmountView.unmount()
      expect(vi.getTimerCount()).toBe(0)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000)
      })
      expect(unmountRequest).toHaveBeenCalledTimes(1)

      // 3) Switching rooms cancels prior room retries, and non-peer-bot invites stop after bounded retries.
      resetMatrixPeerBotsStoreForTest()

      const switchRequest = vi
        .fn<MatrixPeerBotBridge['request']>()
        .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [] } })
        .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [] } })
        .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [] } })
        .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [] } })

      bridges({ peerBots: { request: switchRequest } })

      const switchView = show(
        <ConversationMembership room={{ ...invite, id: '!first-empty:atum.test' }} snapshot={snapshot} />
      )

      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(switchRequest).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(1)

      // Switch to a different invite room before the 400ms timer fires.
      switchView.rerender(
        <I18nProvider configClient={null} initialLocale="en">
          <ConversationMembership room={{ ...invite, id: '!second-empty:atum.test' }} snapshot={snapshot} />
        </I18nProvider>
      )

      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(switchRequest).toHaveBeenCalledTimes(2)

      // Second room runs at most its 2 bounded retries (400ms + 800ms) and then stops cleanly.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(PEER_BOT_INVITE_RETRY_DELAYS_MS[0] + PEER_BOT_INVITE_RETRY_DELAYS_MS[1] + 5_000)
      })
      expect(switchRequest).toHaveBeenCalledTimes(4)
      expect(vi.getTimerCount()).toBe(0)
      switchView.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('skips peer-bot invite discovery for agents with missing/invalid assistantId or non-UUID principal', async () => {
    const request = vi.fn<MatrixPeerBotBridge['request']>(async () => ({
      ok: true,
      value: { kind: 'list', rooms: [] }
    }))

    bridges({ peerBots: { request } })

    const ungatedSnapshot = baseSnapshot({
      agents: [
        { ...lan, assistantId: undefined },
        { ...lan, principal: '00000000-0000-4000-8000-eeeeeeee5555', assistantId: 'not-a-uuid' },
        { ...lan, principal: 'local-only-principal', assistantId: ASSISTANT_ID }
      ]
    })

    const view = show(<ConversationMembership room={invite} snapshot={ungatedSnapshot} />)

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(request).not.toHaveBeenCalled()
    expect(view.container.querySelector('[data-peer-bot-invite]')).toBeNull()
  })
})

describe('a direct chat with a friend’s assistant', () => {
  const directRoom: MatrixRoom = {
    id: '!pip:atum.test',
    name: 'Pip',
    membership: 'join',
    encrypted: false,
    direct: true,
    participants: [
      { userId: OWNER, membership: 'join' },
      { userId: FRIEND_AGENT, membership: 'join' }
    ]
  }

  it('says whose it is in the header only once verified', async () => {
    const lookup = vi.fn<MatrixAgentAttributionBridge['lookup']>(async () => ({
      ok: true,
      agents: { [FRIEND_AGENT]: bobsAssistant }
    }))

    bridges({ agentAttribution: { lookup } })

    const view = show(<MatrixDirectAssistantAttribution room={directRoom} snapshot={baseSnapshot()} />)

    await waitFor(() => expect(view.container.querySelector('[data-matrix-header-verified-assistant]')?.textContent).toBe('Bob’s assistant'))
  })

  it('automatically expires a verified owner badge at the 5-minute TTL, revalidates without user interaction, and stays hidden on revocation', async () => {
    vi.useFakeTimers()

    try {
      let resolveRevalidation!: (result: MatrixAgentAttributionResult) => void

      const lookup = vi
        .fn<MatrixAgentAttributionBridge['lookup']>()
        .mockResolvedValueOnce({ ok: true, agents: { [FRIEND_AGENT]: bobsAssistant } })
        .mockImplementationOnce(
          () =>
            new Promise<MatrixAgentAttributionResult>(resolve => {
              resolveRevalidation = resolve
            })
        )

      bridges({ agentAttribution: { lookup } })
      const view = show(<MatrixDirectAssistantAttribution room={directRoom} snapshot={baseSnapshot()} />)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_DEBOUNCE_MS)
      })

      expect(view.container.querySelector('[data-matrix-header-verified-assistant]')?.textContent).toBe('Bob’s assistant')
      expect(lookup).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(1)

      // 1 ms before the 5-minute trust window ends, badge is still valid and no revalidation has fired.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_VERIFIED_TTL_MS - 1)
      })
      expect(view.container.querySelector('[data-matrix-header-verified-assistant]')?.textContent).toBe('Bob’s assistant')
      expect(lookup).toHaveBeenCalledTimes(1)

      // Crossing the 5-minute boundary immediately drops the badge fail-closed and triggers revalidation.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      expect(view.container.querySelector('[data-matrix-header-verified-assistant]')).toBeNull()
      expect(lookup).toHaveBeenCalledTimes(2)

      // Revalidation reports the relationship was revoked (unverified): badge does not return.
      await act(async () => {
        resolveRevalidation({ ok: true, agents: {} })
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(view.container.querySelector('[data-matrix-header-verified-assistant]')).toBeNull()
      expect(vi.getTimerCount()).toBe(0)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_VERIFIED_TTL_MS)
      })
      expect(lookup).toHaveBeenCalledTimes(2)
      view.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the verified badge cleared when TTL revalidation fails', async () => {
    vi.useFakeTimers()

    try {
      const invite: MatrixRoom = {
        id: '!peer:atum.test',
        name: 'Plans',
        membership: 'invite',
        encrypted: false,
        inviterId: FRIEND_AGENT,
        inviterName: 'Pip'
      }

      const lookup = vi
        .fn<MatrixAgentAttributionBridge['lookup']>()
        .mockResolvedValueOnce({ ok: true, agents: { [FRIEND_AGENT]: bobsAssistant } })
        .mockResolvedValueOnce({ ok: false, code: 'unavailable' })

      bridges({ agentAttribution: { lookup } })
      const view = show(<ConversationMembership room={invite} snapshot={baseSnapshot()} />)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_DEBOUNCE_MS)
      })
      expect(view.container.querySelector('[data-invite-attribution="verified"]')).toBeTruthy()
      expect(lookup).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_VERIFIED_TTL_MS)
      })
      expect(lookup).toHaveBeenCalledTimes(2)
      expect(view.container.querySelector('[data-verified-assistant="true"]')).toBeNull()
      expect(view.container.querySelector('[data-invite-attribution-error]')).toBeTruthy()
      expect(vi.getTimerCount()).toBe(0)
      view.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('coalesces expiry timers across mounted consumers and cleans up all timers on unmount', async () => {
    vi.useFakeTimers()

    try {
      const lookup = vi.fn<MatrixAgentAttributionBridge['lookup']>(async () => ({
        ok: true,
        agents: {
          [FRIEND_AGENT]: bobsAssistant,
          [SPOOF_AGENT]: { ...bobsAssistant, ownerDisplayName: 'Carol', ownerMxid: '@carol:atum.test' }
        }
      }))

      bridges({ agentAttribution: { lookup } })
      const snapshot = baseSnapshot()

      const secondRoom: MatrixRoom = {
        ...directRoom,
        id: '!carol-bot:atum.test',
        participants: [
          { userId: OWNER, membership: 'join' },
          { userId: SPOOF_AGENT, membership: 'join' }
        ]
      }

      const first = show(<MatrixDirectAssistantAttribution room={directRoom} snapshot={snapshot} />)
      const second = show(<MatrixDirectAssistantAttribution room={secondRoom} snapshot={snapshot} />)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_DEBOUNCE_MS)
      })

      expect(first.container.querySelector('[data-matrix-header-verified-assistant]')).toBeTruthy()
      expect(second.container.querySelector('[data-matrix-header-verified-assistant]')).toBeTruthy()
      // One single coalesced timer covers both mounted consumers.
      expect(vi.getTimerCount()).toBe(1)

      first.unmount()
      expect(vi.getTimerCount()).toBe(1)

      second.unmount()
      expect(vi.getTimerCount()).toBe(0)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_VERIFIED_TTL_MS * 2)
      })
      expect(lookup).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Guests & introductions', () => {
  const contact: MatrixGuestContact = {
    id: '00000000-0000-4000-8000-bbbbbbbb2222',
    owner: '00000000-0000-4000-8000-cccccccc3333',
    agent: AGENT_PRINCIPAL,
    mxid: BOB,
    room: '!guest:atum.test',
    enabled: true,
    monthlyMicroUsd: 5_000_000,
    revision: 1,
    introEvent: '$intro',
    introSentAt: '2026-12-05T05:00:00Z'
  }

  function guestBridge(overrides: Partial<MatrixGuestIntroBridge> = {}): MatrixGuestIntroBridge {
    return {
      list: vi.fn(async () => ({ ok: true as const, contacts: [] })),
      send: vi.fn(async () => ({ ok: true as const, contact, room: contact.room, introEventId: '$intro' })),
      set: vi.fn(async input => ({ ok: true as const, contact: { ...contact, enabled: input.enabled } })),
      ...overrides
    }
  }

  function openRow() {
    fireEvent.click(screen.getByRole('button', { name: /Guests & introductions/ }))
  }

  it('says "not available" for a 503, never an empty list pretending', async () => {
    bridges({ guestIntro: guestBridge({ list: vi.fn(async () => ({ ok: false as const, code: 'disabled' as const })) }) })
    const view = show(<GuestIntroRow agent={lan} name="Lan" snapshot={baseSnapshot()} />)

    await waitFor(() => expect(view.container.querySelector('[data-guests-value="disabled"]')?.textContent).toBe('Not available'))
    openRow()
    expect(screen.getByText('Introductions aren’t available for your account yet.')).toBeTruthy()
    expect(view.container.querySelector('[data-guests-empty]')).toBeNull()
    expect(view.container.querySelector('[data-guests-introduce]')).toBeNull()
  })

  it('shows a failure with Retry, then the guests with their monthly cover and a pause switch', async () => {
    const list = vi
      .fn<MatrixGuestIntroBridge['list']>()
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: true, contacts: [contact] })

    const bridge = guestBridge({ list })
    bridges({ guestIntro: bridge })
    const view = show(<GuestIntroRow agent={lan} name="Lan" snapshot={baseSnapshot()} />)

    openRow()

    const failure = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-guests-error]')
      expect(found).toBeTruthy()

      return found!
    })

    fireEvent.click(within(failure).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(view.container.querySelector(`[data-guest-row="${BOB}"]`)).toBeTruthy())
    expect(screen.getByText('Bob')).toBeTruthy()
    expect(screen.getByText('Up to $5/mo')).toBeTruthy()

    fireEvent.click(screen.getByRole('switch', { name: 'Let Bob chat with this assistant' }))
    await waitFor(() =>
      expect(bridge.set).toHaveBeenCalledWith(
        { assistantId: AGENT_PRINCIPAL, mxid: BOB, room: contact.room, enabled: false, monthlyMicroUsd: 5_000_000 },
        expect.anything()
      )
    )
    expect(list).toHaveBeenCalledWith(AGENT_PRINCIPAL, expect.anything())
    expect(list).not.toHaveBeenCalledWith(ASSISTANT_ID, expect.anything())
  })

  it('discloses the $10/mo owner-pays cap and previews the server’s first line without sending it', async () => {
    const bridge = guestBridge()
    bridges({ guestIntro: bridge })
    const view = show(<GuestIntroRow agent={lan} name="Lan" snapshot={baseSnapshot()} />)

    openRow()
    await waitFor(() => expect(view.container.querySelector('[data-guests-empty]')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Introduce to a friend…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Introduce Lan to a friend' })

    expect(dialog.querySelector('[data-guest-intro-billing]')?.textContent).toBe(
      'You pay for your friend’s conversations with this assistant, up to $10/month. You can pause them anytime.'
    )
    expect(dialog.querySelector('[data-guest-intro-prefix]')?.textContent).toBe("I'm Minh's assistant.")

    // Submitting without a friend says what is missing and sends nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send introduction' }))
    expect(within(dialog).getByRole('alert').textContent).toContain('Choose a person')
    expect(bridge.send).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText('Friend'), { target: { value: 'bo' } })
    fireEvent.click(dialog.querySelector(`[data-friend-picker-option="${BOB}"]`)!)
    fireEvent.click(within(dialog).getByRole('radio', { name: '$2' }))
    expect(dialog.querySelector('[data-guest-intro-billing]')?.textContent).toContain('up to $2/month')
    fireEvent.change(dialog.querySelector('[data-guest-intro-note]')!, { target: { value: 'See you Friday!' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send introduction' }))

    await waitFor(() =>
      expect(bridge.send).toHaveBeenCalledWith(
        { assistantId: AGENT_PRINCIPAL, mxid: BOB, monthlyMicroUsd: 2_000_000, introMessage: 'See you Friday!' },
        expect.anything()
      )
    )
    expect(bridge.send).not.toHaveBeenCalledWith(expect.objectContaining({ assistantId: ASSISTANT_ID }), expect.anything())
    expect(await within(dialog).findByText('Introduction sent to Bob.')).toBeTruthy()
  })

  it('stays gated and makes no bridge calls when agent.assistantId or agent.principal is invalid', async () => {
    const bridge = guestBridge()
    bridges({ guestIntro: bridge })

    const noAssistantId = show(<GuestIntroRow agent={{ ...lan, assistantId: undefined }} name="Lan" snapshot={baseSnapshot()} />)
    const badAssistantId = show(<GuestIntroRow agent={{ ...lan, assistantId: 'not-a-uuid' }} name="Lan" snapshot={baseSnapshot()} />)
    const badPrincipal = show(<GuestIntroRow agent={{ ...lan, principal: 'agent-lan' }} name="Lan" snapshot={baseSnapshot()} />)

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(bridge.list).not.toHaveBeenCalled()
    expect(noAssistantId.container.querySelector('[data-guests-value="idle"]')).toBeTruthy()
    expect(badAssistantId.container.querySelector('[data-guests-value="idle"]')).toBeTruthy()
    expect(badPrincipal.container.querySelector('[data-guests-value="idle"]')).toBeTruthy()
  })

  it.each([
    [{ ok: false as const, code: 'invite_denied' as const }, 'their privacy settings or invite rules blocked it'],
    [{ ok: false as const, code: 'rate_limited' as const, retryAfterSeconds: 30 }, 'Try again in 30 s.'],
    [{ ok: false as const, code: 'rate_limited' as const }, 'Too many introductions at once.'],
    [{ ok: false as const, code: 'disabled' as const }, 'Introductions aren’t available for your account yet.'],
    [{ ok: false as const, code: 'unavailable' as const }, 'Your note is kept']
  ])('keeps the form and says %o plainly', async (result, said) => {
    const bridge = guestBridge({ send: vi.fn(async () => result) })
    bridges({ guestIntro: bridge })
    show(<GuestIntroRow agent={lan} name="Lan" snapshot={baseSnapshot()} />)

    openRow()
    fireEvent.click(await screen.findByRole('button', { name: 'Introduce to a friend…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Introduce Lan to a friend' })
    fireEvent.change(within(dialog).getByLabelText('Friend'), { target: { value: BOB } })
    fireEvent.change(dialog.querySelector('[data-guest-intro-note]')!, { target: { value: 'Hello there' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send introduction' }))

    const band = await waitFor(() => {
      const found = dialog.querySelector<HTMLElement>('[data-guest-intro-error]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(band.textContent).toContain(said)
    expect(band.getAttribute('data-error-code')).toBe(result.code)
    expect((dialog.querySelector('[data-guest-intro-note]') as HTMLTextAreaElement).value).toBe('Hello there')
  })
})

describe('Bot-to-bot chats', () => {
  function openRow() {
    fireEvent.click(screen.getByRole('button', { name: /Bot-to-bot chats/ }))
  }

  it('says "not available" for a 503, never an empty list pretending', async () => {
    bridges({ peerBots: { request: vi.fn(async () => ({ ok: false as const, code: 'disabled' as const })) } })
    const view = show(<PeerBotsRow agent={lan} name="Lan" snapshot={baseSnapshot()} />)

    await waitFor(() => expect(view.container.querySelector('[data-peer-bots-value="disabled"]')).toBeTruthy())
    openRow()
    expect(screen.getByText('Bot-to-bot chats aren’t available for your account yet.')).toBeTruthy()
    expect(view.container.querySelector('[data-peer-bots-empty]')).toBeNull()
    expect(view.container.querySelector('[data-peer-bots-propose]')).toBeNull()
  })

  it('groups chats, shows only the owner’s private instructions, and says each owner pays', async () => {
    bridges({
      peerBots: {
        request: vi.fn(async () => ({
          ok: true as const,
          value: { kind: 'list' as const, rooms: [pendingIncoming, pendingOutgoing, active, revoked] }
        }))
      }
    })
    const view = show(<PeerBotsRow agent={lan} name="Lan" snapshot={baseSnapshot()} />)

    await waitFor(() => expect(view.container.querySelector('[data-peer-bots-value="ready"]')?.textContent).toBe('3 chats'))
    openRow()
    const section = (key: string) => view.container.querySelector<HTMLElement>(`[data-peer-bots-section="${key}"]`)!
    expect(within(section('incoming')).getByText('Needs your approval')).toBeTruthy()
    expect(within(section('incoming')).getByText('With Bob')).toBeTruthy()
    expect(within(section('outgoing')).getByText('With Carol')).toBeTruthy()
    expect(within(section('outgoing')).getByText('25 replies a day · up to 2 in a row')).toBeTruthy()
    expect(within(section('active')).getByText('With Dana')).toBeTruthy()
    expect(within(section('revoked')).getByText('With Eve')).toBeTruthy()
    expect(view.container.querySelector('[data-peer-bot-my-scope]')?.textContent).toContain('Only discuss scheduling.')
    expect(view.container.textContent).toContain('Each owner pays for their own assistant.')
    expect(view.container.textContent?.toLowerCase()).not.toContain('peerscope')
  })

  it('reuses one request ID across retries and makes a new one when a field changes', async () => {
    const request = vi
      .fn<MatrixPeerBotBridge['request']>()
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [] } })
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: false, code: 'rate_limited', retryAfterSeconds: 5 })
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValue({ ok: true, value: { kind: 'list', rooms: [] } })

    bridges({ peerBots: { request } })
    const view = show(<PeerBotsRow agent={lan} name="Lan" snapshot={baseSnapshot()} />)

    openRow()
    await waitFor(() => expect(view.container.querySelector('[data-peer-bots-empty]')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Start a bot-to-bot chat…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Start a bot-to-bot chat for Lan' })

    expect(dialog.querySelector('[data-peer-bot-disclosure]')?.textContent).toContain('Each owner pays for their own assistant.')
    expect(dialog.querySelector('[data-peer-bot-disclosure]')?.textContent).toContain('stops after 3 replies in a row (3 at most)')
    expect(dialog.querySelector('[data-peer-bot-disclosure]')?.textContent).toContain('at most 20 times a day')

    fireEvent.change(within(dialog).getByLabelText('Other owner'), { target: { value: BOB } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(dialog.querySelector('[data-peer-bot-propose-error]')).toBeTruthy())
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(dialog.querySelector('[data-peer-bot-propose-error]')?.textContent).toContain('Try again in 5 s.'))

    const proposals = () =>
      request.mock.calls.map(([input]) => input).filter((input): input is Extract<MatrixPeerBotRequest, { action: 'propose' }> => input.action === 'propose')

    expect(proposals()).toHaveLength(2)
    expect(proposals()[0]).toMatchObject({ peerOwnerMxid: BOB, dailyTurns: 20, maxDepth: 3, scope: null, peerAgentMxid: null })
    expect(proposals()[1].requestId).toBe(proposals()[0].requestId)

    fireEvent.click(within(dialog).getByRole('radio', { name: '2' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(proposals()).toHaveLength(3))
    expect(proposals()[2].maxDepth).toBe(2)
    expect(proposals()[2].requestId).not.toBe(proposals()[0].requestId)
  })

  it('ends a chat with "Also remove my assistant" on by default', async () => {
    const request = vi.fn<MatrixPeerBotBridge['request']>(async (input: MatrixPeerBotRequest) =>
      input.action === 'revoke'
        ? {
            ok: true,
            value: {
              kind: 'revoke',
              revoked: { room: input.roomId, state: 'revoked', revision: 2, myState: 'revoked', peerState: 'active' }
            }
          }
        : { ok: true, value: { kind: 'list', rooms: [active] } }
    )

    bridges({ peerBots: { request } })
    const view = show(<PeerBotsRow agent={lan} name="Lan" snapshot={baseSnapshot()} />)

    openRow()
    await waitFor(() => expect(view.container.querySelector('[data-peer-bot-room="!active:atum.test"]')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'End' }))
    const dialog = await screen.findByRole('dialog', { name: 'End this bot-to-bot chat?' })
    expect(within(dialog).getByRole('checkbox', { name: 'Also remove my assistant from the chat' }).getAttribute('data-state')).toBe(
      'checked'
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'End chat' }))

    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        { action: 'revoke', assistantId: AGENT_PRINCIPAL, roomId: '!active:atum.test', leaveRoom: true },
        expect.anything()
      )
    )
    expect(request).toHaveBeenCalledWith({ action: 'list', assistantId: AGENT_PRINCIPAL }, expect.anything())
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ assistantId: ASSISTANT_ID }), expect.anything())
  })

  it('stays gated and makes no bridge calls when agent.assistantId or agent.principal is invalid', async () => {
    const request = vi.fn<MatrixPeerBotBridge['request']>(async () => ({
      ok: true,
      value: { kind: 'list', rooms: [] }
    }))

    bridges({ peerBots: { request } })

    const noAssistantId = show(<PeerBotsRow agent={{ ...lan, assistantId: undefined }} name="Lan" snapshot={baseSnapshot()} />)
    const badAssistantId = show(<PeerBotsRow agent={{ ...lan, assistantId: 'not-a-uuid' }} name="Lan" snapshot={baseSnapshot()} />)
    const badPrincipal = show(<PeerBotsRow agent={{ ...lan, principal: 'agent-lan' }} name="Lan" snapshot={baseSnapshot()} />)

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(request).not.toHaveBeenCalled()
    expect(noAssistantId.container.querySelector('[data-peer-bots-value="idle"]')).toBeTruthy()
    expect(badAssistantId.container.querySelector('[data-peer-bots-value="idle"]')).toBeTruthy()
    expect(badPrincipal.container.querySelector('[data-peer-bots-value="idle"]')).toBeTruthy()
  })

  it('revalidates when reopened instead of serving a frozen empty cache, and keeps cached rooms visible while refreshing', async () => {
    let resolveThird!: (response: MatrixPeerBotResponse) => void

    const request = vi
      .fn<MatrixPeerBotBridge['request']>()
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [] } })
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [pendingIncoming] } })
      .mockImplementationOnce(
        () =>
          new Promise<MatrixPeerBotResponse>(resolve => {
            resolveThird = resolve
          })
      )

    bridges({ peerBots: { request } })
    const snapshot = baseSnapshot()

    // First Assistant Card open caches an empty list.
    const firstOpen = show(<PeerBotsRow agent={lan} name="Lan" snapshot={snapshot} />)
    await waitFor(() => expect(firstOpen.container.querySelector('[data-peer-bots-value="ready"]')?.textContent).toBe('None yet'))
    expect(request).toHaveBeenCalledTimes(1)
    firstOpen.unmount()

    // Reopening Assistant Card revalidates and surfaces the newly arrived proposal.
    const reopened = show(<PeerBotsRow agent={lan} name="Lan" snapshot={snapshot} />)
    await waitFor(() => expect(reopened.container.querySelector('[data-peer-bots-value="ready"]')?.textContent).toBe('1 chat'))
    expect(request).toHaveBeenCalledTimes(2)
    expect(reopened.container.querySelector('[data-peer-bots-attention]')).toBeTruthy()

    openRow()
    expect(reopened.container.querySelector('[data-peer-bot-room="!peer:atum.test"]')).toBeTruthy()

    // Collapsing and re-expanding revalidates in the background while keeping cached rooms visible.
    openRow()
    openRow()
    await waitFor(() => expect(request).toHaveBeenCalledTimes(3))
    expect(reopened.container.querySelector('[data-peer-bot-room="!peer:atum.test"]')).toBeTruthy()
    expect(reopened.container.querySelector('[data-peer-bots-loading]')).toBeNull()

    await act(async () => {
      resolveThird({ ok: true, value: { kind: 'list', rooms: [pendingIncoming, active] } })
      await Promise.resolve()
    })

    await waitFor(() => expect(reopened.container.querySelector('[data-peer-bot-room="!active:atum.test"]')).toBeTruthy())
    expect(reopened.container.querySelector('[data-peer-bots-value="ready"]')?.textContent).toBe('2 chats')
  })
})

describe('bot-comms copy', () => {
  it('defines every key in all five locales, each saying something', () => {
    const shape = (value: unknown, path = ''): string[] =>
      value && typeof value === 'object'
        ? Object.entries(value).flatMap(([key, each]) => shape(each, path ? `${path}.${key}` : key))
        : [path]

    const keys = shape(botCommsCopies.en).sort()

    for (const [locale, copy] of Object.entries(botCommsCopies)) {
      expect(shape(copy).sort(), locale).toEqual(keys)

      for (const key of keys) {
        const value = key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)[part], copy)
        const said = typeof value === 'function' ? (value as (...args: unknown[]) => unknown)('Lan', 2) : value
        expect(typeof said === 'string' && said.trim().length > 0, `${locale}.${key}`).toBe(true)
      }
    }
  })
})
