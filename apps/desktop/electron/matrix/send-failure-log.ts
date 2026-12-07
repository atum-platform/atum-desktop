import { parseMatrixSendDiagnostic } from '../../shared/matrix-send-failure'

import { matrixRoomLogHash } from './undecryptable-log'

/** The kind of SDK host a line is about; never an agent's or an app's own name. */
function hostKind(role: string): 'human' | 'agent' | 'app' {
  return role === 'human' ? 'human' : role.startsWith('app:') ? 'app' : 'agent'
}

/**
 * Format one privacy-safe send/resend diagnostic line for `main.log`.
 * The room ID is hashed; no message text, room name, user ID, URL, token, or
 * raw error string ever crosses this formatter.
 */
export function formatMatrixSendDiagnostic(
  role: string,
  value: unknown
): { level: 'info' | 'warn'; line: string } | undefined {
  const parsed = parseMatrixSendDiagnostic(value)

  if (!parsed) {
    return undefined
  }

  const level = parsed.outcome.startsWith('recovered_') ? 'info' : 'warn'

  const line =
    `[Matrix] send diagnostic host=${hostKind(role)} room=${matrixRoomLogHash(parsed.roomId)}` +
    ` op=${parsed.operation} phase=${parsed.phase} outcome=${parsed.outcome}` +
    ` kind=${parsed.errorKind} http=${parsed.httpStatus ?? 'none'} errcode=${parsed.errcode ?? 'none'}` +
    ` attempts=${parsed.attempts} elapsedMs=${parsed.elapsedMs} status=${parsed.eventStatus} code=${parsed.code}`

  return { level, line }
}
