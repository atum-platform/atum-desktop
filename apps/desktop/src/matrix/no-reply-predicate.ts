import type { MatrixMessage } from '../../shared/matrix'

export function matrixAgentReplyKind(m: MatrixMessage): 'answer' | 'notice' | undefined {
  if (m.own || m.pending || m.failed || m.redacted || m.decryptionFailed) {
    return undefined
  }

  if (m.notice) {
    return !m.progress && (m.replyTo || m.turn) ? 'notice' : undefined
  }

  return m.interim ? undefined : 'answer'
}

export function matrixUnansweredOwnerMessage(
  messages: readonly MatrixMessage[],
  agentUserIds: ReadonlySet<string>,
  ignoredEventIds?: ReadonlySet<string>
): MatrixMessage | null {
  let unanswered: MatrixMessage[] = []

  for (const m of messages) {
    if (m.own) {
      if (!m.pending && !m.failed && !m.redacted && !m.notice && !ignoredEventIds?.has(m.id)) {
        unanswered.push(m)
      }
    } else if (agentUserIds.has(m.sender)) {
      const kind = matrixAgentReplyKind(m)

      if (kind === 'answer') {
        unanswered = []
      } else if (kind === 'notice') {
        unanswered = unanswered.filter(o => !(m.replyTo && o.id === m.replyTo) && !(m.turn && o.turn === m.turn))
      }
    }
  }

  return unanswered[0] ?? null
}
