import type { MatrixMessage } from '../../shared/matrix'

export const NATIVE_APPROVE_KEY = '✅'
export const NATIVE_DENY_KEY = '❌'
const DENY_KEYS = new Set(['❌', '❎'])
export type MatrixNativeApprovalState = 'waiting' | 'approved' | 'denied' | 'closed'

export interface MatrixNativeApproval {
  command: string
  /** Hermes's own words for why it asks, when it gave them. */
  reason?: string
  state: MatrixNativeApprovalState
}

/**
 * The approval this message is, or null. Language-free markers only: the gateway's typed commands
 * (never translated), one fenced block, and the answers its own sender seeded.
 */
export function matrixNativeApproval(message: MatrixMessage): MatrixNativeApproval | null {
  if (message.own || message.redacted || message.attachment || !message.id.startsWith('$')) {
    return null
  }

  const body = message.body

  if (!body.includes('`!approve') || !body.includes('`!deny`')) {
    return null
  }

  const fence = /```[^\n]*\n([\s\S]*?)\n?```[^\S\n]*\n?([^\n]*)/u.exec(body)
  const command = fence?.[1]?.trim()

  if (!command) {
    return null
  }

  const reasonLine = fence?.[2]?.trim() ?? ''
  const split = reasonLine.indexOf(': ')
  const reason = (split > 0 ? reasonLine.slice(split + 2) : reasonLine).trim()
  const reactions = message.reactions ?? []
  const own = (keys: (key: string) => boolean) => reactions.some(each => each.own && keys(each.key))
  const seeded = reactions.some(each => each.key === NATIVE_APPROVE_KEY && each.senders.includes(message.sender))

  const state: MatrixNativeApprovalState = own(key => key === NATIVE_APPROVE_KEY)
    ? 'approved'
    : own(key => DENY_KEYS.has(key))
      ? 'denied'
      : seeded
        ? 'waiting'
        : 'closed'

  return { command, ...(reason ? { reason } : {}), state }
}
