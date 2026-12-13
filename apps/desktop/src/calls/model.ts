/**
 * The call experience's port (MatrixRTC Phase 1 `D3`): everything the call UI reads and every action it
 * asks for. The UI never decides eligibility, never writes room state and never touches media keys. A
 * source built over `D1` (`matrixCallsFor`, `callRoomState`, ring validation), `D2` (`CallEngine`
 * snapshots) and `D4` (`matrix-call:begin` admission) fills it; without one, every call surface
 * renders nothing. Calls are off by default.
 */
import {
  CALL_STATES,
  type CallEndReason,
  type CallIntent,
  type CallState,
  type CallStateKind
} from '../../shared/matrix-call'

import type { CallCopy, CallCopyKey, CallSettingsPane } from './copy'

/** `D1` `callRoomState(facts)` for one room: `null` means a call may start here. */
export type CallRoomAvailability = Pick<CallState, 'kind' | 'reason'> | null

export interface CallRoomView {
  availability: CallRoomAvailability
  /** A call already running in the room that this device has not joined (read-only discovery). */
  ongoing?: { participants: number; intent?: CallIntent }
  /** The explicit "Turn on calls" request is in flight. */
  turningOn?: boolean
}

export interface CallPerson {
  name: string
  avatarUrl?: string
}

/** A ring this device may present. `validated: false` is the neutral line: no sound, no answer buttons. */
export interface CallRing {
  roomId: string
  ringEventId: string
  intent: CallIntent
  caller: CallPerson
  validated: boolean
}

export type CallParticipantStatus = 'ready' | 'waiting_for_keys' | 'encryption_error'

export interface CallParticipantView extends CallPerson {
  id: string
  /** This device's own tile. */
  self?: boolean
  status: CallParticipantStatus
  microphone: boolean
  camera: boolean
  /** Plays this participant's camera into the tile's video element; returns the detach. */
  attachVideo?: (element: HTMLVideoElement) => () => void
}

export type CallDeviceKind = 'audioinput' | 'videoinput' | 'audiooutput'

export interface CallDeviceOption {
  deviceId: string
  label: string
}

export interface CallDeviceChoice {
  options: readonly CallDeviceOption[]
  /** The device in use; absent means the system default. */
  active?: string
}

/** The §5.1 kinds a call this device owns can be in while its call view is showing. */
export const CALL_VIEW_KINDS = [
  'ringing_out',
  'connecting',
  'connected',
  'waiting_for_keys',
  'reconnecting',
  'encryption_error'
] as const satisfies readonly CallStateKind[]

export type CallViewKind = (typeof CALL_VIEW_KINDS)[number]

export interface ActiveCallView {
  roomId: string
  roomName: string
  intent: CallIntent
  kind: CallViewKind
  /**
   * When the current phase began (ringing out, or connected), for the elapsed clock. The 20 s
   * connect deadline does not read it: the host times each connect attempt from when it first sees
   * `connecting`, so ringing time never counts against it.
   */
  since?: number
  /** Ringing out: who is being called. */
  callee?: CallPerson
  microphone: boolean
  camera: boolean
  /** Every authorised device has keys both ways: the lock indicator. */
  encrypted: boolean
  participants: readonly CallParticipantView[]
  /** Permission refusals shown as banners over a running call; the call keeps going. */
  denied?: Partial<Record<CallSettingsPane, boolean>>
  devices?: Partial<Record<CallDeviceKind, CallDeviceChoice>>
  /** Screen share is Phase 1b (`D5`); the control shows only when a source offers it. */
  screenShare?: { active: boolean }
}

/** One outcome shown on its own: an error, an end, a refusal. Dismissed by the person or replaced. */
export interface CallNotice {
  roomId: string
  kind: CallNoticeKind
  intent?: CallIntent
  reason?: CallState['reason']
}

/**
 * §5.1 kinds plus the two the call UI adds: `D4`'s single-microphone refusal (`assistant_mic_active`)
 * and the 20 s connect deadline (`connect_timed_out`).
 */
export type CallNoticeKind = CallStateKind | 'assistant_mic_active' | 'connect_timed_out'

export interface CallExperienceSnapshot {
  rooms: Readonly<Record<string, CallRoomView | undefined>>
  call?: ActiveCallView
  ring?: CallRing
  notice?: CallNotice
}

export interface CallExperienceActions {
  start(roomId: string, intent: CallIntent): void
  accept(ring: CallRing, intent: CallIntent): void
  decline(ring: CallRing): void
  /** Cancels a ringing or connecting call, or leaves a running one. */
  hangUp(roomId: string): void
  /** `D1`'s explicit action. Never a local power-levels write. */
  turnOnCalls(roomId: string): void
  retry(notice: CallNotice): void
  dismiss(): void
  setMicrophone(enabled: boolean): void
  setCamera(enabled: boolean): void
  setScreenShare?(enabled: boolean): void
  /** `deviceId` is empty for the system default. */
  selectDevice(kind: CallDeviceKind, deviceId: string): void
  openSystemSettings(pane: CallSettingsPane): void
}

export interface CallExperienceSource extends CallExperienceActions {
  subscribe(listener: () => void): () => void
  getSnapshot(): CallExperienceSnapshot
}

/** §5.1: a connect still pending after this shows `connectTimedOut` with retry. */
export const CALL_CONNECT_TIMEOUT_MS = 20_000

/** Where each §5.1 row appears. `none`: nothing is drawn (and nothing sounds). */
export type CallSurface = 'none' | 'controls' | 'ring' | 'call' | 'notice' | 'timeline'

export const CALL_STATE_SURFACES: Readonly<Record<CallStateKind, CallSurface>> = Object.freeze({
  not_eligible: 'none',
  not_enabled_for_account: 'notice',
  calls_off: 'controls',
  ringing_out: 'call',
  ringing_in: 'ring',
  incoming_unvalidated: 'ring',
  ring_failed_validation: 'timeline',
  busy: 'timeline',
  connecting: 'call',
  connected: 'call',
  waiting_for_keys: 'call',
  encryption_error: 'call',
  reconnecting: 'call',
  ended: 'notice',
  removed: 'notice',
  microphone_denied: 'notice',
  camera_denied: 'notice',
  screen_recording_denied: 'notice',
  token_refused: 'notice',
  service_unavailable: 'notice',
  turn_on_failed: 'notice',
  sfu_unreachable: 'notice',
  quota_exhausted: 'notice',
  call_full: 'notice'
})

// Compile-time and load-time guard: the table names every row of the shared matrix.
CALL_STATES.forEach(kind => CALL_STATE_SURFACES[kind])

const END_REASON_COPY: Readonly<Record<CallEndReason, CallCopyKey>> = Object.freeze({
  hung_up: 'endedHungUp',
  declined: 'endedDeclined',
  no_answer: 'endedNoAnswer',
  connection_lost: 'endedConnectionLost',
  secure_call_failed: 'endedSecureCallFailed'
})

export const callEndReasonCopy = (copy: CallCopy, reason: CallEndReason) => copy[END_REASON_COPY[reason]]

export type CallNoticeAction = 'retry' | 'settings' | 'turn_on' | 'dismiss'

export interface CallNoticeContent {
  message: string
  /** `alert` interrupts a screen reader; `status` waits its turn. */
  tone: 'alert' | 'status'
  actions: readonly CallNoticeAction[]
  settings?: CallSettingsPane
}

const isEndReason = (reason: unknown): reason is CallEndReason =>
  typeof reason === 'string' && reason in END_REASON_COPY

/** `D1` says this room may call now. Every call surface fails closed on anything else. */
export const callRoomEligible = (room: CallRoomView | undefined) => room?.availability === null

/** This person may still turn calls on here, by the room's current state (not the notice's). */
export const callRoomMayTurnOn = (room: CallRoomView | undefined) =>
  room?.availability?.kind === 'calls_off' && room.availability.reason === 'can_turn_on'

/**
 * The words and actions of a notice; `undefined` when §5.1 draws nothing for it. `room` is the
 * room's current view: an action that turns calls on is offered only while the person still may.
 */
export function callNoticeContent(
  copy: CallCopy,
  notice: Pick<CallNotice, 'kind' | 'reason'>,
  room: CallRoomView | undefined
): CallNoticeContent | undefined {
  const mayTurnOn = callRoomMayTurnOn(room)

  const alert = (message: string, ...actions: CallNoticeAction[]): CallNoticeContent => ({
    message,
    tone: 'alert',
    actions: [...actions, 'dismiss']
  })

  const settings = (message: string, pane: CallSettingsPane): CallNoticeContent => ({
    message,
    tone: 'alert',
    actions: ['settings', 'dismiss'],
    settings: pane
  })

  switch (notice.kind) {
    case 'not_enabled_for_account':
      return alert(copy.callsNotEnabledForAccount)

    case 'calls_off':
      return notice.reason === 'can_turn_on' && mayTurnOn
        ? alert(copy.callsOffTitle, 'turn_on')
        : alert(copy.callsOffTitle)

    case 'incoming_unvalidated':
      return { message: copy.incomingUnvalidatedNotification, tone: 'status', actions: ['dismiss'] }

    case 'encryption_error':
      return alert(copy.encryptionError, 'retry')

    case 'ended':
      return {
        message: callEndReasonCopy(copy, isEndReason(notice.reason) ? notice.reason : 'hung_up'),
        tone: 'status',
        actions: ['dismiss']
      }

    case 'removed':
      return alert(copy.removedFromCall)

    case 'microphone_denied':
      return settings(copy.microphoneDeniedDesktop, 'microphone')

    case 'camera_denied':
      return settings(copy.cameraDeniedDesktop, 'camera')

    case 'screen_recording_denied':
      return settings(copy.screenRecordingDeniedDesktop, 'screen')

    case 'token_refused':
      return alert(copy.tokenRefused)

    case 'service_unavailable':
      return alert(copy.serviceUnavailable, 'retry')

    case 'turn_on_failed':
      return notice.reason === 'restricted'
        ? alert(copy.turnOnFailedRestricted)
        : mayTurnOn
          ? alert(copy.turnOnFailedConflict, 'retry')
          : alert(copy.turnOnFailedConflict)

    case 'sfu_unreachable':
      return alert(copy.sfuUnreachable, 'retry')

    case 'quota_exhausted':
      return alert(copy.quotaExhausted)

    case 'call_full':
      return alert(copy.callFull)

    case 'assistant_mic_active':
      return alert(copy.assistantMicActive, 'retry')

    case 'connect_timed_out':
      return alert(copy.connectTimedOut, 'retry')

    // Rows drawn elsewhere (controls, ring panel, call view) or silently (a missed-call item only).
    default:
      return undefined
  }
}

/** What a finished or running call leaves in the timeline. */
export type CallTimelineOutcome =
  | 'active'
  /** Rang here and nobody here answered, including `busy` and `ring_failed_validation`. */
  | 'missed'
  /** Declined on this account (here or on another device). */
  | 'declined_by_me'
  | CallEndReason

export interface CallTimelineEntry {
  intent: CallIntent
  outcome: CallTimelineOutcome
  durationMs?: number
  participants?: number
}

export interface CallTimelineContent {
  title: string
  /** How it ended, when that is not already the title. */
  detail?: string
  /** `Call · {duration}` for a call that connected. */
  duration?: string
  missed: boolean
}

export function callTimelineContent(
  copy: CallCopy,
  entry: CallTimelineEntry,
  format: (milliseconds: number) => string
): CallTimelineContent {
  const title = entry.intent === 'video' ? copy.timelineVideoCall : copy.timelineVoiceCall

  const duration =
    entry.durationMs !== undefined && entry.durationMs > 0
      ? copy.timelineCallDuration.replace('{duration}', format(entry.durationMs))
      : undefined

  switch (entry.outcome) {
    case 'active':
      return { title: copy.timelineActiveCall, detail: title, missed: false }

    case 'missed':
      return {
        title: entry.intent === 'video' ? copy.timelineMissedVideoCall : copy.timelineMissedVoiceCall,
        missed: true
      }

    case 'declined_by_me':
      return { title, detail: copy.timelineDeclinedCall, missed: false }

    // A call that connected and ended normally reads as its length alone.
    case 'hung_up':
      return duration ? { title, duration, missed: false } : { title, detail: copy.endedHungUp, missed: false }

    default:
      return { title, detail: callEndReasonCopy(copy, entry.outcome), duration, missed: false }
  }
}
