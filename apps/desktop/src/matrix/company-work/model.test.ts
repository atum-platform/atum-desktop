import { describe, expect, it } from 'vitest'

import { companyWorkCopy } from '../company-work-copy'

import {
  actorName,
  companyWorkTabVisible,
  entryStateForError,
  entryStateText,
  formatElapsed,
  hostCardText,
  hostModeText,
  replyErrorText,
  requestPresentation,
  threadListErrorText
} from './model'
import type { CompanyWorkHostCardState, CompanyWorkRequestItem } from './teammate'
import { ALICE, BOB, COMPANY, custody, flagOffSnapshot, hostSnapshot, OTHER_COMPANY } from './test-support'

const en = companyWorkCopy('en')
const roster = { names: new Map([[BOB, 'Bình']]) }

function pending(patch: Partial<CompanyWorkRequestItem> = {}): CompanyWorkRequestItem {
  return {
    id: 'req',
    at: '2026-12-14T00:59:55Z',
    type: 'request',
    kind: 'approval',
    status: 'pending',
    decision: null,
    resolver: null,
    delivery: null,
    remote: { allow: false, deny: true, answer: false, reason: 'review_on_host' },
    ...patch
  }
}

describe('Work tab visibility (default OFF)', () => {
  const base = { companyId: COMPANY, manages: true, teammateAvailable: true, designationAvailable: true }

  it('is hidden without a host bridge answer and with the desktop flag off', () => {
    expect(companyWorkTabVisible({ ...base, snapshot: undefined })).toBe(false)
    expect(companyWorkTabVisible({ ...base, snapshot: flagOffSnapshot() })).toBe(false)
  })

  it('is hidden for an entitled company until something on the page works', () => {
    const entitled = hostSnapshot()
    expect(companyWorkTabVisible({ ...base, snapshot: entitled, teammateAvailable: false, designationAvailable: false })).toBe(false)
    expect(companyWorkTabVisible({ ...base, snapshot: entitled, manages: false, teammateAvailable: false })).toBe(false)
    expect(companyWorkTabVisible({ ...base, snapshot: entitled, teammateAvailable: false })).toBe(true)
    expect(companyWorkTabVisible({ ...base, snapshot: entitled, manages: false, designationAvailable: false })).toBe(true)
  })

  it('keeps the Personal floor recovery reachable right after an erase, and only then with rollout off', () => {
    const floor = { routeEpoch: 7, minimumAcceptanceEpoch: 8, acceptance: 'none' as const, cutoffPending: true, companyHost: false, drainRequired: true, freshAcceptanceRequired: true }
    const none = { companyId: COMPANY, manages: false, teammateAvailable: false, designationAvailable: false }
    expect(companyWorkTabVisible({ ...none, snapshot: { ...flagOffSnapshot(), hostMode: 'erased', personalFloor: floor } })).toBe(true)
    expect(companyWorkTabVisible({ ...none, snapshot: { ...flagOffSnapshot(), personalFloor: floor } })).toBe(false)
    expect(companyWorkTabVisible({ ...none, snapshot: { ...flagOffSnapshot(), hostMode: 'erased', personalFloor: { ...floor, drainRequired: false, freshAcceptanceRequired: false } } })).toBe(false)
  })

  it('shows custody recovery for this company even with rollout off, and never for another company', () => {
    const held = { ...flagOffSnapshot(), hostMode: 'cleanup_pending' as const, custody: custody('erasing') }
    const none = { companyId: COMPANY, manages: false, teammateAvailable: false, designationAvailable: false }
    expect(companyWorkTabVisible({ ...none, snapshot: held })).toBe(true)
    expect(companyWorkTabVisible({ ...none, companyId: OTHER_COMPANY, snapshot: held })).toBe(false)
    expect(companyWorkTabVisible({ ...none, snapshot: { ...held, custody: { present: true, corrupt: true } } })).toBe(false)
  })
})

describe('state words', () => {
  it('names all ten host modes on this Mac', () => {
    const modes = ['not_designated', 'designating', 'active', 'suspended', 'sealed', 'cleanup_pending', 'erased',
      'refused_custody_conflict', 'refused_policy_forbids_link', 'error'] as const
    const titles = modes.map(mode => hostModeText(en, mode).title)
    expect(new Set(titles).size).toBe(10)
    expect(hostModeText(en, 'cleanup_pending').title).toBe(en.hostModeCleanupPendingTitle)
  })

  it('names all nine host card states, offline with its last-seen time', () => {
    const states: CompanyWorkHostCardState[] = ['ready', 'suspended_work_off', 'suspended_needs_admin', 'released',
      'erase_authorized', 'lost', 'offline', 'needs_update', 'unavailable']
    expect(new Set(states.map(state => hostCardText(en, state, null).status)).size).toBe(9)
    expect(hostCardText(en, 'offline', '5 min ago').status).toBe('Offline · last seen 5 min ago')
    expect(hostCardText(en, 'erase_authorized', null).body).toBe(en.hostCardEraseAuthorizedBody)
  })

  it('keeps empty, not on this project, unavailable, offline and denied distinct', () => {
    const words = [
      en.threadListEmptyTitle,
      entryStateText(en, entryStateForError('no_project'), false).title,
      threadListErrorText(en, 'unavailable').title,
      threadListErrorText(en, 'offline').title,
      threadListErrorText(en, 'authority_denied').title
    ]
    expect(new Set(words).size).toBe(5)
    expect(entryStateText(en, 'not_member', true).note).toBe(en.projectNotMemberAdminNote)
    expect(entryStateText(en, 'not_member', false).note).toBeUndefined()
  })

  it('formats elapsed time compactly', () => {
    expect(formatElapsed(252_000)).toBe('4m 12s')
    expect(formatElapsed(9_000)).toBe('9s')
    expect(formatElapsed(3_900_000)).toBe('1h 5m')
  })
})

describe('actor names', () => {
  it('reads You, a name, Former member for an erased ref, Unknown member when the roster failed', () => {
    expect(actorName(en, { ref: ALICE }, roster, ALICE)).toBe('You')
    expect(actorName(en, { ref: BOB }, roster, ALICE)).toBe('Bình')
    expect(actorName(en, { ref: null }, roster, ALICE)).toBe('Former member')
    expect(actorName(en, { ref: BOB }, { names: null }, ALICE)).toBe('Unknown member')
    expect(actorName(en, { ref: null }, { names: null }, ALICE)).toBe('Former member')
  })
})

describe('request card (G-ACP HOLD)', () => {
  const context = { authority: 'reply' as const, roster, viewerRef: ALICE }

  it('offers Deny with Review on host for an entitled member, never Allow once', () => {
    const view = requestPresentation(en, pending(), context)
    expect(view).toMatchObject({ denyAvailable: true, badge: en.requestReviewOnHostBadge, note: en.requestReviewOnHostNote })
    expect(requestPresentation(en, pending(), { ...context, authority: 'approve' }).denyAvailable).toBe(true)
  })

  it('is read only for read authority or a not-granted request', () => {
    expect(requestPresentation(en, pending(), { ...context, authority: 'read' })).toMatchObject({ denyAvailable: false, badge: en.requestReadOnlyBadge })
    const notGranted = pending({ remote: { allow: false, deny: false, answer: false, reason: 'not_granted' } })
    expect(requestPresentation(en, notGranted, context)).toMatchObject({ denyAvailable: false, note: en.requestReadOnlyNote })
  })

  it('sends questions to the host and offers no answer', () => {
    const question = pending({ kind: 'question', remote: { allow: false, deny: false, answer: false, reason: 'review_on_host' } })
    expect(requestPresentation(en, question, context)).toMatchObject({
      title: en.requestQuestionCardTitle,
      note: en.requestQuestionHostOnlyNote,
      denyAvailable: false
    })
  })

  it('separates recorded, delivered, failed and unknown after this device denies', () => {
    expect(requestPresentation(en, pending(), { ...context, localDelivery: 'pending' }).status).toBe(en.requestStatusRecordedPending)
    expect(requestPresentation(en, pending(), { ...context, localDelivery: 'delivered' }).status).toBe(en.requestStatusDelivered)
    expect(requestPresentation(en, pending(), { ...context, localDelivery: 'failed' }).status).toBe(en.requestStatusDeliveryFailed)
    expect(requestPresentation(en, pending(), { ...context, localDelivery: 'unknown' }).status).toBe(en.requestOutcomeUnknownNotice)
  })

  it('attributes settled requests truthfully', () => {
    const settled = (patch: Partial<CompanyWorkRequestItem>) => requestPresentation(en, pending({ status: 'resolved', remote: null, ...patch }), context).status
    expect(settled({ decision: 'deny', resolver: { ref: ALICE, role: 'member' } })).toBe('Denied by you')
    expect(settled({ decision: 'deny', resolver: { ref: BOB, role: 'member' } })).toBe('Denied by Bình')
    expect(settled({ decision: 'deny', resolver: { ref: null, role: 'member' } })).toBe('Denied by Former member')
    expect(settled({ decision: 'other', resolver: { ref: BOB, role: 'admin' } })).toBe('Resolved by Bình')
    expect(settled({ decision: 'allow_once', resolver: { via: 'host_local' } })).toBe(en.requestStatusResolvedAtHost)
    expect(settled({ decision: 'other', resolver: 'unknown' })).toBe(en.requestStatusResolverUnknown)
    expect(requestPresentation(en, pending({ status: 'expired' }), context).status).toBe(en.requestStatusExpired)
    expect(requestPresentation(en, pending({ status: 'cancelled' }), context).status).toBe(en.requestStatusCancelled)
  })
})

describe('reply refusals', () => {
  it('maps every named refusal and keeps the text otherwise', () => {
    expect(replyErrorText(en, 'queue_full')).toBe(en.replyErrorQueueFull)
    expect(replyErrorText(en, 'funding_unavailable')).toBe(en.replyErrorFundingUnavailable)
    expect(replyErrorText(en, 'daily_limit')).toBe(en.replyErrorDailyLimit)
    expect(replyErrorText(en, 'payer_stopped')).toBe(en.replyErrorPayerStopped)
    expect(replyErrorText(en, 'authority_denied')).toBe(en.replyErrorAuthorityDenied)
    expect(replyErrorText(en, 'rate_limited')).toBe(en.errorRateLimited)
    expect(replyErrorText(en, null)).toBe(en.replyErrorFailedTextKept)
  })
})
