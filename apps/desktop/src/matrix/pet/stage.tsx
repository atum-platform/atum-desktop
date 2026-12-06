import { createPortal } from 'react-dom'

import { PetSpriteCanvas } from '@/components/pet/pet-sprite-canvas'
import { useAppViewOverlayHoldWhenOverlapping } from '@/store/use-app-view-overlay'

import {
  PET_STAGE_Z,
  PetStage,
  type PetStageLayerProps,
  type PetStageProps
} from '../../../../../packages/atum-kit/pet/stage'

import { petStageDiagnostics } from './diagnostics'
import { PetMenu } from './menu'
import { holdPetPresentation } from './store'

export { PET_STAGE_Z }

export type MatrixPetStageProps = Omit<
  PetStageProps,
  'SpriteCanvas' | 'Layer' | 'Menu' | 'holdPresentation' | 'diagnostics' | 'decorative'
>

/** Measure only the painted pet, rather than holding native views for the
 * whole chat-column portal. The child refs exist before this layout effect. */
function PetWindowLayer({ host, box, children }: PetStageLayerProps) {
  useAppViewOverlayHoldWhenOverlapping(box)

  return createPortal(children, host)
}

/** Desktop wrapper around the portable Kit `PetStage`, wiring Desktop's native overlay hold,
 * Radix context menu, shared presentation store, and diagnostics stream. */
export function MatrixPetStage(props: MatrixPetStageProps) {
  return (
    <PetStage
      {...props}
      decorative
      diagnostics={petStageDiagnostics}
      holdPresentation={holdPetPresentation}
      Layer={PetWindowLayer}
      Menu={PetMenu}
      SpriteCanvas={PetSpriteCanvas}
    />
  )
}
