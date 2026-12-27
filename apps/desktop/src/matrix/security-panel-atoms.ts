import { atom } from 'nanostores'

/** Asks the devices list to show one of the person's own devices (the title bar's reminder to
 * verify it, owner finding 1a): one-shot, read and cleared by the panel once that device's row
 * is on screen, with its Verify button focused. */
export const $matrixDeviceToShow = atom<string | null>(null)
