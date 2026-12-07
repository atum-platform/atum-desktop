import { atom } from 'nanostores'

/**
 * A hatch requested from the Store's Hatch card. Opens the standalone owner-level Work pet
 * hatch dialog (`WorkPetHatchDialog`) with description or photo ready — no assistant chat
 * navigation or assistant chooser. `roomId` remains optional for legacy agent-pet unit tests
 * until D3 removes them.
 */
export const $matrixPetHatchRequest = atom<{
  roomId?: string
  scope?: string
  agent?: string
  choosePhoto?: true
} | null>(null)
