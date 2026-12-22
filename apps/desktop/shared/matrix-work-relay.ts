/** Plans available to the cloud relay. Copilot and Kiro are interactive Work only. */
export const WORK_RELAY_PLANS = ['codex', 'claude', 'antigravity', 'opencode-go'] as const
export type WorkRelayPlan = (typeof WORK_RELAY_PLANS)[number]
export const WORK_RELAY_PROVIDER = {
  codex: { picker: 'openai-codex', notice: 'chatgpt' },
  claude: { picker: 'claude-plan', notice: 'claude' },
  antigravity: { picker: 'antigravity', notice: 'antigravity' },
  'opencode-go': { picker: 'opencode-go', notice: 'opencode_go' }
} as const

export function workRelayNoticePlan(notice: string | undefined): WorkRelayPlan | undefined {
  return WORK_RELAY_PLANS.find(plan => WORK_RELAY_PROVIDER[plan].notice === notice)
}

/** Pending relay selection waiting for explicit user consent before `work_selection_set` runs. */
export interface WorkRelayPendingSelection {
  principal: string
  plan: WorkRelayPlan
  model: string
  effort?: WorkRelayEffort
}

/** `status.selection`: the agent's revisioned model selection. Null when the agent is on an Atum model. */
export interface WorkRelaySelection {
  provider: 'atum-work'
  plan: WorkRelayPlan
  model: string
  /**
   * How hard the plan model thinks, when the platform keeps a level for plan selections. Absent is
   * the model's own default. Only set once the read advertises levels (`WorkAgentPlans.efforts`).
   */
  effort?: WorkRelayEffort
  /** An explicitly selected Mac, when the platform has one. */
  deviceServiceId?: string
  revision: number
  /**
   * Present when account-level Work consent is off, paused for this plan, or could not be
   * confirmed (never silently swallowed or auto-granted behind the user's back).
   */
  needsConsent?: true
  /** Why consent is still needed before/after selecting this model, when `needsConsent` is true. */
  consentProblem?: 'revoked' | 'plan_paused' | 'unavailable'
  /**
   * Present when the selection RPC was NOT saved yet because consent must be granted first
   * (e.g., `opencode-go` or unconsented/paused account consent). After explicit consent, call
   * `completePendingRelaySelection` (or `selectRelay`) with these fields to save it.
   */
  pendingSelection?: WorkRelayPendingSelection
}

/** Native options the Work relay can carry when advertised by a model. */
export const WORK_RELAY_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'ultrathink'] as const
export type WorkRelayEffort = (typeof WORK_RELAY_EFFORTS)[number]

export interface WorkPlanModel {
  id: string
  displayName: string
  /** Native levels this model takes on the reporting device, limited to the relay contract. */
  efforts?: readonly WorkRelayEffort[]
  defaultEffort?: WorkRelayEffort
}

/**
 * T3's machine kinds (packages/contracts EnvironmentMachineKind), as the picker draws them. A Mac's
 * kind comes from its owner-visible model name ("MacBook Air" is a laptop, "Mac mini" a mini).
 */
export type WorkRelayMachineKind = 'laptop' | 'mac-mini' | 'mac-studio' | 'desktop'

export type WorkRelayLivenessState = 'online' | 'degraded' | 'sleeping' | 'offline'
export type WorkRelayLivenessSource = 'heartbeat' | 'legacy_fact'

/**
 * One of the owner's Macs that reports a plan (`work_subscription_read` facts): the plan answers
 * through any of them that is online. Only non-secret identity and state cross to the window.
 */
export interface WorkRelayMachine {
  /** The Mac's device service id. */
  id: string
  /** Its owner-visible name ("MacBook Air"); the model, never the Computer Name. */
  name: string
  kind: WorkRelayMachineKind
  /** The plan is signed in there and the Mac reported recently. */
  online: boolean
  /** Server-derived liveness classification (`0606_work_liveness_and_bootstrap`), when reported. */
  liveness?: WorkRelayLivenessState
  /** Whether liveness came from a 30 s heartbeat or a legacy 90 m plan fact. */
  livenessSource?: WorkRelayLivenessSource
  /** Server-stamped epoch ms of the last heartbeat, when `livenessSource === 'heartbeat'`. */
  lastHeartbeatAt?: number
  /** The plan models that Mac lists, when it reported them; absent means every model of the plan. */
  models?: readonly string[]
  /** This is the Mac the window runs on (main compares the fact's id with its own device service id). */
  thisMac?: true
  /** Its place in the owner's saved Mac order, from 1. Absent when it has none or the order could not be read. */
  priorityRank?: number
}

/** The kind of Mac a model name names; an unknown name reads as a desktop, T3's generic machine. */
export function workRelayMachineKind(name: string | undefined): WorkRelayMachineKind {
  if (!name) {return 'desktop'}

  if (/\bMacBook\b/iu.test(name)) {return 'laptop'}

  if (/\bMac\s?mini\b/iu.test(name)) {return 'mac-mini'}

  if (/\bMac\s?(?:Studio|Pro)\b/iu.test(name)) {return 'mac-studio'}

  return 'desktop'
}

export type WorkRelayPhase = 'admitted' | 'running' | 'held' | 'answered' | 'stopped' | 'failed' | 'empty' | 'cut'
export type WorkRelayHold = 'waiting_for_mac' | 'approval' | 'question' | 'question_invalid' | 'plan_limit' | 'stop_pending'

export interface WorkRelayApprovalTarget {
  threadId: string
  runId: string
}

/** `status.openOperation`: the one open relay operation of this conversation, if any. */
export interface WorkRelayOperation {
  requestId: string
  plan?: WorkRelayPlan
  eventId: string
  roomId: string
  resetEpoch: number
  phase: WorkRelayPhase
  forwarded: boolean
  threadId: string
  runId?: string
  hold?: WorkRelayHold
  stopOwed: boolean
}

/** `status.limits[]`. `unknown` is neither exhausted nor unlimited. Times are ms since the epoch. */
export interface WorkRelayLimit {
  plan: WorkRelayPlan
  state: 'available' | 'exhausted' | 'unknown'
  observedAt: number
  resetsAt?: number
  usedPercent?: number
}

/** The receipt classes of 1.3. Only the fields the screens read are kept. */
export type WorkRelayReceipt =
  | { class: 'closed' }
  | { class: 'none' }
  | { class: 'pending'; operation: WorkRelayOperation }
  | { class: 'accepted'; operation: WorkRelayOperation }
  | { class: 'refused'; receipt: 'refused' | 'rejected' | 'void'; reason: string }
  | { class: 'ambiguous'; forwarded: boolean; reason: string }
  | { class: 'revoked'; stopConfirmed: boolean }
  | { class: 'completed'; answer: { finishedAt: number } }
  | { class: 'terminal'; receipt: 'empty' | 'failed' | 'stopped' | 'cut'; finishedAt: number; stopConfirmed: boolean; reason?: string }

/**
 * Why the Atum model answered a turn the owner meant for the plan, before anything was sent (O4). The cloud knows the reason (a
 * failed preflight has no receipt), so it travels with the reply's presentation notice. See `workRelayFallbackReason` for the
 * codes it may arrive as.
 */
export type WorkRelayFallbackReason = 'mac_off' | 'mac_slow' | 'consent_off' | 'switch_off' | 'limit' | 'other'

/**
 * The one line a turn shows, and where. `message`: under the owner's own message (held, stopped, or ended with no answer). `reply`: under
 * the answer (the Atum fallback, a late answer). `none`: answered on the plan, or nothing to say.
 */
export type WorkRelayTurnChrome =
  | { kind: 'none' }
  | { kind: 'fallback'; at: 'reply'; reason: WorkRelayFallbackReason }
  | { kind: 'waiting'; at: 'message'; action: 'stop'; waitingForAnswer?: true; invalidAnswer?: true }
  | { kind: 'needs_ok'; at: 'message'; action: 'open_work' | 'stop'; target?: WorkRelayApprovalTarget }
  | { kind: 'limit'; at: 'message'; action: 'stop'; resetsAt?: number }
  | { kind: 'stopping'; at: 'message' }
  | { kind: 'stopped'; at: 'message' }
  | { kind: 'queued'; at: 'message' }
  | { kind: 'late'; at: 'reply'; finishedAt: number }
  | { kind: 'empty'; at: 'message' }
  | { kind: 'failed'; at: 'message' }
