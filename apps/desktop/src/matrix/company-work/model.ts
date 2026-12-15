import type { CompanyWorkHostMode, CompanyWorkHostSnapshot } from '../../../shared/company-work/ipc'
import type { CompanyWorkAuthority } from '../../../shared/company-work/protocol'
import { type CompanyWorkCopy, companyWorkFormat } from '../company-work-copy'

import type {
  CompanyWorkActor,
  CompanyWorkHostCardState,
  CompanyWorkRequestItem,
  CompanyWorkRoster,
  CompanyWorkTeammateErrorCode,
  CompanyWorkTeammateSummary,
  CompanyWorkThreadState
} from './teammate'

/** The largest turn diff the pane draws (`<= 1 MiB`); anything larger points at the company Mac. */
export const COMPANY_WORK_DIFF_MAX_BYTES = 1024 * 1024

export interface CompanyWorkTabInput {
  snapshot: CompanyWorkHostSnapshot | undefined
  companyId: string
  /** Owner or admin of this company. */
  manages: boolean
  /** A teammate bridge is wired (Door reads and signed actions). */
  teammateAvailable: boolean
  /** A designation target (Work project and digests) is wired for this Mac. */
  designationAvailable: boolean
}

/** This Mac holds (or is erasing) the company workspace of exactly this company. */
export function companyWorkCustodyHere(snapshot: CompanyWorkHostSnapshot | undefined, companyId: string): boolean {
  return Boolean(
    snapshot &&
      ((snapshot.custody.present && !snapshot.custody.corrupt && snapshot.custody.company === companyId) ||
        snapshot.designation?.company === companyId)
  )
}

/** Personal Work on this Mac account still owes the drain or the fresh acceptance after an erase (§4.4, R4-2). */
export function personalFloorNeedsAcceptance(snapshot: CompanyWorkHostSnapshot | undefined): boolean {
  const floor = snapshot?.personalFloor

  return Boolean(floor && !floor.companyHost && (floor.drainRequired || floor.freshAcceptanceRequired))
}

/**
 * Whether the host panel (this Mac) has something that works: custody recovery for this company
 * (release, cleanup; rollout-exempt), the Personal floor recovery right after an erase or for an
 * entitled company, or, for an owner or admin of an entitled company, a wired designation target.
 */
export function companyWorkHostPanelVisible(input: Omit<CompanyWorkTabInput, 'teammateAvailable'>): boolean {
  const { snapshot } = input

  if (!snapshot) {
    return false
  }

  if (companyWorkCustodyHere(snapshot, input.companyId)) {
    return true
  }

  if (personalFloorNeedsAcceptance(snapshot) && (snapshot.capability.entitled || snapshot.hostMode === 'erased')) {
    return true
  }

  return snapshot.capability.entitled && input.manages && input.designationAvailable
}

/**
 * Whether Team Space shows a Work page for this company. Hidden unless something on it works: the
 * host panel above, or an entitled company with a wired teammate surface. With the desktop flag
 * off the host reports every capability false and no custody, so Team Space renders exactly as
 * Phase 1.
 */
export function companyWorkTabVisible(input: CompanyWorkTabInput): boolean {
  return companyWorkHostPanelVisible(input) || Boolean(input.snapshot?.capability.entitled && input.teammateAvailable)
}

export interface CompanyWorkStateText {
  title: string
  body: string
  /** A second, separate line (never joined into the body: locales punctuate sentences differently). */
  note?: string
}

/** Host mode on this Mac (§14 level 10), one title and body per state. */
export function hostModeText(copy: CompanyWorkCopy, mode: CompanyWorkHostMode): CompanyWorkStateText {
  switch (mode) {
    case 'not_designated':
      return { title: copy.hostModeNotDesignatedTitle, body: copy.hostModeNotDesignatedBody }
    case 'designating':
      return { title: copy.hostModeDesignatingTitle, body: copy.hostModeDesignatingBody }
    case 'active':
      return { title: copy.hostModeActiveTitle, body: '' }
    case 'suspended':
      return { title: copy.hostModeSuspendedTitle, body: copy.hostModeSuspendedBody }
    case 'sealed':
      return { title: copy.hostModeSealedTitle, body: copy.hostModeSealedBody }
    case 'cleanup_pending':
      return { title: copy.hostModeCleanupPendingTitle, body: copy.hostModeCleanupPendingBody }
    case 'erased':
      return { title: copy.hostModeErasedTitle, body: copy.hostModeErasedBody }
    case 'refused_custody_conflict':
      return { title: copy.hostModeRefusedOtherProjectTitle, body: copy.hostModeRefusedOtherProjectBody }
    case 'refused_policy_forbids_link':
      return { title: copy.hostModeRefusedPolicyLinkTitle, body: copy.hostModeRefusedPolicyLinkBody }
    case 'error':
      return { title: copy.hostModeErrorTitle, body: copy.hostModeErrorBody }
  }
}

/** The host card a teammate sees (§14 level 2): status line and body. */
export function hostCardText(
  copy: CompanyWorkCopy,
  state: CompanyWorkHostCardState,
  lastSeen: string | null
): { status: string; body: string } {
  switch (state) {
    case 'ready':
      return { status: copy.hostStatusReady, body: copy.hostCardReadyBody }
    case 'suspended_work_off':
      return { status: copy.hostStatusSuspendedWorkOff, body: copy.hostCardSuspendedWorkOffBody }
    case 'suspended_needs_admin':
      return { status: copy.hostStatusSuspendedNeedsAdmin, body: copy.hostCardSuspendedNeedsAdminBody }
    case 'released':
      return { status: copy.hostStatusReleased, body: copy.hostCardReleasedBody }
    case 'erase_authorized':
      return { status: copy.hostStatusEraseAuthorized, body: copy.hostCardEraseAuthorizedBody }
    case 'lost':
      return { status: copy.hostStatusLost, body: copy.hostCardLostBody }
    case 'offline':
      return {
        status: lastSeen ? companyWorkFormat.hostCardOfflineLastSeen(copy, lastSeen) : copy.hostStatusOffline,
        body: copy.hostCardOfflineBody
      }
    case 'needs_update':
      return { status: copy.hostStatusNeedsUpdate, body: copy.hostCardNeedsUpdateBody }
    case 'unavailable':
      return { status: copy.hostStatusUnavailable, body: copy.hostCardUnavailableBody }
  }
}

export function accessLabel(copy: CompanyWorkCopy, summary: Pick<CompanyWorkTeammateSummary, 'callerRole' | 'callerAuthority'>): string {
  if (summary.callerRole !== 'member') {
    return copy.hostCardAccessOwnerAdmin
  }

  return summary.callerAuthority === 'read' ? copy.hostCardAccessRead : copy.hostCardAccessReply
}

/** `approve` is stored but inert in v1 (G-ACP HOLD): it acts exactly as `reply`. */
export function canAct(authority: CompanyWorkAuthority | null | undefined): boolean {
  return authority === 'reply' || authority === 'approve'
}

/** Entry states a refused summary or list read lands on (§14 levels 1, 3 and 4). */
export type CompanyWorkEntryState =
  | 'work_off'
  | 'no_host'
  | 'denied'
  | 'not_member'
  | 'setup_mac'
  | 'update_required'
  | 'offline'
  | 'unavailable'
  | 'session_expired'
  | 'error'

export function entryStateForError(code: CompanyWorkTeammateErrorCode | null): CompanyWorkEntryState {
  switch (code) {
    case 'capability_off':
      return 'work_off'
    case 'host_unknown':
      return 'no_host'
    case 'not_member':
    case 'authority_denied':
      return 'denied'
    case 'no_project':
      return 'not_member'
    case 'device_not_registered':
      return 'setup_mac'
    case 'contract_unsupported':
      return 'update_required'
    case 'offline':
      return 'offline'
    case 'host_unavailable':
    case 'unavailable':
    case 'visibility_unavailable':
      return 'unavailable'
    case 'session_expired':
      return 'session_expired'
    default:
      return 'error'
  }
}

export function entryStateText(copy: CompanyWorkCopy, state: CompanyWorkEntryState, manages: boolean): CompanyWorkStateText {
  switch (state) {
    case 'work_off':
      return { title: copy.entryWorkOffTitle, body: manages ? copy.entryWorkOffAdminBody : copy.entryWorkOffBody }
    case 'no_host':
      return { title: copy.entryNoHostTitle, body: manages ? copy.entryNoHostAdminBody : copy.entryNoHostBody }
    case 'denied':
      return { title: copy.entryDeniedTitle, body: copy.entryDeniedBody }
    case 'not_member':
      return {
        title: copy.projectNotMemberTitle,
        body: copy.projectNotMemberBody,
        ...(manages ? { note: copy.projectNotMemberAdminNote } : {})
      }
    case 'setup_mac':
      return { title: copy.entrySetupMacTitle, body: copy.entrySetupMacBody }
    case 'update_required':
      return { title: copy.entryUpdateRequiredTitle, body: copy.entryUpdateRequiredBody }
    case 'offline':
      return { title: copy.threadListOfflineTitle, body: copy.threadListOfflineBody }
    case 'unavailable':
      return { title: copy.threadListUnavailableTitle, body: copy.threadListUnavailableBody }
    case 'session_expired':
      return { title: copy.errorSessionExpiredTitle, body: copy.errorSessionExpiredBody }
    case 'error':
      return { title: copy.entryErrorTitle, body: copy.entryErrorBody }
  }
}

/** The thread list's refused states (§14 level 4) are their own words, not the entry's. */
export function threadListErrorText(copy: CompanyWorkCopy, code: CompanyWorkTeammateErrorCode | null): CompanyWorkStateText {
  switch (code) {
    case 'offline':
      return { title: copy.threadListOfflineTitle, body: copy.threadListOfflineBody }
    case 'not_member':
    case 'no_project':
    case 'authority_denied':
    case 'authority_changed':
      return { title: copy.threadListDeniedTitle, body: copy.threadListDeniedBody }
    default:
      return { title: copy.threadListUnavailableTitle, body: copy.threadListUnavailableBody }
  }
}

/** Thread detail refusals (§14 level 5). */
export function threadDetailErrorText(copy: CompanyWorkCopy, code: CompanyWorkTeammateErrorCode | null): CompanyWorkStateText {
  switch (code) {
    case 'offline':
      return { title: copy.threadDetailOfflineTitle, body: copy.threadDetailOfflineBody }
    case 'not_available':
    case 'not_member':
    case 'no_project':
    case 'authority_denied':
    case 'authority_changed':
      return { title: copy.threadDetailWithdrawnTitle, body: copy.threadDetailWithdrawnBody }
    default:
      return { title: copy.threadDetailUnavailableTitle, body: copy.threadDetailUnavailableBody }
  }
}

export function threadStatusLabel(copy: CompanyWorkCopy, state: CompanyWorkThreadState): string {
  switch (state) {
    case 'running':
      return copy.threadStatusRunning
    case 'needs_you':
    case 'idle':
      return copy.threadStatusWaiting
    case 'completed':
      return copy.threadStatusCompleted
    case 'stopped':
      return copy.threadStatusStopped
    case 'failed':
      return copy.threadStatusFailed
  }
}

/** `4m 12s` style elapsed time; digits and unit letters are locale-neutral in every Atum locale. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60

  if (hours) {
    return `${hours}h ${minutes}m`
  }

  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`
}

/**
 * The three actor name states (§14 level 8): resolved (You or a name), Former member (erased or
 * removed), Unknown member (the roster could not be read; never conflated with departure).
 */
export function actorName(
  copy: CompanyWorkCopy,
  actor: Pick<CompanyWorkActor, 'ref'>,
  roster: CompanyWorkRoster,
  viewerRef: string | null
): string {
  if (actor.ref === null) {
    return copy.actorFormerMember
  }

  if (viewerRef && actor.ref === viewerRef) {
    return copy.actorYou
  }

  if (!roster.names) {
    return copy.actorUnknownMember
  }

  return roster.names.get(actor.ref) ?? copy.actorFormerMember
}

export interface RequestPresentation {
  title: string
  /** Badge next to the title: Review on host, Read only, or nothing once settled. */
  badge: string | null
  /** The plain-language host-only disclosure, when the request is still open. */
  note: string | null
  /** Deny is offered: pending, the wire says remote deny is allowed, and this person may act. */
  denyAvailable: boolean
  /** One settled status line (§14 level 6), when there is one. */
  status: string | null
}

/**
 * The request card (§14 level 6, G-ACP HOLD): Deny when entitled, Review on host always, never a
 * remote Allow once or Answer. `localDelivery` is what this device saw after its own Deny.
 */
export function requestPresentation(
  copy: CompanyWorkCopy,
  request: CompanyWorkRequestItem,
  context: {
    authority: CompanyWorkAuthority | null
    roster: CompanyWorkRoster
    viewerRef: string | null
    localDelivery?: 'pending' | 'delivered' | 'failed' | 'unknown' | null
  }
): RequestPresentation {
  const title = request.kind === 'question' ? copy.requestQuestionCardTitle : copy.requestCardTitle

  if (request.status === 'pending') {
    if (context.localDelivery) {
      return { title, badge: null, note: null, denyAvailable: false, status: deliveryText(copy, context.localDelivery) }
    }

    const entitled = canAct(context.authority)
    const denyAvailable = entitled && request.remote?.deny === true

    if (!entitled || request.remote?.reason === 'not_granted') {
      return { title, badge: copy.requestReadOnlyBadge, note: copy.requestReadOnlyNote, denyAvailable: false, status: null }
    }

    return {
      title,
      badge: copy.requestReviewOnHostBadge,
      note: request.kind === 'question' ? copy.requestQuestionHostOnlyNote : copy.requestReviewOnHostNote,
      denyAvailable,
      status: null
    }
  }

  if (request.status === 'expired') {
    return { title, badge: null, note: null, denyAvailable: false, status: copy.requestStatusExpired }
  }

  if (request.status === 'cancelled') {
    return { title, badge: null, note: null, denyAvailable: false, status: copy.requestStatusCancelled }
  }

  return { title, badge: null, note: null, denyAvailable: false, status: resolvedText(copy, request, context) }
}

function deliveryText(copy: CompanyWorkCopy, delivery: 'pending' | 'delivered' | 'failed' | 'unknown'): string {
  switch (delivery) {
    case 'pending':
      return copy.requestStatusRecordedPending
    case 'delivered':
      return copy.requestStatusDelivered
    case 'failed':
      return copy.requestStatusDeliveryFailed
    case 'unknown':
      return copy.requestOutcomeUnknownNotice
  }
}

function resolvedText(
  copy: CompanyWorkCopy,
  request: CompanyWorkRequestItem,
  context: { roster: CompanyWorkRoster; viewerRef: string | null }
): string {
  const resolver = request.resolver

  if (resolver === null || resolver === 'unknown') {
    return copy.requestStatusResolverUnknown
  }

  if ('via' in resolver) {
    return copy.requestStatusResolvedAtHost
  }

  if (request.decision === 'deny') {
    if (resolver.ref !== null && context.viewerRef && resolver.ref === context.viewerRef) {
      return copy.requestStatusDeniedByYou
    }

    return companyWorkFormat.requestStatusDeniedByTeammate(copy, actorName(copy, resolver, context.roster, context.viewerRef))
  }

  return companyWorkFormat.requestStatusResolvedByTeammate(copy, actorName(copy, resolver, context.roster, context.viewerRef))
}

/** Reply refusals (§14 level 7); anything unnamed keeps the text and says so. */
export function replyErrorText(copy: CompanyWorkCopy, code: CompanyWorkTeammateErrorCode | null): string {
  switch (code) {
    case 'queue_full':
      return copy.replyErrorQueueFull
    case 'funding_unavailable':
      return copy.replyErrorFundingUnavailable
    case 'daily_limit':
      return copy.replyErrorDailyLimit
    case 'payer_stopped':
      return copy.replyErrorPayerStopped
    case 'authority_denied':
    case 'authority_changed':
      return copy.replyErrorAuthorityDenied
    case 'rate_limited':
      return copy.errorRateLimited
    case 'offline':
      return copy.errorNetworkOffline
    default:
      return copy.replyErrorFailedTextKept
  }
}

/** Byte length of a string as UTF-8, the unit of the 1 MiB diff bound. */
export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}
