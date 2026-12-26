import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { AGENT_SOURCE_GATE_KEYS, type AgentSourceGate, type AgentSourceGates, type AgentSourceGateSnapshot } from '../../../../packages/device-protocol/agent-source-gates'
import { MATRIX_SOURCE_SERVICE_UPDATE_REQUIRED } from '../../shared/matrix-agent-sources'
import { strictWireObject } from '../../shared/strict-wire-object'

import { MatrixSourceGateError, type MatrixSourceGateScope, RETRY_MS } from './source-gates'

export interface SourceGateWriteV2 {
  profile: 'atum.agent-source-gates/2'
  requestId: string
  expectedRevision: number
  mode: 'narrow' | 'set'
  mergeId?: string
  gates: AgentSourceGates
}

export interface SourceGateNarrowingDevice {
  deviceId: string | null
  deviceServiceId: string | null
  deviceName: string | null
  narrowedAt: number
}
export interface SourceGateSnapshotV2 extends AgentSourceGateSnapshot {
  authority?: 'legacy' | 'account'
  narrowingDevices?: Record<AgentSourceGate, SourceGateNarrowingDevice[]>
}

const GatesShape = Object.fromEntries(AGENT_SOURCE_GATE_KEYS.map(key => [key, z.boolean()])) as Record<AgentSourceGate, z.ZodBoolean>
const GatesSchema = strictWireObject(GatesShape)

const NarrowingDeviceSchema = strictWireObject({
  deviceId: z.string().regex(/^[!-~]{1,255}$/u).nullable(),
  deviceServiceId: z.string().regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u).nullable(),
  deviceName: z.string().min(1).max(64).refine(
    name => !Array.from(name).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  ).nullable(),
  narrowedAt: z.int().min(0)
})

const NarrowingDevicesShape = Object.fromEntries(
  AGENT_SOURCE_GATE_KEYS.map(key => [key, z.array(NarrowingDeviceSchema).max(64)])
) as Record<AgentSourceGate, z.ZodArray<typeof NarrowingDeviceSchema>>
const NarrowingDevicesSchema = strictWireObject(NarrowingDevicesShape)

const SourceGateSnapshotV2Schema = z.union([
  strictWireObject({
    profile: z.enum(['atum.agent-source-gates/1', 'atum.agent-source-gates/2']),
    revision: z.int().min(0),
    gates: GatesSchema
  }).transform((row): SourceGateSnapshotV2 => ({
    profile: 'atum.agent-source-gates/1',
    revision: row.revision,
    gates: { ...row.gates } as AgentSourceGates
  })),
  strictWireObject({
    profile: z.literal('atum.agent-source-gates/2'),
    revision: z.int().min(0),
    gates: GatesSchema,
    authority: z.enum(['legacy', 'account']),
    narrowingDevices: NarrowingDevicesSchema
  }).transform((row): SourceGateSnapshotV2 => ({
    profile: 'atum.agent-source-gates/1',
    revision: row.revision,
    gates: { ...row.gates } as AgentSourceGates,
    authority: row.authority,
    narrowingDevices: row.narrowingDevices as Record<AgentSourceGate, SourceGateNarrowingDevice[]>
  }))
])

export function parseSourceGateSnapshotV2(value: unknown): SourceGateSnapshotV2 {
  const parsed = SourceGateSnapshotV2Schema.safeParse(value)

  if (!parsed.success) { throw new Error('source_gates_invalid') }

  return parsed.data
}

interface Dependencies {
  scope(): MatrixSourceGateScope | null
  gates(): AgentSourceGates
  /** Automatic import waits for defaults or a saved choice for this account. */
  hasLocalConsent?(): boolean
  assistants(signal: AbortSignal): Promise<string[]>
  read(id: string, signal: AbortSignal): Promise<SourceGateSnapshotV2>
  write(id: string, input: SourceGateWriteV2, signal: AbortSignal): Promise<AgentSourceGateSnapshot>
  seed?(): { mergeId: string; gates: AgentSourceGates }
  merged(): boolean
  markMerged(): void
  recordOverridden?(gates: AgentSourceGate[]): void
  /** Closes native policy and durably queues the new OFF before returning. */
  off(gate: AgentSourceGate): void
  pending(): AgentSourceGate[]
  clearPending(gates: AgentSourceGate[]): void
  apply(gates: AgentSourceGates): void
  changed?(): void
}

interface RosterSourceGateTarget {
  scope: MatrixSourceGateScope
  id?: string
}

/** Reads platform authority, with durable new OFF choices taking precedence until synced. */
export class MatrixAccountSourceGates {
  private generation = 0
  private mutations = 0
  private retry?: ReturnType<typeof setTimeout>
  private retryAttempt = 0
  private active?: AbortController
  private work?: Promise<void>
  private provenance?: { scope: MatrixSourceGateScope; snapshot: SourceGateSnapshotV2 }
  heldOff(gate: AgentSourceGate): string[] {
    const held = this.provenance, scope = this.deps.scope()

    if (!held || !scope || held.scope.accountKey !== scope.accountKey || held.scope.generation !== scope.generation ||
      this.deps.gates()[gate] || held.snapshot.authority !== 'account') {return []}

    // Empty name represents a confirmed anonymous legacy writer; never expose raw IDs or invent a name.
    return [...new Set((held.snapshot.narrowingDevices?.[gate] ?? []).map(device => device.deviceName ?? ''))]
  }
  private remember(snapshot: SourceGateSnapshotV2, scope: MatrixSourceGateScope): boolean {
    const old = this.provenance

    const changed = !old || old.scope.accountKey !== scope.accountKey || old.scope.generation !== scope.generation ||
      JSON.stringify(old.snapshot) !== JSON.stringify(snapshot)

    this.provenance = { scope: { ...scope }, snapshot }

    return changed
  }
  constructor(private readonly deps: Dependencies) {}
  stop(): void {
    this.provenance = undefined
    clearTimeout(this.retry)
    this.retry = undefined
    this.retryAttempt = 0
    this.generation++
    this.active?.abort()
    this.work = undefined
  }
  async refreshRead(): Promise<void> {
    if (this.mutations) {return}
    this.reconcile()
    await this.work
  }
  reconcile(target?: RosterSourceGateTarget): void {
    if (this.work || this.mutations || this.retry || this.deps.hasLocalConsent?.() === false) {return}

    const abort = new AbortController()
    this.active = abort

    const work = this.refresh(abort.signal, ++this.generation, target).then(() => {}).catch(() => {}).finally(() => {
      if (this.work === work) {this.work = undefined; this.retryPending()}
    })

    this.work = work
  }
  private retryPending(): void {
    if (!this.deps.pending().length) {this.retryAttempt = 0;

 return}

    const scope = this.deps.scope()

    if (!scope) {return}
    this.retry = setTimeout(() => {
      this.retry = undefined
      const current = this.deps.scope()

      if (current?.accountKey === scope.accountKey && current.generation === scope.generation) {this.reconcile()}
    }, RETRY_MS[Math.min(this.retryAttempt++, RETRY_MS.length - 1)])
    this.retry.unref?.()
  }

  private async refresh(signal: AbortSignal, generation: number, target?: RosterSourceGateTarget) {
    const scope = this.deps.scope()

    if (!scope) {throw new Error('source_gates_unavailable')}

    const current = () => {
      signal.throwIfAborted()

      if (generation !== this.generation) {throw new Error('source_gates_superseded')}
      const next = this.deps.scope()

      if (!next || next.accountKey !== scope.accountKey || next.generation !== scope.generation) {throw new Error('source_gates_stale')}
    }

    const local = this.deps.gates()

    const id = target?.scope.accountKey === scope.accountKey && target.scope.generation === scope.generation
      ? target.id
      : (await this.deps.assistants(signal))[0]

    current()

    if (!id) {return undefined}
    let snapshot = await this.deps.read(id, signal)
    let wrote = false
    current()

    // Pre-0427 Shell may ignore the profile header. Never spin v2 merge writes at it.
    if (!snapshot.authority) {
      throw new Error(`${MATRIX_SOURCE_SERVICE_UPDATE_REQUIRED}: Atum needs a service update before these settings can sync. Your off choices stay private.`)
    }

    if (!this.deps.merged()) {
      const seed = this.deps.seed?.() ?? { mergeId: randomUUID(), gates: local }

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          snapshot = await this.deps.write(id, { profile: 'atum.agent-source-gates/2', requestId: randomUUID(),
            expectedRevision: snapshot.revision, mode: 'narrow', mergeId: seed.mergeId, gates: seed.gates }, signal)
          current()
          wrote = true
          // A 200 is a final receipt, including Settings-wins takeover and replay.
          // Persist notice evidence before marking done or applying any widened gate.
          this.deps.recordOverridden?.(AGENT_SOURCE_GATE_KEYS.filter(key => !seed.gates[key] && snapshot.gates[key] && !this.deps.pending().includes(key)))
          this.deps.markMerged()

          break
        } catch (error) {
          current()

          if (!(error instanceof MatrixSourceGateError) || error.code !== 'conflict' || attempt === 1) {throw error}
          snapshot = await this.deps.read(id, signal)
        }
      }
    }

    // New explicit OFF choices are not upgrade imports. Flush them without mergeId
    // BEFORE applying a server map, even when the import's 200 retained account ON.
    const pending = this.deps.pending()

    if (pending.length) {
      const gates = { ...snapshot.gates }

      for (const gate of pending) {gates[gate] = false}
      snapshot = await this.deps.write(id, { profile: 'atum.agent-source-gates/2', requestId: randomUUID(),
        expectedRevision: snapshot.revision, mode: 'narrow', gates }, signal)
      current()
      wrote = true

      if (pending.some(gate => snapshot.gates[gate])) {throw new Error('source_gates_pending_narrow')}
      this.deps.clearPending(pending)
    }

    if (wrote) {
      snapshot = await this.deps.read(id, signal)
      current()

      if (pending.some(gate => snapshot.gates[gate])) {throw new Error('source_gates_pending_narrow')}
    }

    current()
    const changed = this.remember(snapshot, scope)
    this.deps.apply(snapshot.gates)

    if (changed) {this.deps.changed?.()}

    return { id, snapshot, current }
  }
  async set(gate: AgentSourceGate | AgentSourceGate[], enabled: boolean): Promise<void> {
    this.mutations++

    try {
      await this.setChoice(gate, enabled)
    } finally {
      this.mutations--

      if (!this.mutations && this.deps.pending().length) {this.reconcile()}
    }
  }
  private async setChoice(gate: AgentSourceGate | AgentSourceGate[], enabled: boolean): Promise<void> {
    if (Array.isArray(gate) && !enabled) {throw new Error('source_gates_invalid')}
    this.stop()

    if (!enabled && !Array.isArray(gate)) {
      this.deps.off(gate)
      this.deps.changed?.()
      this.reconcile()

      return
    }

    const abort = new AbortController()
    this.active = abort
    const choices = Array.isArray(gate) ? gate : [gate]
    const state = await this.refresh(abort.signal, ++this.generation)

    const gates = { ...(state?.snapshot.gates ?? this.deps.gates()) }
    for (const choice of choices) {gates[choice] = true}

    if (!state) {
      // First run without an assistant: retain the local choices for later import.
      this.deps.clearPending(choices)
      this.deps.apply(gates)
      this.deps.changed?.()

      return
    }

    await this.deps.write(state.id, { profile: 'atum.agent-source-gates/2', requestId: randomUUID(),
      expectedRevision: state.snapshot.revision, mode: 'set', gates }, abort.signal)

    state.current()
    const result = await this.deps.read(state.id, abort.signal)
    state.current()
    const scope = this.deps.scope()

    if (!scope) {throw new Error('source_gates_stale')}
    this.remember(result, scope)
    this.deps.apply(result.gates)
    this.deps.changed?.()

    if (!Array.isArray(gate) && !result.gates[gate]) {throw new Error('source_gates_set_refused')}
  }
}
