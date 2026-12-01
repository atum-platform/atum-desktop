import { map } from 'nanostores'

/** One composer box: the signed-in account, the room, and the thread (none for the room's own box). */
export interface ComposerPlace {
  accountKey: string
  roomId: string
  threadRootId?: string
}

/**
 * Words a flow took over from a composer and could not deliver (a `/msg` whose conversation did not open, or whose
 * send failed), keyed by the box that should hold them again: account, room and thread. Another account signed in to
 * the same room, or the room's main box when the words came from a thread, never takes them. The box takes them back
 * the next time it is on screen, after anything already in it. Kept in memory for the life of the window.
 */
export const $composerRestore = map<Record<string, string | undefined>>({})

export const composerRestoreKey = ({ accountKey, roomId, threadRootId }: ComposerPlace): string =>
  `${accountKey}\n${roomId}\n${threadRootId ?? ''}`

export function restoreComposerText(place: ComposerPlace, text: string): void {
  if (!text.trim()) {return}

  const key = composerRestoreKey(place)
  const held = $composerRestore.get()[key]
  $composerRestore.setKey(key, held ? `${held}\n${text}` : text)
}

/** The words waiting for this box, once: taking them removes them. */
export function takeComposerRestore(place: ComposerPlace): string | undefined {
  const key = composerRestoreKey(place)
  const text = $composerRestore.get()[key]

  if (text !== undefined) {$composerRestore.setKey(key, undefined)}

  return text
}
