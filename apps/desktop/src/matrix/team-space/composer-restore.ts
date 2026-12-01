import { map } from 'nanostores'

/**
 * Words a flow took out of a composer and could not deliver (`/msg` whose conversation did not open, or whose send
 * failed), keyed by the room whose box should hold them again. The room's composer takes them back the next time it
 * is on screen, after anything already in its box. Kept in memory for the life of the window.
 */
export const $composerRestore = map<Record<string, string | undefined>>({})

export function restoreComposerText(roomId: string, text: string): void {
  if (!text.trim()) {return}

  const held = $composerRestore.get()[roomId]
  $composerRestore.setKey(roomId, held ? `${held}\n${text}` : text)
}

/** The words waiting for this room's box, once: taking them removes them. */
export function takeComposerRestore(roomId: string): string | undefined {
  const text = $composerRestore.get()[roomId]

  if (text !== undefined) {$composerRestore.setKey(roomId, undefined)}

  return text
}
