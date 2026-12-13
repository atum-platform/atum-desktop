import type { MatrixWorkViewState } from '../../../shared/matrix-work'
import type {
  WorkPhoneDirectoryPhone,
  WorkPhonePairedPhone,
  WorkPhoneProjectSummary,
  WorkPhoneStatusSnapshot
} from '../../../shared/matrix-work-phone'

import { formatWorkPhoneCopy, type WorkPhoneSettingsCopy } from './phone-settings-copy'

/**
 * Pure state for Settings › This Mac › Work › Phone access (RD-7 Desktop slice 3). Nothing here talks to main; the
 * component owns the bridge calls and feeds their results through these functions.
 */

/** What the pane shows instead of its phones and projects, or `ready` when both sections are live. */
export type WorkPhonePaneState =
  /** The feature is off for this build (flag OFF): the pane draws nothing at all. */
  | 'hidden'
  | 'managed'
  | 'company'
  | 'workOff'
  | 'workNotReady'
  | 'updateRequired'
  | 'connectionUnavailable'
  | 'sessionExpired'
  | 'ready'

export type WorkPhoneStatusPill = 'active' | 'off' | 'paused' | 'unavailable'

/** A Mac designated as a company host classifies every project `restricted` on the `company_host` basis (§4 C1). */
export function isCompanyHost(snapshot: WorkPhoneStatusSnapshot): boolean {
  return snapshot.projects.some(project => project.basis === 'company_host')
}

/**
 * The pane's state from main's status and Work's own view state. The flag-OFF shape (`enabled: false` without
 * `managed`) is always `hidden`, whatever Work is doing, so a build without the feature shows no phone chrome.
 */
export function paneState(
  snapshot: WorkPhoneStatusSnapshot,
  workView: MatrixWorkViewState,
  blocked?: WorkPhoneBlockedState
): WorkPhonePaneState {
  if (!snapshot.enabled) {
    return snapshot.managed ? 'managed' : 'hidden'
  }

  if (workView === 'off') {
    return 'workOff'
  }

  if (isCompanyHost(snapshot)) {
    return 'company'
  }

  if (blocked) {
    return blocked
  }

  if (!snapshot.bound) {
    return workView === 'unavailable' ? 'connectionUnavailable' : 'workNotReady'
  }

  return 'ready'
}

export function sharedProjectCount(snapshot: WorkPhoneStatusSnapshot): number {
  return snapshot.projects.filter(project => isConfirmedPersonal(project) && project.phoneEnabled).length
}

/** The header pill: off and unavailable say why nothing reaches a phone; paused is set up but not answering. */
export function statusPill(snapshot: WorkPhoneStatusSnapshot, state: WorkPhonePaneState): WorkPhoneStatusPill {
  if (state === 'workOff') {
    return 'off'
  }

  if (state !== 'ready') {
    return 'unavailable'
  }

  if (snapshot.statement.active) {
    return 'active'
  }

  return snapshot.pairedPhones.length > 0 && sharedProjectCount(snapshot) > 0 ? 'paused' : 'off'
}

export function isConfirmedPersonal(project: WorkPhoneProjectSummary): boolean {
  return project.classification === 'personal' && project.basis === 'owner_attested'
}

export type WorkPhoneProjectBadge = 'folderChanged' | 'notConfirmed' | 'organization' | 'personal' | 'restricted' | 'shared'

/**
 * A project's badge. `folderChanged` is a project this pane saw confirmed as personal that main now reports
 * unconfirmed: the only way that happens without the owner withdrawing is its folder moving or changing (§4, §7.4).
 */
export function projectBadge(project: WorkPhoneProjectSummary, seenPersonal: ReadonlySet<string>): WorkPhoneProjectBadge {
  if (isConfirmedPersonal(project)) {
    return project.phoneEnabled ? 'shared' : 'personal'
  }

  if (project.classification === 'company') {
    return 'organization'
  }

  if (project.classification === 'restricted') {
    return 'restricted'
  }

  return seenPersonal.has(project.projectId) ? 'folderChanged' : 'notConfirmed'
}

export function projectBadgeLabel(copy: WorkPhoneSettingsCopy, badge: WorkPhoneProjectBadge): string {
  switch (badge) {
    case 'shared':
      return copy.projectStatusShared

    case 'personal':
      return copy.projectStatusPersonal

    case 'organization':
      return copy.projectStatusOrganization

    case 'restricted':
      return copy.projectStatusRestricted

    case 'folderChanged':
      return copy.projectStatusFolderChanged

    case 'notConfirmed':
      return copy.projectStatusNotConfirmed
  }
}

export function projectHint(copy: WorkPhoneSettingsCopy, badge: WorkPhoneProjectBadge): string {
  switch (badge) {
    case 'shared':
      return copy.projectPersonalOnHint

    case 'personal':
      return copy.projectPersonalOffHint

    case 'organization':
      return copy.projectOrganizationHint

    case 'restricted':
      return copy.projectRestrictedHint

    case 'folderChanged':
      return copy.projectFolderChangedHint

    case 'notConfirmed':
      return copy.projectNotConfirmedHint
  }
}

export function summaryPhones(copy: WorkPhoneSettingsCopy, count: number): string {
  if (count === 0) {
    return copy.summaryNoPairedPhones
  }

  return count === 1 ? copy.summaryPhonesOne : formatWorkPhoneCopy(copy.summaryPhonesCount, { count })
}

export function summaryProjects(copy: WorkPhoneSettingsCopy, count: number): string {
  if (count === 0) {
    return copy.summaryNoSharedProjects
  }

  return count === 1 ? copy.summaryProjectsOne : formatWorkPhoneCopy(copy.summaryProjectsCount, { count })
}

/** "Read, Reply" in the window's language: the granted permissions, in the locked Read › Reply › Approve order. */
export function permissionsList(
  copy: WorkPhoneSettingsCopy,
  grants: { decide: boolean; read: boolean; reply: boolean },
  locale: string
): string {
  const names = [
    grants.read ? copy.permissionReadLabel : null,
    grants.reply ? copy.permissionReplyLabel : null,
    grants.decide ? copy.permissionApproveLabel : null
  ].filter((name): name is string => name !== null)

  return names.join(CJK_LOCALES.has(locale) ? '、' : ', ')
}

/** Japanese and Chinese lists read with the ideographic comma. */
const CJK_LOCALES = new Set(['ja', 'zh', 'zh-hant'])

/** "0 4 2 8 1 9": each digit its own word, so VoiceOver reads them one at a time (lock §3). */
export function spacedDigits(code: string): string {
  return code.split('').join(' ')
}

/** A phone's name for the words: its display name, never its opaque id. */
export function phoneName(phone: Pick<WorkPhoneDirectoryPhone, 'displayName' | 'phoneId'> | WorkPhonePairedPhone, fallback: string): string {
  const name = phone.displayName?.trim()

  return name && name !== phone.phoneId ? name : fallback
}

/** BCP 47 for `Intl`: desktop's `zh-hant` is `zh-Hant`. */
export function intlLocale(locale: string): string {
  return locale === 'zh-hant' ? 'zh-Hant' : locale
}

export function formatPairedDate(locale: string, at: number): string {
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: 'medium' }).format(new Date(at))
  } catch {
    return new Date(at).toLocaleDateString()
  }
}

// ------------------------------------------------------------------ Errors

/**
 * What a failed bridge call means to the owner. Main throws stable codes (`work_phone_*`, `device_services_<status>`);
 * Electron wraps them as "Error invoking remote method '…': Error: <code>". The pane never shows a code or a raw
 * message: every kind maps to one locked plain sentence.
 */
export type WorkPhoneErrorKind =
  /** The feature was turned off underneath the pane: hide it. */
  | 'disabled'
  /** The Mac became managed: re-read status, which shows the managed card. */
  | 'managed'
  /** Something a request depended on changed (a phone's keys or code, a project gone, the binding moved). */
  | 'stateChanged'
  /** The project is no longer confirmed personal for its current folder. */
  | 'folderChanged'
  | 'restricted'
  | 'rateLimited'
  | 'sessionExpired'
  | 'updateRequired'
  | 'offline'
  | 'connection'
  | 'generic'

export type WorkPhoneBlockedState = Extract<WorkPhonePaneState, 'connectionUnavailable' | 'sessionExpired' | 'updateRequired'>

const CODE_RE = /\b(work_phone_[a-z_]+|device_services_(?:\d{3}|bad_reply)|work_device_services_unavailable|work_account_changed)\b/u

export function workPhoneErrorCode(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''

  return CODE_RE.exec(message)?.[1] ?? null
}

export function workPhoneErrorKind(error: unknown, online = typeof navigator === 'undefined' ? true : navigator.onLine): WorkPhoneErrorKind {
  const code = workPhoneErrorCode(error)

  switch (code) {
    case 'work_phone_disabled':
      return 'disabled'

    case 'work_phone_managed_restricted':
      return 'managed'

    case 'work_phone_key_rotated':

    case 'work_phone_pairing_code_stale':

    case 'work_phone_revoked':

    case 'work_phone_not_found':

    case 'work_phone_not_paired':

    case 'work_phone_project_not_found':

    case 'work_phone_unavailable':

    case 'work_account_changed':
      return 'stateChanged'

    case 'work_phone_project_not_personal':
      return 'folderChanged'

    case 'device_services_403':
      return 'restricted'

    case 'device_services_429':
      return 'rateLimited'

    case 'device_services_401':
      return 'sessionExpired'

    case 'device_services_426':
      return 'updateRequired'

    case 'device_services_502':

    case 'device_services_503':

    case 'device_services_504':

    case 'device_services_bad_reply':

    case 'work_device_services_unavailable':

    case 'work_phone_door_unavailable':

    case 'work_phone_identity_unavailable':

    case 'work_phone_signer_unavailable':
      return online ? 'connection' : 'offline'

    default:
      return online ? 'generic' : 'offline'
  }
}

/** The pane-wide states a failed read puts the pane in; other kinds stay a notice beside the section. */
export function blockedStateFor(kind: WorkPhoneErrorKind): WorkPhoneBlockedState | undefined {
  switch (kind) {
    case 'sessionExpired':
      return 'sessionExpired'

    case 'updateRequired':
      return 'updateRequired'

    case 'connection':
      return 'connectionUnavailable'

    default:
      return undefined
  }
}

/**
 * One locked sentence for a failed action. `fallback` is the action's own failure line ("Couldn't pair {phone} right
 * now…"), already filled; the shared kinds (rate limit, offline, state changed) say what actually happened instead.
 */
export function actionErrorMessage(
  copy: WorkPhoneSettingsCopy,
  kind: WorkPhoneErrorKind,
  fallback: string,
  extra: { folderChanged?: string; restricted?: string } = {}
): string {
  switch (kind) {
    case 'rateLimited':
      return copy.errorRateLimited

    case 'offline':
      return copy.errorOffline

    case 'sessionExpired':
      return copy.errorSessionExpiredBody

    case 'stateChanged':

    case 'managed':

    case 'disabled':
      return copy.errorStateChangedNotice

    case 'folderChanged':
      return extra.folderChanged ?? copy.errorStateChangedNotice

    case 'restricted':
      return extra.restricted ?? fallback

    default:
      return fallback
  }
}
