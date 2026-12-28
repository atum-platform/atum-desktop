import type { MatrixSnapshot } from '../../shared/matrix'

/**
 * The account can make another assistant: main read a roster from a platform that makes several
 * per person (`snapshot.agentCreation`). Not whether this Mac holds the primary's own Matrix
 * login (`snapshot.assistant`), which a cloud-only primary never does, and never the Proton
 * balance: a hire that is short offers a top-up in the sheet (owner, 2026-11-27).
 */
export function matrixCanCreateAssistant(snapshot: Pick<MatrixSnapshot, 'agentCreation' | 'identity'>): boolean {
  return Boolean(snapshot.identity && snapshot.agentCreation)
}

/** Which of the roster's creation dialogs is open. One at a time: each hands over to the next. */
export type MatrixRosterCreation =
  | { kind: 'start' }
  | { kind: 'friend'; query?: string }
  | { kind: 'group' }
  | { kind: 'assistant' }
