/**
 * Matrix-facing Google connection metadata. This deliberately describes
 * safe account status and legacy local sources only; credentials, provider
 * references and filesystem locations never cross into the renderer.
 */
import type { DesktopLocale } from './desktop-locale'
import type {
  MatrixGoogleWriteActionAnswer,
  MatrixGoogleWriteActionInput,
  MatrixGoogleWriteListAnswer
} from './matrix-google-write-proposal'

export type MatrixGoogleConnectionKind = 'email' | 'calendar' | 'drive'
export type MatrixGoogleConnectionState = 'connected' | 'reconnect'
export type MatrixGoogleConnectionError =
  | 'unavailable'
  | 'busy'
  | 'conflict'
  | 'disconnect_required'
  | 'fence'
  | 'cancelled'
  | 'denied'
  | 'reconnect'
  | 'network'
  | 'storage'
  | 'invalid_input'

export const MATRIX_GOOGLE_LEGACY_PROFILE = 'atum.google-connection/1' as const
export const MATRIX_GOOGLE_PERSONAL_PROFILE = 'atum.google-connection/3' as const
export const MATRIX_GOOGLE_PROFILE_HEADER = 'X-Atum-Google-Profile' as const

export type MatrixGoogleAccountProfile =
  | typeof MATRIX_GOOGLE_LEGACY_PROFILE
  | typeof MATRIX_GOOGLE_PERSONAL_PROFILE

export type MatrixGoogleAccountAccessMode = 'read_only' | 'full'

export const MATRIX_GOOGLE_SERVICES = ['gmail', 'calendar', 'drive'] as const
export type MatrixGoogleService = (typeof MATRIX_GOOGLE_SERVICES)[number]

/** Request body for hosted `/3` read-only Google consent (unique non-empty subset). */
export interface MatrixGoogleReadOnlyConnectInput {
  services: readonly MatrixGoogleService[]
  /** Optional revision observed in status; main checks against a fresh status read before opening consent. */
  expectedRevision?: number
}

/** Authoritative per-service access carried from main across IPC (never inferred across services). */
export type MatrixGoogleCapabilityAccess = 'granted' | 'not_granted' | 'unknown' | 'revoked'

export interface MatrixGoogleCapabilities {
  gmail: MatrixGoogleCapabilityAccess
  calendar: MatrixGoogleCapabilityAccess
  drive: MatrixGoogleCapabilityAccess
  /** Least-privilege detail: true only when send capability is explicitly granted alongside Gmail read. */
  gmailSend?: boolean
}

export type MatrixGoogleAccountReason = 'revocation_unknown' | 'provider_unavailable'

export interface MatrixGoogleConnectionSource {
  /** Main-generated opaque source id, suitable only for this adapter's preferences. */
  id: string
  /** Main-generated opaque grant-group id, suitable only for disconnect. */
  groupId: string
  provider: 'google'
  kind: MatrixGoogleConnectionKind
  label: string
  primary?: boolean
  state: MatrixGoogleConnectionState
  enabled: boolean
  writable?: boolean
}

export interface MatrixGoogleConnectionStatus {
  /** Account authority, independent of this Mac’s legacy vault and selected assistant. */
  accountState?: 'ready' | 'disconnected' | 'attention'
  /** Matched hosted wire profile (`atum.google-connection/3` when negotiated; absent on legacy `/1`). */
  accountProfile?: MatrixGoogleAccountProfile
  /** Required server config boolean echoed on matched `/3` status; personal read-only connect is offered only when `true`. */
  accountReadOnlyConnectEnabled?: boolean
  /** Hosted status revision. Disconnect on either profile and read-only connect act on the reviewed grant. */
  accountRevision?: number
  /** Whether an active/attention hosted grant is limited `/3` read-only or broad `/1` full access. */
  accountAccessMode?: MatrixGoogleAccountAccessMode
  /** Authoritative per-service capabilities from the platform's granted scopes. Absent when scopes were omitted or unknown. */
  accountCapabilities?: MatrixGoogleCapabilities
  /** Closed reason on `accountState === 'attention'` (for example unconfirmed disconnect revocation). */
  accountReason?: MatrixGoogleAccountReason
  /** The Google account Atum is connected to (shown as "Connected as …"). Absent for a connection made before the account was pinned. */
  accountEmail?: string
  /** Set for a few minutes after a different Google account tried to connect and was refused. */
  accountNotice?: 'google_account_mismatch'
  sources: MatrixGoogleConnectionSource[]
  available: boolean
  degraded?: boolean
}

const GMAIL_READ_SCOPES: ReadonlySet<string> = new Set([
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.modify'
])

const GMAIL_SEND_SCOPES: ReadonlySet<string> = new Set([
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify'
])

const CALENDAR_SCOPES: ReadonlySet<string> = new Set([
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.events.readonly',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar'
])

const DRIVE_SCOPES: ReadonlySet<string> = new Set([
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive'
])

const RECOGNIZED_GOOGLE_SCOPES: ReadonlySet<string> = new Set([
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/documents',
  ...GMAIL_READ_SCOPES,
  ...GMAIL_SEND_SCOPES,
  ...CALENDAR_SCOPES,
  ...DRIVE_SCOPES
])

const PERSONAL_READ_ONLY_SERVICE_SCOPES: Record<MatrixGoogleService, string> = {
  gmail: 'https://www.googleapis.com/auth/gmail.readonly',
  drive: 'https://www.googleapis.com/auth/drive.readonly',
  calendar: 'https://www.googleapis.com/auth/calendar.readonly'
}

/** Only the two identity scopes and the selected services, in any order. */
export function matchesGoogleReadOnlyScopes(scopes: readonly string[], services: readonly MatrixGoogleService[]): boolean {
  return services.length > 0 && scopes.length === services.length + 2 &&
    scopes.includes('openid') && scopes.includes('https://www.googleapis.com/auth/userinfo.email') &&
    services.every(service => scopes.includes(PERSONAL_READ_ONLY_SERVICE_SCOPES[service]))
}

const BROAD_FULL_SCOPES: ReadonlySet<string> = new Set([
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/documents'
])

/**
 * Classifies an authoritative hosted scope list as limited `/3` read-only vs broad full access.
 * Returns `undefined` when scopes are empty, identity-only, or unrecognized (never guesses).
 */
export function classifyHostedGoogleAccessMode(
  scopes: readonly string[],
  profile: MatrixGoogleAccountProfile
): MatrixGoogleAccountAccessMode | undefined {
  if (scopes.length === 0) {
    return undefined
  }

  if (scopes.some(scope => BROAD_FULL_SCOPES.has(scope))) {
    return 'full'
  }

  if (
    profile === MATRIX_GOOGLE_PERSONAL_PROFILE &&
    matchesGoogleReadOnlyScopes(scopes, MATRIX_GOOGLE_SERVICES.filter(service => scopes.includes(PERSONAL_READ_ONLY_SERVICE_SCOPES[service])))
  ) {
    return 'read_only'
  }

  return undefined
}

/**
 * Derive independent, least-privilege capabilities from an authoritative hosted scope list.
 * Returns `undefined` when scopes are empty or contain no recognized Google scope so callers
 * treat scope absence as `unknown` rather than inferring grants.
 */
export function projectHostedGoogleCapabilities(
  scopes: readonly string[],
  state: 'ready' | 'attention',
  reason?: MatrixGoogleAccountReason
): MatrixGoogleCapabilities | undefined {
  if (scopes.length === 0 || !scopes.some(scope => RECOGNIZED_GOOGLE_SCOPES.has(scope))) {
    return undefined
  }

  const listed = new Set(scopes)
  const hasAny = (allowed: ReadonlySet<string>) => [...allowed].some(scope => listed.has(scope))
  const hasGmail = hasAny(GMAIL_READ_SCOPES)
  const hasGmailSend = hasGmail && hasAny(GMAIL_SEND_SCOPES)
  const hasCalendar = hasAny(CALENDAR_SCOPES)
  const hasDrive = hasAny(DRIVE_SCOPES)

  const present: MatrixGoogleCapabilityAccess =
    state === 'ready' ? 'granted' : reason === 'revocation_unknown' ? 'unknown' : 'revoked'

  return {
    gmail: hasGmail ? present : 'not_granted',
    calendar: hasCalendar ? present : 'not_granted',
    drive: hasDrive ? present : 'not_granted',
    ...(state === 'ready' && hasGmailSend ? { gmailSend: true } : {})
  }
}

export function hasGrantedGoogleCapability(capabilities: MatrixGoogleCapabilities | undefined): boolean {
  return Boolean(
    capabilities &&
      (capabilities.gmail === 'granted' ||
        capabilities.calendar === 'granted' ||
        capabilities.drive === 'granted')
  )
}

/** First-run confirmation from the account service or a connected source on an older host. */
export function firstRunGoogleConnected(status: MatrixGoogleConnectionStatus | null | undefined): boolean {
  if (!status || status.degraded) {
    return false
  }

  if (status.accountState === 'ready') {
    return status.accountCapabilities ? hasGrantedGoogleCapability(status.accountCapabilities) : true
  }

  return status.sources.some(source => source.state === 'connected' && source.enabled)
}

/**
 * Honest state of one optional Google service in the public view model:
 * - `granted`: authoritative response explicitly includes the service's scope (or active local source).
 * - `not_granted`: authoritative response proves the service is not granted.
 * - `revoked`: previously granted service needs reconnect.
 * - `denied`: the connect attempt was explicitly declined.
 * - `unknown`: status could not be read, omitted scopes, was cancelled/account-changed, or revocation is unconfirmed.
 */
export type MatrixGoogleCapabilityState = MatrixGoogleCapabilityAccess | 'denied'

export type MatrixGoogleConnectionSummaryState =
  | 'unavailable'
  | 'disconnected'
  | 'connected_all'
  | 'connected_partial'
  | 'connected_unknown_scopes'
  | 'no_services_granted'
  | 'reconnect_needed'
  | 'revocation_unknown'
  | 'denied'
  | 'cancelled'
  | 'error'

export type MatrixGoogleProtocolMode = 'read_only_v3' | 'legacy_full' | 'local' | 'unknown'
export type MatrixGoogleAccessModeView = 'read_only' | 'full' | 'none' | 'unknown'

/**
 * Typed, PII-free public view model for Google connection UI (first run and Settings).
 * Never carries tokens, raw scopes, emails, URLs, or account identifiers.
 */
export interface MatrixGoogleConnectionViewModel {
  state: MatrixGoogleConnectionSummaryState
  available: boolean
  /** Negotiated connection surface: matched `/3`, actual legacy `/1`, local OAuth, or `unknown` on error/unconfigured. */
  protocol: MatrixGoogleProtocolMode
  /** True only when status matched `atum.google-connection/3` AND server echoed `readOnlyConnectEnabled: true`. */
  readOnlyConnectEnabled: boolean
  /** Active custody access mode: `read_only`, `full`, `none` (disconnected), or `unknown`. */
  accessMode: MatrixGoogleAccessModeView
  /** True only when matched `/3` + `readOnlyConnectEnabled === true` and either disconnected or already read-only (not full/revocation_unknown). */
  canConnectReadOnly: boolean
  /** True when an existing limited `/3` grant can reconnect to change its selected services. */
  canChangeReadOnlyServices: boolean
  /** True when matched `/3` + `readOnlyConnectEnabled === true` but an existing full grant requires confirmed disconnect first. */
  requiresDisconnectBeforeReadOnly: boolean
  /** True only for an actual legacy `/1` server in disconnected or reconnect state (never on `/3` or error/unknown). */
  canConnectLegacyFull: boolean
  /** Matched `/3` status revision for `expectedRevision` checks on connect. */
  accountRevision?: number
  capabilities: Record<MatrixGoogleService, MatrixGoogleCapabilityState>
  grantedServices: MatrixGoogleService[]
  missingServices: MatrixGoogleService[]
  gmailSendGranted: boolean
  accountMismatch: boolean
  error?: MatrixGoogleConnectionError
}

function allCapabilities(state: MatrixGoogleCapabilityState): Record<MatrixGoogleService, MatrixGoogleCapabilityState> {
  return { gmail: state, calendar: state, drive: state }
}

function servicesInState(
  capabilities: Record<MatrixGoogleService, MatrixGoogleCapabilityState>,
  target: MatrixGoogleCapabilityState
): MatrixGoogleService[] {
  return MATRIX_GOOGLE_SERVICES.filter(service => capabilities[service] === target)
}

interface BuildViewModelOptions {
  protocol?: MatrixGoogleProtocolMode
  readOnlyConnectEnabled?: boolean
  accessMode?: MatrixGoogleAccessModeView
  canConnectReadOnly?: boolean
  canChangeReadOnlyServices?: boolean
  requiresDisconnectBeforeReadOnly?: boolean
  canConnectLegacyFull?: boolean
  accountRevision?: number
  gmailSendGranted?: boolean
  accountMismatch?: boolean
  error?: MatrixGoogleConnectionError
}

function buildViewModel(
  state: MatrixGoogleConnectionSummaryState,
  available: boolean,
  capabilities: Record<MatrixGoogleService, MatrixGoogleCapabilityState>,
  options?: BuildViewModelOptions
): MatrixGoogleConnectionViewModel {
  return {
    state,
    available,
    protocol: options?.protocol ?? 'unknown',
    readOnlyConnectEnabled: options?.readOnlyConnectEnabled === true,
    accessMode: options?.accessMode ?? 'unknown',
    canConnectReadOnly: options?.canConnectReadOnly === true,
    canChangeReadOnlyServices: options?.canChangeReadOnlyServices === true,
    requiresDisconnectBeforeReadOnly: options?.requiresDisconnectBeforeReadOnly === true,
    canConnectLegacyFull: options?.canConnectLegacyFull === true,
    ...(options?.accountRevision !== undefined ? { accountRevision: options.accountRevision } : {}),
    capabilities,
    grantedServices: servicesInState(capabilities, 'granted'),
    missingServices: servicesInState(capabilities, 'not_granted'),
    gmailSendGranted: options?.gmailSendGranted === true,
    accountMismatch: options?.accountMismatch === true,
    ...(options?.error ? { error: options.error } : {})
  }
}

/** The source kind that carries each service. */
export const MATRIX_GOOGLE_SERVICE_KIND: Record<MatrixGoogleService, MatrixGoogleConnectionKind> = {
  gmail: 'email',
  calendar: 'calendar',
  drive: 'drive'
}

/**
 * Pure projection from any `MatrixGoogleConnectionResult` (hosted account or legacy local sources)
 * into a closed public view model. Preserves scope absence, partial grants, denial, cancellation,
 * unknown state, and revocation without inferring missing permissions or exposing PII.
 */
export function projectMatrixGoogleConnectionView(
  result: MatrixGoogleConnectionResult | null | undefined
): MatrixGoogleConnectionViewModel {
  if (!result) {
    return buildViewModel('error', false, allCapabilities('unknown'))
  }

  if (!result.status) {
    const { error } = result

    if (error === 'unavailable') {
      return buildViewModel('unavailable', false, allCapabilities('unknown'), { error })
    }

    if (error === 'denied') {
      return buildViewModel('denied', true, allCapabilities('denied'), { error })
    }

    if (error === 'cancelled') {
      return buildViewModel('cancelled', true, allCapabilities('unknown'), { error })
    }

    if (error === 'reconnect') {
      return buildViewModel('reconnect_needed', true, allCapabilities('revoked'), { error })
    }

    return buildViewModel('error', true, allCapabilities('unknown'), { error })
  }

  const { status } = result

  if (!status.available) {
    return buildViewModel('unavailable', false, allCapabilities('unknown'))
  }

  const accountMismatch = status.accountNotice === 'google_account_mismatch' && status.accountState !== 'disconnected'

  if (status.accountState !== undefined) {
    const matchedV3 =
      status.accountProfile === MATRIX_GOOGLE_PERSONAL_PROFILE &&
      typeof status.accountReadOnlyConnectEnabled === 'boolean'

    const protocol: MatrixGoogleProtocolMode = matchedV3 ? 'read_only_v3' : 'legacy_full'
    const readOnlyConnectEnabled = matchedV3 && status.accountReadOnlyConnectEnabled === true
    const accountRevision = matchedV3 && typeof status.accountRevision === 'number' ? status.accountRevision : undefined

    if (status.accountState === 'disconnected') {
      return buildViewModel('disconnected', true, allCapabilities('not_granted'), {
        protocol,
        readOnlyConnectEnabled,
        accessMode: 'none',
        canConnectReadOnly: readOnlyConnectEnabled,
        canConnectLegacyFull: protocol === 'legacy_full',
        ...(accountRevision !== undefined ? { accountRevision } : {})
      })
    }

    const accessMode: MatrixGoogleAccessModeView =
      status.accountAccessMode ?? (status.accountCapabilities?.gmailSend ? 'full' : 'unknown')

    if (status.accountState === 'attention') {
      const revocationUnknown = status.accountReason === 'revocation_unknown'
      const raw = status.accountCapabilities
      const capabilities: Record<MatrixGoogleService, MatrixGoogleCapabilityState> = raw
        ? {
            gmail: raw.gmail === 'not_granted' ? 'not_granted' : revocationUnknown ? 'unknown' : 'revoked',
            calendar: raw.calendar === 'not_granted' ? 'not_granted' : revocationUnknown ? 'unknown' : 'revoked',
            drive: raw.drive === 'not_granted' ? 'not_granted' : revocationUnknown ? 'unknown' : 'revoked'
          }
        : allCapabilities(revocationUnknown ? 'unknown' : 'revoked')

      const canConnectReadOnly = readOnlyConnectEnabled && !revocationUnknown && accessMode === 'read_only'
      const requiresDisconnectBeforeReadOnly = readOnlyConnectEnabled && accessMode === 'full'

      return buildViewModel(revocationUnknown ? 'revocation_unknown' : 'reconnect_needed', true, capabilities, {
        protocol,
        readOnlyConnectEnabled,
        accessMode,
        canConnectReadOnly,
        canChangeReadOnlyServices: canConnectReadOnly,
        requiresDisconnectBeforeReadOnly,
        canConnectLegacyFull: protocol === 'legacy_full' && !revocationUnknown,
        ...(accountRevision !== undefined ? { accountRevision } : {}),
        accountMismatch
      })
    }

    const raw = status.accountCapabilities

    if (!raw) {
      return buildViewModel('connected_unknown_scopes', true, allCapabilities('unknown'), {
        protocol,
        readOnlyConnectEnabled,
        accessMode,
        requiresDisconnectBeforeReadOnly: readOnlyConnectEnabled && accessMode === 'full',
        ...(accountRevision !== undefined ? { accountRevision } : {}),
        accountMismatch
      })
    }

    const capabilities: Record<MatrixGoogleService, MatrixGoogleCapabilityState> = {
      gmail: raw.gmail,
      calendar: raw.calendar,
      drive: raw.drive
    }
    const granted = servicesInState(capabilities, 'granted')
    const hasUnknown = MATRIX_GOOGLE_SERVICES.some(service => capabilities[service] === 'unknown')
    const hasRevoked = MATRIX_GOOGLE_SERVICES.some(service => capabilities[service] === 'revoked')

    const summary: MatrixGoogleConnectionSummaryState =
      granted.length === MATRIX_GOOGLE_SERVICES.length
        ? 'connected_all'
        : granted.length > 0
          ? 'connected_partial'
          : hasRevoked
            ? 'reconnect_needed'
            : hasUnknown
              ? 'connected_unknown_scopes'
              : 'no_services_granted'

    const canConnectReadOnly = readOnlyConnectEnabled && accessMode === 'read_only'
    const requiresDisconnectBeforeReadOnly = readOnlyConnectEnabled && accessMode === 'full'

    return buildViewModel(summary, true, capabilities, {
      protocol,
      readOnlyConnectEnabled,
      accessMode,
      canConnectReadOnly,
      canChangeReadOnlyServices: canConnectReadOnly,
      requiresDisconnectBeforeReadOnly,
      ...(accountRevision !== undefined ? { accountRevision } : {}),
      gmailSendGranted: capabilities.gmail === 'granted' && raw.gmailSend === true,
      accountMismatch
    })
  }

  if (status.sources.length === 0) {
    return buildViewModel('disconnected', true, allCapabilities('not_granted'), {
      protocol: 'local',
      accessMode: 'none'
    })
  }

  const capabilities = Object.fromEntries(
    MATRIX_GOOGLE_SERVICES.map(service => {
      const matching = status.sources.filter(source => source.kind === MATRIX_GOOGLE_SERVICE_KIND[service])
      const state: MatrixGoogleCapabilityState = matching.some(source => source.state === 'connected' && source.enabled)
        ? 'granted'
        : matching.some(source => source.state === 'reconnect')
          ? 'revoked'
          : 'not_granted'

      return [service, state]
    })
  ) as Record<MatrixGoogleService, MatrixGoogleCapabilityState>

  const gmailSendGranted = status.sources.some(
    source => source.kind === 'email' && source.state === 'connected' && source.enabled && source.writable === true
  )
  const granted = servicesInState(capabilities, 'granted')
  const anyRevoked = Boolean(status.degraded) || MATRIX_GOOGLE_SERVICES.some(service => capabilities[service] === 'revoked')

  const summary: MatrixGoogleConnectionSummaryState =
    anyRevoked && granted.length === 0
      ? 'reconnect_needed'
      : granted.length === MATRIX_GOOGLE_SERVICES.length
        ? 'connected_all'
        : granted.length > 0
          ? 'connected_partial'
          : 'no_services_granted'

  return buildViewModel(summary, true, capabilities, {
    protocol: 'local',
    accessMode: gmailSendGranted ? 'full' : granted.length > 0 ? 'read_only' : 'unknown',
    gmailSendGranted
  })
}

export type MatrixGoogleConnectionResult =
  | { status: MatrixGoogleConnectionStatus; error?: undefined }
  | { status: null; error: MatrixGoogleConnectionError }

/** `google` is the one consent for Gmail, Calendar and Drive (the person may untick any of
 * them); the separate grants remain for adding a service to an older connection. */
export type MatrixGoogleConnectionGrant = 'google' | 'email-calendar' | 'drive'

/** Native uses this presentation-only tag to attach the first-run value job after the
 * provider, not the renderer, has confirmed a real connection. It carries no account ID. */
export interface MatrixGoogleConnectionContext {
  origin: 'first_run'
  locale: DesktopLocale
}

export const MATRIX_GOOGLE_CONNECTION_IPC = 'matrix:google-connections:request'
/** Google write cards: the owner's pending proposals and the card's delivered/approve/decline
 * (its own channel: its answers are not a connection status). */
export const MATRIX_GOOGLE_WRITE_IPC = 'matrix:google-connections:write-proposals'

export interface MatrixGoogleConnectionBridge {
  status(context?: MatrixGoogleConnectionContext): Promise<MatrixGoogleConnectionResult>
  connect(grant: MatrixGoogleConnectionGrant, context?: MatrixGoogleConnectionContext): Promise<MatrixGoogleConnectionResult>
  /**
   * Hosted `atum.google-connection/3` read-only connect/reconnect for an explicit unique non-empty
   * service subset. Fails closed when `/3` is not negotiated or disabled; never falls back to `/1`.
   */
  connectReadOnly?(
    input: MatrixGoogleReadOnlyConnectInput,
    context?: MatrixGoogleConnectionContext
  ): Promise<MatrixGoogleConnectionResult>
  disconnect(groupId: string): Promise<MatrixGoogleConnectionResult>
  setSourcePreferences(preferences: ReadonlyArray<{ id: string; enabled: boolean }>): Promise<MatrixGoogleConnectionResult>
  /** Disconnect the account-wide (hosted) Google connection: the platform revokes the grant. Absent on a
   * build without it. Never routed to a legacy per-Mac source group. */
  disconnectAccount?(expectedRevision?: number): Promise<MatrixGoogleConnectionResult>
  /** The owner's pending Google write proposals, read by main with the owner's bearer
   * (docs/google-write-confirmation.md, `MATRIX_GOOGLE_WRITE_IPC`). Absent on a build without it. */
  writeProposals?(): Promise<MatrixGoogleWriteListAnswer>
  /** A card's delivered report, Approve or Decline, with the digest of the draft it rendered. */
  writeProposalAction?(input: MatrixGoogleWriteActionInput): Promise<MatrixGoogleWriteActionAnswer>
}
