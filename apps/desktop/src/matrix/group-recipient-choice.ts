/** Cosmetic recipient choices are local per viewer, never an authority setting. */
export function groupRecipientChoice(ownerId: string, roomId: string) {
  const key = `atum.group-recipient:${JSON.stringify([ownerId, roomId])}`

  return {
    read() {
      try {
        return localStorage.getItem(key) ?? ''
      } catch {
        return ''
      }
    },
    write(value: string) {
      try {
        localStorage.setItem(key, value)
      } catch {
        /* Cosmetic storage may be unavailable. */
      }
    }
  }
}
