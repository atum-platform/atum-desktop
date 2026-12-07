import { useStore } from '@nanostores/react'
import { useEffect, useMemo, useRef } from 'react'

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useI18n } from '@/i18n'

import type { MatrixPetBridge, MatrixPetCatalog, MatrixPetView } from '../../../shared/matrix-pet'
import { petCopy } from '../pet-copy'

import { usePetHatch } from './hatch'
import { PetHatchPanel } from './hatch-panel'
import { $matrixPetHatchRequest } from './hatch-request'
import { usePetSelection } from './selection'

function WorkPetHatchBody({
  agent,
  bridge,
  choosePhotoOnOpen,
  onClose,
  scope
}: {
  agent: string
  bridge: MatrixPetBridge
  choosePhotoOnOpen: boolean
  onClose(): void
  scope: string
}) {
  const { locale } = useI18n()
  const copy = petCopy[locale]
  const triggeredPhoto = useRef(false)

  const workBackedBridge = useMemo<MatrixPetBridge>(() => {
    const work = typeof window !== 'undefined' ? window.atumMatrix?.work : undefined

    if (!work?.readPet && !work?.readPetCatalog) {
      return bridge
    }

    return {
      ...bridge,
      read: async target => {
        if (!work.readPet) {
          return bridge.read(target)
        }

        const view = await work.readPet()

        return {
          ...view,
          selection: { ...view.selection, agent: target.agent },
          ...(view.catalog ? { catalog: { ...view.catalog, agent: target.agent } } : {})
        } as MatrixPetView
      },
      catalog: async target => {
        if (!work.readPetCatalog) {
          return bridge.catalog(target)
        }

        const catalog = await work.readPetCatalog()

        return { ...catalog, agent: target.agent } as MatrixPetCatalog
      }
    }
  }, [bridge])

  const selection = usePetSelection({ bridge: workBackedBridge, scope, agent })
  const hatch = usePetHatch({ bridge: workBackedBridge, scope, agent, selection })
  const { choosePhoto } = hatch

  useEffect(() => {
    if (choosePhotoOnOpen && !triggeredPhoto.current && !selection.pending && selection.view) {
      triggeredPhoto.current = true
      void choosePhoto()
    }
  }, [choosePhoto, choosePhotoOnOpen, selection.pending, selection.view])

  // Close automatically once a personal pet hatch finishes and binds to Work.
  const initialRevision = useRef<number | undefined>(undefined)

  useEffect(() => {
    const rev = selection.view?.selection.revision

    if (rev === undefined) {
      return
    }

    if (initialRevision.current === undefined) {
      initialRevision.current = rev

      return
    }

    if (rev !== initialRevision.current && selection.view?.selection.pet?.ref?.kind === 'personal') {
      onClose()
    }
  }, [onClose, selection.view])

  return (
    <>
      <DialogHeader>
        <DialogTitle>{copy.create}</DialogTitle>
        <DialogDescription>{copy.photoHint}</DialogDescription>
      </DialogHeader>
      <div className="mt-2">
        <PetHatchPanel focusKey={1} hatch={hatch} selection={selection} />
      </div>
    </>
  )
}

/**
 * Standalone owner-level Work pet hatch dialog triggered from the Matrix Store Hatch card
 * (`REQ-PETS-TO-WORK-01` D2). Redeems held hatch credits or pays & hatches directly into
 * `/api/matrix/v1/work/pet` without opening an assistant chat or asking which assistant.
 */
export function WorkPetHatchDialog({
  bridge,
  scope
}: {
  bridge: MatrixPetBridge | undefined
  scope: string | undefined
}) {
  const request = useStore($matrixPetHatchRequest)
  const bridgeReady = Boolean(
    bridge &&
      typeof bridge.read === 'function' &&
      typeof bridge.catalog === 'function' &&
      typeof bridge.onHatchProgress === 'function'
  )
  const active = Boolean(request && !request.roomId && bridgeReady && scope && request.scope === scope && request.agent)

  const close = () => {
    $matrixPetHatchRequest.set(null)
  }

  return (
    <Dialog
      onOpenChange={open => {
        if (!open) {
          close()
        }
      }}
      open={active}
    >
      <DialogContent className="max-w-[26rem]" data-work-pet-hatch-dialog>
        {active && request && bridge && scope && request.agent ? (
          <WorkPetHatchBody
            agent={request.agent}
            bridge={bridge}
            choosePhotoOnOpen={Boolean(request.choosePhoto)}
            onClose={close}
            scope={scope}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
