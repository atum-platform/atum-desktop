import { atom } from 'nanostores'

/**
 * A hatch requested from the Store's Hatch card. Opens the standalone owner-level Work pet
 * hatch dialog (`WorkPetHatchDialog`) with description or photo ready — no assistant chat
 * navigation or assistant chooser.
 */
export const $matrixPetHatchRequest = atom<{
  scope?: string
  agent?: string
  choosePhoto?: true
} | null>(null)
