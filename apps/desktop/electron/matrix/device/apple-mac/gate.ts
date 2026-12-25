/**
 * 8-step Mac helper execution gate, release recheck, recorded-write honesty,
 * OD-2 decision engine, and `AppleMacBridge` runtime orchestrator (`atum.apple-mac/1`).
 */
import {
  APPLE_MAC_OPERATIONS,
  APPLE_MAC_PARAMS,
  APPLE_MAC_SETTINGS_URLS,
  APPLE_MAC_SOURCES,
  type AppleMacAutomationSourceState,
  type AppleMacCancelEnvelope,
  type AppleMacEventKitSourceState,
  type AppleMacGateDropCode,
  type AppleMacOp,
  type AppleMacProgressEnvelope,
  type AppleMacReceiptMetadata,
  type AppleMacRequestEnvelope,
  type AppleMacResponseEnvelope,
  type AppleMacSource,
  type AppleMacSourceState,
  type AppleMacStatus,
  type AppleMacTransport,
  buildReceiptMetadata,
  canonicalSortedJson,
  isAllowlistedSettingsUrl,
  isAppleMacWriteOp,
  mapLocalFailure,
  settingsUrlForSource
} from './contract'
import { type AppleMacWriteLedger, type WriteEffectState } from './ledger'
import { type AppleMacSettingsStore } from './settings'
import {
  parseStrictAppleMacJson,
  validateAppleMacCancel,
  validateAppleMacRequest,
  validateAppleMacResponse,
  validateContractMessage
} from './validator'

// ------------------------------------------------------------------ Pure decision tables

export interface GateFacts {
  readonly channel_authenticated: boolean
  readonly parses: boolean
  readonly expires_in_ms: number
  readonly id_seen: boolean
  readonly served_for_owner_turn: number
  readonly mac_awake: boolean
  readonly screen_locked: boolean
  readonly requires_unlocked: boolean
  readonly source: AppleMacSource | 'none'
  readonly source_state: AppleMacSourceState
}

export type GateVerdict =
  | { readonly verdict: 'execute' }
  | { readonly verdict: 'drop'; readonly drop: AppleMacGateDropCode }
  | { readonly verdict: 'respond'; readonly status: 'needs_permission'; readonly settings_url: string }
  | {
      readonly verdict: 'respond'
      readonly status: Exclude<AppleMacStatus, 'ok' | 'needs_permission'>
    }

/** Exact 8-step Mac helper execution gate (`vector.gate`). */
export function evaluateGate(facts: GateFacts): GateVerdict {
  if (!facts.channel_authenticated) {
    return { verdict: 'drop', drop: 'unauthenticated_channel' }
  }

  if (!facts.parses) {
    return { verdict: 'drop', drop: 'malformed' }
  }

  if (!(facts.expires_in_ms > 0 && facts.expires_in_ms <= APPLE_MAC_PARAMS.request_ttl_max_ms)) {
    return { verdict: 'drop', drop: 'expired' }
  }

  if (facts.id_seen) {
    return { verdict: 'drop', drop: 'replay' }
  }

  if (facts.served_for_owner_turn >= APPLE_MAC_PARAMS.requests_per_owner_turn_max) {
    return { verdict: 'respond', status: 'limit_reached' }
  }

  if (!facts.mac_awake) {
    return { verdict: 'respond', status: 'mac_offline' }
  }

  if (facts.requires_unlocked && facts.screen_locked) {
    return { verdict: 'respond', status: 'mac_locked' }
  }

  if (facts.source === 'none') {
    return { verdict: 'execute' }
  }

  switch (facts.source_state) {
    case 'off':
      return { verdict: 'respond', status: 'source_off' }

    case 'needs_permission':
    case 'restricted':
      return {
        verdict: 'respond',
        status: 'needs_permission',
        settings_url: settingsUrlForSource(facts.source)
      }

    case 'app_not_running':
      return { verdict: 'respond', status: 'app_unavailable' }

    case 'ready':
      return { verdict: 'execute' }
  }
}

export interface ReleaseFacts {
  readonly holding: 'result' | 'save'
  readonly source: AppleMacSource | 'none'
  readonly source_state: AppleMacSourceState
}

export type ReleaseVerdict =
  | { readonly verdict: 'proceed' }
  | { readonly verdict: 'refuse'; readonly status: 'source_off' | 'app_unavailable' }
  | { readonly verdict: 'refuse'; readonly status: 'needs_permission'; readonly settings_url: string }

/** Recheck-before-release / before-save decision (`vector.release`). */
export function evaluateRelease(facts: ReleaseFacts): ReleaseVerdict {
  if (facts.source === 'none' || facts.source_state === 'ready') {
    return { verdict: 'proceed' }
  }

  if (facts.source_state === 'off') {
    return { verdict: 'refuse', status: 'source_off' }
  }

  if (facts.source_state === 'app_not_running') {
    return { verdict: 'refuse', status: 'app_unavailable' }
  }

  return {
    verdict: 'refuse',
    status: 'needs_permission',
    settings_url: settingsUrlForSource(facts.source)
  }
}

export interface RecordedWriteFacts {
  readonly gate_status:
    | 'limit_reached'
    | 'unavailable'
    | 'mac_offline'
    | 'mac_locked'
    | 'app_unavailable'
    | 'source_off'
    | 'needs_permission'
  readonly kind: 'read' | 'write'
  readonly record: 'absent' | WriteEffectState
  readonly same_write?: boolean
}

/** Honesty-for-recorded-writes decision (`vector.recorded-write`). */
export function evaluateRecordedWrite(
  facts: RecordedWriteFacts
): RecordedWriteFacts['gate_status'] | 'outcome_unknown' {
  if (facts.kind === 'write' && facts.record !== 'absent' && facts.same_write === true) {
    return 'outcome_unknown'
  }

  return facts.gate_status
}

export type Od2DestinationClass =
  | 'verified_personal_local'
  | 'shared_or_synced'
  | 'default_notes_folder'
  | 'non_default_notes_folder'
  | 'mail_draft'

export interface Od2Facts {
  readonly op:
    | 'calendar.create'
    | 'calendar.update'
    | 'reminders.create'
    | 'reminders.complete'
    | 'notes.create'
    | 'notes.append'
    | 'mail.create_draft'
  readonly live_owner_turn: boolean
  readonly external_content_read_in_turn: boolean
  readonly destination_class: Od2DestinationClass
}

export type Od2Decision =
  | { readonly decision: 'auto_save' }
  | {
      readonly decision: 'confirm_required'
      readonly reason: 'not_live_owner_turn' | 'mutation' | 'external_content' | 'destination_unverified'
    }

/** OD-2 confirmation decision engine (`vector.od2`). */
export function evaluateOd2(facts: Od2Facts): Od2Decision {
  if (!facts.live_owner_turn) {
    return { decision: 'confirm_required', reason: 'not_live_owner_turn' }
  }

  if (facts.op === 'calendar.update') {
    return { decision: 'confirm_required', reason: 'mutation' }
  }

  if (facts.external_content_read_in_turn) {
    return { decision: 'confirm_required', reason: 'external_content' }
  }

  if (
    facts.op === 'calendar.create' ||
    facts.op === 'reminders.create' ||
    facts.op === 'reminders.complete'
  ) {
    return facts.destination_class === 'verified_personal_local'
      ? { decision: 'auto_save' }
      : { decision: 'confirm_required', reason: 'destination_unverified' }
  }

  if (facts.op === 'notes.create' || facts.op === 'notes.append') {
    return facts.destination_class === 'default_notes_folder'
      ? { decision: 'auto_save' }
      : { decision: 'confirm_required', reason: 'destination_unverified' }
  }

  // mail.create_draft on clean live owner turn creates draft (sent: false) with preview
  return facts.destination_class === 'mail_draft'
    ? { decision: 'auto_save' }
    : { decision: 'confirm_required', reason: 'destination_unverified' }
}

export interface WaiterOutcomeFacts {
  readonly kind: 'read' | 'write'
  readonly dispatched: boolean
  readonly stopped: boolean
  readonly mac_status: AppleMacStatus | null
}

/** Platform waiter outcome decision (`vector.waiter-outcome`). */
export function evaluateWaiterOutcome(facts: WaiterOutcomeFacts): AppleMacStatus {
  if (!facts.dispatched) {
    return facts.stopped ? 'cancelled' : 'mac_offline'
  }

  if (facts.mac_status !== null) {
    return facts.mac_status
  }

  if (facts.kind === 'write') {
    return 'outcome_unknown'
  }

  return facts.stopped ? 'cancelled' : 'unavailable'
}

export type MacRequestWaiterState =
  | 'connecting'
  | 'dispatched'
  | 'prompting'
  | 'cancelling'
  | 'answered'
  | 'offline'
  | 'unanswered'
  | 'stopped'

export type MacRequestWaiterEvent =
  | 'channel_ready'
  | 'mac_unreachable'
  | 'stop'
  | 'response'
  | 'progress'
  | 'silent_window_elapsed'
  | 'stop_read'
  | 'stop_write'
  | 'prompt_window_elapsed'
  | 'cancel_wait_elapsed'

const WAITER_TRANSITIONS: Readonly<Record<string, MacRequestWaiterState>> = {
  'connecting\0channel_ready': 'dispatched',
  'connecting\0mac_unreachable': 'offline',
  'connecting\0stop': 'stopped',
  'dispatched\0response': 'answered',
  'dispatched\0progress': 'prompting',
  'dispatched\0silent_window_elapsed': 'unanswered',
  'dispatched\0stop_read': 'stopped',
  'dispatched\0stop_write': 'cancelling',
  'prompting\0response': 'answered',
  'prompting\0prompt_window_elapsed': 'unanswered',
  'prompting\0stop_read': 'stopped',
  'prompting\0stop_write': 'cancelling',
  'cancelling\0response': 'answered',
  'cancelling\0cancel_wait_elapsed': 'unanswered'
}

/** Pure `mac_request_waiter` state transition. Returns `null` for illegal transitions. */
export function transitionMacRequestWaiter(
  state: MacRequestWaiterState,
  event: MacRequestWaiterEvent
): MacRequestWaiterState | null {
  return WAITER_TRANSITIONS[`${state}\0${event}`] ?? null
}

/** Settings URL allowlist check (`vector.settings-url`). */
export function evaluateSettingsUrl(source: AppleMacSource, url: unknown): 'allow' | 'reject' {
  return isAllowlistedSettingsUrl(source, url) ? 'allow' : 'reject'
}

/** Body-bounds check (`vector.body-bounds`). */
export function evaluateBodyBounds(
  op: 'notes.read' | 'mail.read' | 'notes.create' | 'notes.append' | 'mail.create_draft',
  utf8Bytes: number
):
  | { readonly outcome: 'ok'; readonly truncated: false }
  | { readonly outcome: 'truncate_to_cap'; readonly truncated: true }
  | { readonly outcome: 'accept' }
  | { readonly outcome: 'reject' } {
  const over = utf8Bytes > APPLE_MAC_PARAMS.body_max_bytes

  if (op === 'notes.read' || op === 'mail.read') {
    return over ? { outcome: 'truncate_to_cap', truncated: true } : { outcome: 'ok', truncated: false }
  }

  return over ? { outcome: 'reject' } : { outcome: 'accept' }
}

// ------------------------------------------------------------------ Runtime orchestration

export interface AppleMacNativeStatus {
  readonly calendar: AppleMacEventKitSourceState
  readonly reminders: AppleMacEventKitSourceState
  readonly contacts: AppleMacEventKitSourceState
  readonly notes: AppleMacAutomationSourceState
  readonly mail: AppleMacAutomationSourceState
  readonly mac_awake: boolean
  readonly screen_locked: boolean
}

export interface AppleMacWritePreview {
  readonly effect_id: string
  readonly op: AppleMacOp
  readonly destination_class: Od2DestinationClass
  readonly destination_name: string
  readonly reason: 'not_live_owner_turn' | 'mutation' | 'external_content' | 'destination_unverified'
  readonly target_id?: string
  readonly target_revision?: string
  readonly title?: string
  readonly subject?: string
  readonly to?: readonly string[]
  readonly cc?: readonly string[]
  readonly start?: string
  readonly end?: string
  readonly due?: string
  readonly values?: Readonly<Record<string, unknown>>
  readonly original_title?: string
}

export type AppleMacConfirmOutcome = 'approved' | 'cancelled' | 'timeout' | 'unavailable'

export type AppleMacConfirmHandler = (
  preview: AppleMacWritePreview,
  options: { readonly timeoutMs: number; readonly signal: AbortSignal }
) => Promise<AppleMacConfirmOutcome>

export interface AppleMacBackendExecResult {
  readonly ok: boolean
  readonly result?: Record<string, unknown>
  /** Local failure code from helper (`permission_denied`, `locked_note`, `stale_revision`, `app_unavailable`, `timeout`, etc.). */
  readonly error?: string
  /** True when the helper proves no save was attempted (e.g., pre-save validation or missing target). */
  readonly not_saved?: boolean
  /** True when a JXA write timed out after dispatch. */
  readonly jxa_timeout_after_write?: boolean
}

export interface AppleMacBackendPrepareResult {
  readonly ok: boolean
  readonly destination_class?: Od2DestinationClass
  readonly destination_name?: string
  readonly target_id?: string
  readonly target_revision?: string
  readonly resolved_start?: string
  readonly resolved_end?: string
  readonly title?: string
  readonly error?: string
  readonly not_saved?: boolean
}

export interface AppleMacBackend {
  /** Non-prompting TCC + running-app + awake + screen-lock probe. */
  status(signal?: AbortSignal): Promise<AppleMacNativeStatus>
  /** Inspects write target / container before OD-2 confirmation (never mutates). */
  prepareWrite?(
    op: AppleMacOp,
    args: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<AppleMacBackendPrepareResult>
  /** Executes one validated read or write operation. */
  execute(
    op: AppleMacOp,
    args: Record<string, unknown>,
    options: {
      readonly confirmed: boolean
      readonly expectedRevision?: string
      readonly signal: AbortSignal
    }
  ): Promise<AppleMacBackendExecResult>
}

export interface AppleMacBridgeOptions {
  readonly settings: AppleMacSettingsStore
  readonly ledger: AppleMacWriteLedger
  readonly backend: AppleMacBackend
  readonly confirm?: AppleMacConfirmHandler
  readonly deviceId?: () => string | undefined
  readonly now?: () => number
  readonly onReceipt?: (receipt: AppleMacReceiptMetadata) => void
  readonly maxSeenIds?: number
  readonly isCurrent?: () => boolean
}

export interface AppleMacDispatchContext {
  readonly channelAuthenticated: boolean
  readonly transport: AppleMacTransport
  /** Live interactive owner turn (default true for interactive bridge requests). */
  readonly liveOwnerTurn?: boolean
  readonly onProgress?: (progress: AppleMacProgressEnvelope) => void | Promise<void>
}

interface InflightEntry {
  readonly id: string
  readonly kind: 'read' | 'write'
  readonly controller: AbortController
  dispatched: boolean
  cancelled: boolean
  readonly stop: AbortController
}

/**
 * Full `AtumAppleBridge` execution gate & runtime orchestrator.
 * Enforces the 8-step gate, release recheck, durable write ledger, recorded-write honesty,
 * OD-2 confirmation, cancel handling, 64 KiB response bound, and P0-1 receipts.
 */
export class AppleMacBridge {
  private readonly now: () => number
  private readonly maxSeenIds: number
  private readonly seenIds = new Set<string>()
  private readonly turnCounts = new Map<string, number>()
  private readonly inflight = new Map<string, InflightEntry>()

  constructor(private readonly options: AppleMacBridgeOptions) {
    this.now = options.now ?? (() => Date.now())
    this.maxSeenIds = options.maxSeenIds ?? 10_000
  }

  /** Computes effective per-source states by combining default-OFF user switches with native TCC states. */
  async readEffectiveStatus(signal?: AbortSignal): Promise<AppleMacNativeStatus> {
    const native = await this.options.backend.status(signal)

    if (this.options.isCurrent?.() === false) {throw new Error('apple_session_ended')}

    const enabled = this.options.settings.snapshot()

    return {
      calendar: enabled.calendar ? native.calendar : 'off',
      reminders: enabled.reminders ? native.reminders : 'off',
      contacts: enabled.contacts ? native.contacts : 'off',
      notes: enabled.notes ? native.notes : 'off',
      mail: enabled.mail ? native.mail : 'off',
      mac_awake: native.mac_awake,
      screen_locked: native.screen_locked
    }
  }

  private emitReceipt(input: {
    readonly op?: AppleMacOp
    readonly source?: AppleMacSource
    readonly status?: AppleMacStatus
    readonly drop?: AppleMacGateDropCode
    readonly transport: AppleMacTransport
    readonly id?: string
    readonly effect_id?: string
    readonly count?: number
    readonly bytes?: number
    readonly duration_ms?: number
  }): void {
    if (!this.options.onReceipt) {
      return
    }

    const receipt = buildReceiptMetadata({
      ...input,
      device_id: this.options.deviceId?.()
    })

    this.options.onReceipt(receipt)
  }

  private recordSeenId(id: string): void {
    this.seenIds.add(id)

    if (this.seenIds.size > this.maxSeenIds) {
      const oldest = this.seenIds.values().next().value

      if (oldest !== undefined) {
        this.seenIds.delete(oldest)
      }
    }
  }

  private recordTurnCount(ownerTurnId: string, nextCount: number): void {
    this.turnCounts.set(ownerTurnId, nextCount)

    if (this.turnCounts.size > this.maxSeenIds) {
      const oldest = this.turnCounts.keys().next().value

      if (oldest !== undefined) {
        this.turnCounts.delete(oldest)
      }
    }
  }

  private makeRefusal(
    request: Pick<AppleMacRequestEnvelope, 'id' | 'effect_id'>,
    status: Exclude<AppleMacStatus, 'ok' | 'needs_permission'>
  ): AppleMacResponseEnvelope {
    return {
      v: 1,
      id: request.id,
      ...(request.effect_id ? { effect_id: request.effect_id } : {}),
      status
    }
  }

  private makeNeedsPermission(
    request: Pick<AppleMacRequestEnvelope, 'id' | 'effect_id'>,
    source: AppleMacSource
  ): AppleMacResponseEnvelope {
    return {
      v: 1,
      id: request.id,
      ...(request.effect_id ? { effect_id: request.effect_id } : {}),
      status: 'needs_permission',
      source,
      settings_url: settingsUrlForSource(source)
    }
  }

  /**
   * Handles a raw JSON string/Buffer or parsed object representing `apple_mac.request`.
   * Returns `null` when dropped (gate steps 1–4); otherwise returns a validated `apple_mac.response`.
   */
  async handleRequest(
    rawOrValue: string | Buffer | unknown,
    context: AppleMacDispatchContext
  ): Promise<AppleMacResponseEnvelope | null> {
    const startedAt = this.now()

    // Step 1: Authenticated channel
    if (!context.channelAuthenticated) {
      this.emitReceipt({
        drop: 'unauthenticated_channel',
        transport: context.transport,
        duration_ms: Math.max(0, this.now() - startedAt)
      })

      return null
    }

    // Step 2: Strict JSON parse + schema + byte cap
    let parsed: unknown

    if (typeof rawOrValue === 'string' || Buffer.isBuffer(rawOrValue)) {
      const rawBytes = Buffer.isBuffer(rawOrValue)
        ? rawOrValue.byteLength
        : Buffer.byteLength(rawOrValue, 'utf8')

      if (rawBytes > APPLE_MAC_PARAMS.request_max_bytes) {
        this.emitReceipt({
          drop: 'malformed',
          transport: context.transport,
          bytes: Math.min(rawBytes, 65_536),
          duration_ms: Math.max(0, this.now() - startedAt)
        })

        return null
      }

      try {
        parsed = parseStrictAppleMacJson(rawOrValue)
      } catch {
        this.emitReceipt({
          drop: 'malformed',
          transport: context.transport,
          duration_ms: Math.max(0, this.now() - startedAt)
        })

        return null
      }
    } else {
      parsed = rawOrValue
    }

    const validated = validateAppleMacRequest(parsed)

    if (!validated.ok) {
      this.emitReceipt({
        drop: 'malformed',
        transport: context.transport,
        duration_ms: Math.max(0, this.now() - startedAt)
      })

      return null
    }

    const request = structuredClone(validated.value)
    const opSpec = APPLE_MAC_OPERATIONS[request.op]
    const source: AppleMacSource | 'none' = opSpec.source ?? 'none'
    const isWrite = isAppleMacWriteOp(request.op)

    // Step 3: Expiry (0 < expires_at - now <= 120_000)
    const expiresInMs = request.expires_at - this.now()

    if (!(expiresInMs > 0 && expiresInMs <= APPLE_MAC_PARAMS.request_ttl_max_ms)) {
      this.emitReceipt({
        op: request.op,
        ...(opSpec.source ? { source: opSpec.source } : {}),
        drop: 'expired',
        transport: context.transport,
        id: request.id,
        effect_id: request.effect_id,
        duration_ms: Math.max(0, this.now() - startedAt)
      })

      return null
    }

    // Step 4: Replay check
    if (this.seenIds.has(request.id)) {
      this.emitReceipt({
        op: request.op,
        ...(opSpec.source ? { source: opSpec.source } : {}),
        drop: 'replay',
        transport: context.transport,
        id: request.id,
        effect_id: request.effect_id,
        duration_ms: Math.max(0, this.now() - startedAt)
      })

      return null
    }

    this.recordSeenId(request.id)

    const finishWith = (response: AppleMacResponseEnvelope): AppleMacResponseEnvelope => {
      const bytes = Buffer.byteLength(canonicalSortedJson(response), 'utf8')
      this.emitReceipt({
        op: request.op,
        ...(opSpec.source ? { source: opSpec.source } : {}),
        status: response.status,
        transport: context.transport,
        id: request.id,
        effect_id: request.effect_id,
        bytes: Math.min(bytes, 65_536),
        duration_ms: Math.max(0, this.now() - startedAt)
      })

      return response
    }

    // Helper for honesty-for-recorded-writes on steps 5-8 refusal
    const refuseWithRecordedHonesty = async (
      gateStatus: RecordedWriteFacts['gate_status'] | 'cancelled'
    ): Promise<AppleMacResponseEnvelope> => {
      if (isWrite && request.effect_id) {
        const lookedUp = await this.options.ledger.lookup({
          effect_id: request.effect_id,
          owner_turn_id: request.owner_turn_id,
          op: request.op,
          args: request.args
        }).catch(() => null)

        if (!lookedUp) {return finishWith(this.makeRefusal(request, 'outcome_unknown'))}

        const honest = evaluateRecordedWrite({
          gate_status: gateStatus === 'cancelled' ? 'unavailable' : gateStatus,
          kind: 'write',
          record: lookedUp.record,
          ...(lookedUp.same_write !== undefined ? { same_write: lookedUp.same_write } : {})
        })

        if (honest === 'outcome_unknown') {
          return finishWith(this.makeRefusal(request, 'outcome_unknown'))
        }
      }

      if (gateStatus === 'needs_permission' && opSpec.source) {
        return finishWith(this.makeNeedsPermission(request, opSpec.source))
      }

      return finishWith(this.makeRefusal(request, gateStatus as Exclude<AppleMacStatus, 'ok' | 'needs_permission'>))
    }

    // Step 5: Per-turn cap (< 20 admitted for owner_turn_id)
    const servedForTurn = this.turnCounts.get(request.owner_turn_id) ?? 0

    if (servedForTurn >= APPLE_MAC_PARAMS.requests_per_owner_turn_max) {
      return refuseWithRecordedHonesty('limit_reached')
    }

    this.recordTurnCount(request.owner_turn_id, servedForTurn + 1)

    // Track in-flight execution for `apple_mac.cancel`
    const controller = new AbortController()
    const entry: InflightEntry = {
      id: request.id,
      kind: isWrite ? 'write' : 'read',
      controller,
      dispatched: false,
      cancelled: false,
      stop: new AbortController()
    }

    this.inflight.set(request.id, entry)

    try {
      // Probe current native status (awake, screen_locked, TCC + switches)
      let status: AppleMacNativeStatus

      try {
        status = await this.readEffectiveStatus(controller.signal)
      } catch {
        if (entry.cancelled) {return refuseWithRecordedHonesty('cancelled')}

        return refuseWithRecordedHonesty('unavailable')
      }

      if (entry.cancelled) {return refuseWithRecordedHonesty('cancelled')}

      const requiresUnlocked =
        request.op === 'mail.accounts' ||
        request.op === 'mail.search' ||
        request.op === 'mail.read' ||
        request.op === 'mail.create_draft' ||
        request.op === 'calendar.update' ||
        (isWrite && request.args.external_content_read_in_turn === true)

      const sourceState: AppleMacSourceState = source === 'none' ? 'ready' : status[source]

      const verdict = evaluateGate({
        channel_authenticated: true,
        parses: true,
        expires_in_ms: expiresInMs,
        id_seen: false,
        served_for_owner_turn: servedForTurn,
        mac_awake: status.mac_awake,
        screen_locked: status.screen_locked,
        requires_unlocked: requiresUnlocked,
        source,
        source_state: sourceState
      })

      if (verdict.verdict === 'drop') {
        this.emitReceipt({
          op: request.op,
          ...(opSpec.source ? { source: opSpec.source } : {}),
          drop: verdict.drop,
          transport: context.transport,
          id: request.id,
          effect_id: request.effect_id,
          duration_ms: Math.max(0, this.now() - startedAt)
        })

        return null
      }

      if (verdict.verdict === 'respond') {
        return refuseWithRecordedHonesty(verdict.status as RecordedWriteFacts['gate_status'])
      }

      // Special case: `status` returns directly from the non-prompting probe
      if (request.op === 'status') {
        const statusResp: AppleMacResponseEnvelope = {
          v: 1,
          id: request.id,
          ...(request.effect_id ? { effect_id: request.effect_id } : {}),
          status: 'ok',
          result: { ...status }
        }

        return finishWith(statusResp)
      }

      const response = isWrite
        ? await this.executeWrite(request, opSpec.source!, controller, entry, context)
        : await this.executeRead(request, opSpec.source!, controller, entry)

      return finishWith(response)
    } catch {
      // Corruption or failed persistence cannot prove that a write did not run.
      return finishWith(this.makeRefusal(request, isWrite ? 'outcome_unknown' : 'unavailable'))
    } finally {
      this.inflight.delete(request.id)
    }
  }

  /**
   * Handles `apple_mac.cancel` (`{v: 1, id}`).
   * - Invalid/unknown id -> drops with `cancel_mismatch`.
   * - Read in flight -> aborts immediately so request returns `cancelled`.
   * - Pre-dispatch write -> aborts immediately so request returns `cancelled`.
   * - Dispatched write -> marks cancelled and lets write finish within `cancel_confirm_window_ms` or report `outcome_unknown`.
   */
  handleCancel(
    rawOrValue: string | Buffer | unknown,
    context: Pick<AppleMacDispatchContext, 'channelAuthenticated' | 'transport'>
  ): boolean {
    if (!context.channelAuthenticated) {
      this.emitReceipt({ drop: 'unauthenticated_channel', transport: context.transport })

      return false
    }

    let parsed: unknown

    if (typeof rawOrValue === 'string' || Buffer.isBuffer(rawOrValue)) {
      try {
        parsed = parseStrictAppleMacJson(rawOrValue)
      } catch {
        this.emitReceipt({ drop: 'malformed', transport: context.transport })

        return false
      }
    } else {
      parsed = rawOrValue
    }

    const validated = validateAppleMacCancel(parsed)

    if (!validated.ok) {
      this.emitReceipt({ drop: 'malformed', transport: context.transport })

      return false
    }

    const cancel: AppleMacCancelEnvelope = validated.value
    const inflight = this.inflight.get(cancel.id)

    if (!inflight) {
      this.emitReceipt({
        drop: 'cancel_mismatch',
        transport: context.transport,
        id: cancel.id
      })

      return false
    }

    inflight.cancelled = true
    inflight.stop.abort()

    if (inflight.kind === 'read' || !inflight.dispatched) {
      inflight.controller.abort(new Error('cancelled'))
    }

    return true
  }

  cancelAll(): void {
    for (const { id } of this.inflight.values()) {
      this.handleCancel({ v: 1, id }, { channelAuthenticated: true, transport: 'device_hub' })
    }
  }

  private async executeRead(
    request: AppleMacRequestEnvelope,
    source: AppleMacSource,
    controller: AbortController,
    entry: InflightEntry
  ): Promise<AppleMacResponseEnvelope> {
    entry.dispatched = true
    const opSpec = APPLE_MAC_OPERATIONS[request.op]
    let execResult: AppleMacBackendExecResult

    try {
      execResult = await this.options.backend.execute(request.op, request.args, {
        confirmed: false,
        signal: controller.signal
      })
    } catch {
      if (entry.cancelled || controller.signal.aborted) {
        return this.makeRefusal(request, 'cancelled')
      }

      return this.makeRefusal(request, 'unavailable')
    }

    if (entry.cancelled || controller.signal.aborted) {
      return this.makeRefusal(request, 'cancelled')
    }

    if (!execResult.ok || !execResult.result) {
      const mapped = mapLocalFailure(execResult.error ?? 'internal_error', {
        dispatchedWrite: false,
        hungJxaRead: opSpec.engine === 'pinned_jxa' && execResult.error === 'timeout'
      })

      if (mapped === 'drop') {
        return this.makeRefusal(request, 'unavailable')
      }

      if (mapped === 'needs_permission') {
        return this.makeNeedsPermission(request, source)
      }

      return this.makeRefusal(request, mapped as Exclude<AppleMacStatus, 'ok' | 'needs_permission'>)
    }

    // Recheck-before-release (`vector.release`)
    const recheckStatus = await this.readEffectiveStatus().catch(() => null)

    if (entry.cancelled) {return this.makeRefusal(request, 'cancelled')}
    if (source === 'mail' && recheckStatus?.screen_locked) {return this.makeRefusal(request, 'mac_locked')}
    if (!recheckStatus) {
      return this.makeRefusal(request, 'unavailable')
    }

    const release = evaluateRelease({
      holding: 'result',
      source,
      source_state: recheckStatus[source]
    })

    if (release.verdict === 'refuse') {
      return release.status === 'needs_permission'
        ? this.makeNeedsPermission(request, source)
        : this.makeRefusal(request, release.status)
    }

    const candidate: AppleMacResponseEnvelope = {
      v: 1,
      id: request.id,
      ...(request.effect_id ? { effect_id: request.effect_id } : {}),
      status: 'ok',
      result: execResult.result
    }

    // Enforce 64 KiB response_max_bytes + full contract validation + vector.success binding
    const encodedBytes = Buffer.byteLength(canonicalSortedJson(candidate), 'utf8')

    if (encodedBytes > APPLE_MAC_PARAMS.response_max_bytes || !validateAppleMacResponse(candidate).ok) {
      return this.makeRefusal(request, 'unavailable')
    }

    const successViolations = validateContractMessage('vector.success', { request, response: candidate })

    if (successViolations.length > 0) {
      return this.makeRefusal(request, 'unavailable')
    }

    return candidate
  }

  private async executeWrite(
    request: AppleMacRequestEnvelope,
    source: AppleMacSource,
    controller: AbortController,
    entry: InflightEntry,
    context: AppleMacDispatchContext
  ): Promise<AppleMacResponseEnvelope> {
    const effectId = request.effect_id!
    const begun = await this.options.ledger.begin({
      effect_id: effectId,
      owner_turn_id: request.owner_turn_id,
      op: request.op,
      args: request.args
    })

    if (begun.decision === 'conflict') {
      return this.makeRefusal(request, 'conflict')
    }

    if (begun.decision === 'limit_reached') {
      return this.makeRefusal(request, 'limit_reached')
    }

    if (begun.decision === 'unavailable') {
      return this.makeRefusal(request, 'unavailable')
    }

    if (begun.decision === 'outcome_unknown') {
      return this.makeRefusal(request, 'outcome_unknown')
    }

    if (begun.decision === 'replay') {
      // Recheck source switch + TCC grant before replaying stored answer!
      const recheck = await this.readEffectiveStatus().catch(() => null)

      if (entry.cancelled || !recheck || !recheck.mac_awake || (source === 'mail' && recheck.screen_locked) ||
          evaluateRelease({ holding: 'result', source, source_state: recheck[source] }).verdict !== 'proceed') {
        return this.makeRefusal(request, 'outcome_unknown')
      }

      const stored = begun.record.response

      if (!stored) {
        return this.makeRefusal(request, 'outcome_unknown')
      }

      const replayed: AppleMacResponseEnvelope = { ...stored, id: request.id }

      if (
        Buffer.byteLength(canonicalSortedJson(replayed), 'utf8') > APPLE_MAC_PARAMS.response_max_bytes ||
        replayed.effect_id !== effectId ||
        !validateAppleMacResponse(replayed).ok ||
        (replayed.status === 'needs_permission' && replayed.source !== source) ||
        (replayed.status === 'ok' && validateContractMessage('vector.success', {
          request, response: replayed, turn_dirty_at_dispatch: request.args.external_content_read_in_turn
        }).length > 0)
      ) {
        return this.makeRefusal(request, 'outcome_unknown')
      }

      return replayed
    }

    // `proceed`: record is durably `pending`. Prepare destination & evaluate OD-2.
    let destinationClass: Od2DestinationClass =
      request.op === 'mail.create_draft'
        ? 'mail_draft'
        : request.op === 'notes.create' || request.op === 'notes.append'
          ? 'non_default_notes_folder'
          : 'shared_or_synced'
    let destinationName: string = source
    let targetId: string | undefined
    let targetRevision: string | undefined
    let preparedTitle: string | undefined
    let resolvedStart: string | undefined
    let resolvedEnd: string | undefined

    if (this.options.backend.prepareWrite) {
      let prepared: AppleMacBackendPrepareResult

      try {
        prepared = await this.options.backend.prepareWrite(request.op, request.args, controller.signal)
      } catch {
        const status: AppleMacStatus = entry.cancelled || controller.signal.aborted ? 'cancelled' : 'unavailable'
        const resp = this.makeRefusal(request, status)
        await this.options.ledger.finish(effectId, 'not_saved', resp)

        return resp
      }

      if (!prepared.ok) {
        const mapped = mapLocalFailure(prepared.error ?? 'internal_error', { dispatchedWrite: false })
        const resp =
          mapped === 'needs_permission'
            ? this.makeNeedsPermission(request, source)
            : this.makeRefusal(request, (mapped === 'drop' ? 'unavailable' : mapped) as Exclude<AppleMacStatus, 'ok' | 'needs_permission'>)

        await this.options.ledger.finish(effectId, 'not_saved', resp)

        return resp
      }

      if (prepared.destination_class) {
        destinationClass = prepared.destination_class
      }

      if (prepared.destination_name) {
        destinationName = prepared.destination_name
      }

      targetId = prepared.target_id
      targetRevision = prepared.target_revision
      preparedTitle = prepared.title
      resolvedStart = prepared.resolved_start
      resolvedEnd = prepared.resolved_end
    }

    if (entry.cancelled || controller.signal.aborted) {
      const resp = this.makeRefusal(request, 'cancelled')
      await this.options.ledger.finish(effectId, 'not_saved', resp)

      return resp
    }

    const turnDirty = request.args.external_content_read_in_turn === true
    const od2 = evaluateOd2({
      op: request.op as Od2Facts['op'],
      live_owner_turn: context.liveOwnerTurn !== false,
      external_content_read_in_turn: turnDirty,
      destination_class: destinationClass
    })

    let confirmed = false

    if (od2.decision === 'confirm_required') {
      // Never prompt while screen is locked
      const lockCheck = await this.readEffectiveStatus().catch(() => null)

      if (!lockCheck || lockCheck.screen_locked) {
        const resp = this.makeRefusal(request, lockCheck ? 'mac_locked' : 'unavailable')
        await this.options.ledger.finish(effectId, 'not_saved', resp)

        return resp
      }

      if (lockCheck[source] !== 'ready' || entry.cancelled) {
        const resp = entry.cancelled ? this.makeRefusal(request, 'cancelled')
          : lockCheck[source] === 'off' ? this.makeRefusal(request, 'source_off')
          : lockCheck[source] === 'app_not_running' ? this.makeRefusal(request, 'app_unavailable')
          : this.makeNeedsPermission(request, source)
        await this.options.ledger.finish(effectId, 'not_saved', resp)

        return resp
      }

      if (!this.options.confirm) {
        const resp = this.makeRefusal(request, 'confirm_required')
        await this.options.ledger.finish(effectId, 'not_saved', resp)

        return resp
      }

      const progress: AppleMacProgressEnvelope = { v: 1, id: request.id, waiting: 'confirm' }
      await context.onProgress?.(progress)

      const preview = buildWritePreview(request, {
        destinationClass,
        destinationName,
        reason: od2.reason,
        targetId,
        targetRevision,
        resolvedStart,
        resolvedEnd,
        preparedTitle
      })

      let outcome: AppleMacConfirmOutcome

      try {
        outcome = await this.options.confirm(preview, {
          timeoutMs: APPLE_MAC_PARAMS.prompt_window_ms,
          signal: controller.signal
        })
      } catch {
        outcome = entry.cancelled || controller.signal.aborted ? 'cancelled' : 'timeout'
      }

      if (entry.cancelled || controller.signal.aborted || outcome === 'cancelled') {
        const resp = this.makeRefusal(request, 'cancelled')
        await this.options.ledger.finish(effectId, 'not_saved', resp)

        return resp
      }

      if (outcome !== 'approved') {
        const resp = this.makeRefusal(request, 'confirm_required')
        await this.options.ledger.finish(effectId, 'not_saved', resp)

        return resp
      }

      confirmed = true
    }

    // Recheck source switch + TCC grant + screen_locked immediately before save (`vector.release`)
    const preSaveStatus = await this.readEffectiveStatus().catch(() => null)

    if (!preSaveStatus) {
      const resp = this.makeRefusal(request, 'unavailable')
      await this.options.ledger.finish(effectId, 'not_saved', resp)

      return resp
    }

    if (entry.cancelled || controller.signal.aborted || !preSaveStatus.mac_awake) {
      const resp = this.makeRefusal(request, entry.cancelled ? 'cancelled' : 'mac_offline')
      await this.options.ledger.finish(effectId, 'not_saved', resp)

      return resp
    }

    if ((confirmed || source === 'mail') && preSaveStatus.screen_locked) {
      const resp = this.makeRefusal(request, 'mac_locked')
      await this.options.ledger.finish(effectId, 'not_saved', resp)

      return resp
    }

    const saveRelease = evaluateRelease({
      holding: 'save',
      source,
      source_state: preSaveStatus[source]
    })

    if (saveRelease.verdict === 'refuse') {
      const resp =
        saveRelease.status === 'needs_permission'
          ? this.makeNeedsPermission(request, source)
          : this.makeRefusal(request, saveRelease.status)

      await this.options.ledger.finish(effectId, 'not_saved', resp)

      return resp
    }

    // Dispatch save: from this point on, any uncertainty MUST yield `outcome_unknown`!
    entry.dispatched = true
    let execResult: AppleMacBackendExecResult

    try {
      const execPromise = this.options.backend.execute(request.op, request.args, {
        confirmed,
        expectedRevision: targetRevision,
        signal: controller.signal
      })

      execResult = await raceWithCancelWindow(execPromise, entry.stop.signal)
    } catch (error) {
      const isJxaTimeout = error instanceof Error && error.message === 'jxa_timeout_after_write'
      await this.options.ledger.finish(effectId, isJxaTimeout ? 'jxa_timeout_after_write' : 'save_threw')

      return this.makeRefusal(request, 'outcome_unknown')
    }

    if (!execResult.ok || !execResult.result) {
      if (execResult.not_saved === true && !execResult.jxa_timeout_after_write) {
        const mapped = mapLocalFailure(execResult.error ?? 'internal_error', { dispatchedWrite: false })
        const resp =
          mapped === 'needs_permission'
            ? this.makeNeedsPermission(request, source)
            : this.makeRefusal(request, (mapped === 'drop' ? 'unavailable' : mapped) as Exclude<AppleMacStatus, 'ok' | 'needs_permission'>)

        await this.options.ledger.finish(effectId, 'not_saved', resp)

        return resp
      }

      await this.options.ledger.finish(
        effectId,
        execResult.jxa_timeout_after_write ? 'jxa_timeout_after_write' : 'save_threw'
      )

      return this.makeRefusal(request, 'outcome_unknown')
    }

    // Build response and recheck grants + response_max_bytes + vector.success before releasing echo!
    const candidate: AppleMacResponseEnvelope = {
      v: 1,
      id: request.id,
      effect_id: effectId,
      status: 'ok',
      result: execResult.result
    }

    const postSaveStatus = await this.readEffectiveStatus().catch(() => null)
    const releaseOk =
      postSaveStatus !== null && postSaveStatus.mac_awake &&
      !(source === 'mail' && postSaveStatus.screen_locked) &&
      evaluateRelease({ holding: 'result', source, source_state: postSaveStatus[source] }).verdict === 'proceed'

    const encodedBytes = Buffer.byteLength(canonicalSortedJson(candidate), 'utf8')
    const validResponse =
      encodedBytes <= APPLE_MAC_PARAMS.response_max_bytes &&
      candidate.result.confirmed === confirmed &&
      validateAppleMacResponse(candidate).ok &&
      validateContractMessage('vector.success', {
        request,
        response: candidate,
        turn_dirty_at_dispatch: turnDirty
      }).length === 0

    if (!releaseOk || !validResponse) {
      await this.options.ledger.finish(effectId, 'save_threw')

      return this.makeRefusal(request, 'outcome_unknown')
    }

    await this.options.ledger.finish(effectId, 'saved', candidate)

    return candidate
  }
}

function buildWritePreview(
  request: AppleMacRequestEnvelope,
  meta: {
    readonly destinationClass: Od2DestinationClass
    readonly destinationName: string
    readonly reason: AppleMacWritePreview['reason']
    readonly targetId?: string
    readonly targetRevision?: string
    readonly resolvedStart?: string
    readonly resolvedEnd?: string
    readonly preparedTitle?: string
  }
): AppleMacWritePreview {
  const args = request.args
  return {
    effect_id: request.effect_id!,
    op: request.op,
    destination_class: meta.destinationClass,
    destination_name: meta.destinationName,
    reason: meta.reason,
    ...(meta.targetId ? { target_id: meta.targetId } : typeof args.id === 'string' ? { target_id: args.id } : {}),
    ...(meta.targetRevision ? { target_revision: meta.targetRevision } : {}),
    ...(typeof args.title === 'string' ? { title: args.title } : meta.preparedTitle ? { title: meta.preparedTitle } : {}),
    ...(typeof args.subject === 'string' ? { subject: args.subject } : {}),
    ...(Array.isArray(args.to) ? { to: args.to.filter((v): v is string => typeof v === 'string') } : {}),
    ...(Array.isArray(args.cc) ? { cc: args.cc.filter((v): v is string => typeof v === 'string') } : {}),
    ...(typeof args.start === 'string' ? { start: args.start } : {}),
    ...(typeof args.end === 'string' ? { end: args.end } : {}),
    ...(typeof args.due === 'string' ? { due: args.due } : {}),
    original_title: meta.preparedTitle,
    values: {
      ...(meta.resolvedStart ? { start: meta.resolvedStart } : {}),
      ...(meta.resolvedEnd ? { end: meta.resolvedEnd } : {}),
      ...structuredClone(args)
    }
  }
}

function raceWithCancelWindow<T>(promise: Promise<T>, stop: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onStop = () => {
      timer = setTimeout(() => reject(new Error('cancel_window_expired')), APPLE_MAC_PARAMS.cancel_confirm_window_ms)
      timer.unref?.()
    }

    if (stop.aborted) {onStop()} else {stop.addEventListener('abort', onStop, { once: true })}

    void promise.then(resolve, reject).finally(() => {
      stop.removeEventListener('abort', onStop)
      clearTimeout(timer)
    })
  })
}

export function allAppleMacSettingsUrls(): Readonly<Record<AppleMacSource, string>> {
  return { ...APPLE_MAC_SETTINGS_URLS }
}

export function defaultClosedStatus(): AppleMacNativeStatus {
  const sources = Object.fromEntries(APPLE_MAC_SOURCES.map(source => [source, 'off'])) as Record<
    AppleMacSource,
    'off'
  >

  return {
    ...sources,
    mac_awake: true,
    screen_locked: false
  }
}
