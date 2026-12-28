/**
 * Zero-Zod input validators and wire types for assistant reachability (`matrix-assistant-reach.ts`).
 * Used directly by Electron preload so the preload bundle does not pull Zod.
 */

export interface AssistantReachUnblockInput {
  assistantId: string
  visitorMxid: string
  unblockAllAssistants?: boolean
}

/** `POST /public-agents/start` input: only the contact (a person, never oneself, an assistant or an app). */
export interface ContactAssistantStartInput {
  ownerMxid: string
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MXID_RE = /^@[^\s,]{1,255}:[^\s,]{1,255}$/
const BOT_MXID_RE = /^@(?:agent|app)-/i
const utf8Encoder = new TextEncoder()

const UNBLOCK_ALLOWED_KEYS = new Set(['assistantId', 'visitorMxid', 'unblockAllAssistants'])
const START_ALLOWED_KEYS = new Set(['ownerMxid'])

function isStrictPlainRecord(value: unknown, allowedKeys: ReadonlySet<string>): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      return false
    }
  }

  return true
}

export function isValidAssistantReachAssistantId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/** A person's MXID (never an assistant or app, never the owner). */
export function isValidAssistantReachVisitorMxid(value: unknown, ownerMxid?: string): value is string {
  return (
    typeof value === 'string' &&
    utf8Encoder.encode(value).length <= 255 &&
    MXID_RE.test(value) &&
    !BOT_MXID_RE.test(value) &&
    (ownerMxid === undefined || value !== ownerMxid)
  )
}

/** Platform #1229 unblock input: strict allowed keys only (`assistantId`, `visitorMxid`, optional boolean `unblockAllAssistants`). */
export function parseAssistantReachUnblockInput(
  value: unknown,
  ownerMxid?: string
): AssistantReachUnblockInput | null {
  if (!isStrictPlainRecord(value, UNBLOCK_ALLOWED_KEYS)) {
    return null
  }

  if (!isValidAssistantReachAssistantId(value.assistantId) || !isValidAssistantReachVisitorMxid(value.visitorMxid, ownerMxid)) {
    return null
  }

  const unblockAll = value.unblockAllAssistants

  if (unblockAll !== undefined && typeof unblockAll !== 'boolean') {
    return null
  }

  return {
    assistantId: value.assistantId,
    visitorMxid: value.visitorMxid,
    ...(typeof unblockAll === 'boolean' ? { unblockAllAssistants: unblockAll } : {})
  }
}

/** `{ownerMxid}` and nothing else; a person who is not the caller (Shell's own `isHumanMxid` plus self). */
export function parseContactAssistantStartInput(value: unknown, callerMxid?: string): ContactAssistantStartInput | null {
  if (!isStrictPlainRecord(value, START_ALLOWED_KEYS)) {
    return null
  }

  if (!isValidAssistantReachVisitorMxid(value.ownerMxid, callerMxid)) {
    return null
  }

  return { ownerMxid: value.ownerMxid }
}
