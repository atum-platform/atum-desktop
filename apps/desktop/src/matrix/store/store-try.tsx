import { useAssistantRuntime } from '@assistant-ui/react'
import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import { setWorkActive } from '@/app/work/store'

import type { MatrixSnapshot } from '../../../shared/matrix'
import { MATRIX_BUNDLED_PETS, MATRIX_PET_DEFAULT_SCALE } from '../../../shared/matrix-pet'
import type { MatrixStoreItem } from '../../../shared/matrix-store'
import { projectMatrixRoster } from '../roster-model'
import { runMatrixCommand } from '../text-document-actions'

import { localizedStoreText } from './store-card'

/** A draft left for one chat's composer: the Store's "Try it now", or what was typed in a chat
 * that gave way to its agent's main conversation (app.tsx). The composer takes it once. */
export const $matrixStoreDraft = atom<{ roomId: string; text: string } | null>(null)

function bundledPetSlugFromItemId(itemId: string): (typeof MATRIX_BUNDLED_PETS)[number] | undefined {
  if (!itemId.startsWith('pet/')) {
    return undefined
  }

  const slug = itemId.slice('pet/'.length)

  return MATRIX_BUNDLED_PETS.includes(slug as (typeof MATRIX_BUNDLED_PETS)[number])
    ? (slug as (typeof MATRIX_BUNDLED_PETS)[number])
    : undefined
}

/**
 * The chat an item is tried in: the newest chat with the assistant that has it — the
 * chosen assistant for a skill or a hire. Pets live in Work (owner-level), never in an
 * assistant chat, so `item.kind === 'pet'` returns null here.
 */
export function matrixStoreTryRoom(
  snapshot: MatrixSnapshot,
  item: Pick<MatrixStoreItem, 'kind'>,
  assistantId?: string
): string | null {
  if (item.kind === 'pet') {
    return null
  }

  const { groups } = projectMatrixRoster(snapshot)

  const group = !assistantId
    ? groups.find(value => value.agent.isDefault)
    : groups.find(value => value.agent.assistantId === assistantId)

  return group?.rooms[0]?.id ?? null
}

/**
 * Opens an item to try it:
 * - For pets: starts an owner-level Work pet visit (`/api/matrix/v1/work/pets/visit`), selects the
 *   bundled pet on `/api/matrix/v1/work/pet` when applicable, and opens Work.
 * - For skills/hires: opens the assistant's chat with the example prompt in the composer, unsent.
 */
export function matrixStoreTryAction(
  snapshot: MatrixSnapshot,
  item: MatrixStoreItem,
  assistantId: string | undefined,
  locale: string
): (() => void) | null {
  if (item.kind === 'pet') {
    const work = typeof window !== 'undefined' ? window.atumMatrix?.work : undefined

    if (!work) {
      return null
    }

    const slug = bundledPetSlugFromItemId(item.itemId)

    return () => {
      setWorkActive(true)
      void work.open().catch(() => {})
      void (async () => {
        try {
          await work.beginPetVisit?.()

          if (slug && work.readPet && work.writePet) {
            const current = await work.readPet()

            if (current.freshness === 'current') {
              const scale = current.selection.pet?.scale ?? MATRIX_PET_DEFAULT_SCALE
              await work.writePet(current.selection.revision, {
                ref: { kind: 'bundled', slug },
                enabled: true,
                scale
              })
            }
          }
        } catch {
          // Visit activation or selection is best-effort; Work still opens cleanly.
        }
      })()
    }
  }

  const roomId = matrixStoreTryRoom(snapshot, item, assistantId)

  if (!roomId) {
    return null
  }

  const text = localizedStoreText(item.tryPrompt, locale).trim()

  return () => {
    $matrixStoreDraft.set(text ? { roomId, text } : null)
    void runMatrixCommand({ kind: 'select', roomId }).catch(() => $matrixStoreDraft.set(null))
  }
}

/**
 * Assistant chats no longer mount a pet stage (`REQ-PETS-TO-WORK-01` D2), so the Hatch card
 * falls back to its Store credit purchase flow until Work-hosted hatching arrives.
 */
export function matrixStoreHatchAction(
  _snapshot: MatrixSnapshot,
  _mode: 'describe' | 'photo' = 'describe'
): (() => void) | null {
  return null
}

/** Mounted inside a chat's composer: puts the draft left for that chat in the box and focuses it. */
export function MatrixStoreDraftSeed({ roomId }: { roomId: string }) {
  const runtime = useAssistantRuntime()
  const draft = useStore($matrixStoreDraft)

  useEffect(() => {
    if (!draft || draft.roomId !== roomId) {
      return
    }

    runtime.thread.composer.setText(draft.text)
    // Taking the draft re-renders this seed; the focus waits a frame for the box to hold the text.
    $matrixStoreDraft.set(null)
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('[data-slot="composer-rich-input"]')?.focus()
    )
  }, [draft, roomId, runtime])

  return null
}
