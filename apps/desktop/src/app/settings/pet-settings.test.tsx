import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $work } from '@/app/work/store'
import { I18nProvider } from '@/i18n'
import { $petRoam, setPetRoam } from '@/store/pet'

import type { WorkPetCatalog, WorkPetView } from '../../../shared/matrix-work'

import { PetSettings } from './pet-settings'

const OWNER = '00000000-0000-4000-8000-a00000000001'
const SERVER_TIME = '2026-12-06T12:00:00Z'

const catalog: WorkPetCatalog = {
  owner: OWNER,
  serverTime: SERVER_TIME,
  items: [
    { ref: { kind: 'bundled', slug: 'gigi' }, slug: 'gigi', name: 'Gigi', access: 'owned', offer: null },
    { ref: { kind: 'bundled', slug: 'cookie' }, slug: 'cookie', name: 'Cookie', access: 'owned', offer: null },
    { ref: { kind: 'bundled', slug: 'mochi' }, slug: 'mochi', name: 'Mochi', access: 'available', offer: null },
    { ref: { kind: 'bundled', slug: 'bailey' }, slug: 'bailey', name: 'Bailey', access: 'available', offer: null }
  ],
  personal: [],
  visit: { state: 'owned', startedAt: null, endsAt: null },
  hatch: { offer: null, creditEntitlementId: null, roundsLeft: 2 }
}

const initialView: WorkPetView = {
  freshness: 'current',
  roaming: true,
  catalog,
  sprite: { enabled: true, slug: 'gigi', displayName: 'Gigi', spritesheetBase64: 'UklGRg==', scale: 1 },
  selection: {
    owner: OWNER,
    revision: 3,
    pet: { ref: { kind: 'bundled', slug: 'gigi' }, enabled: true, scale: 1 },
    provenance: 'explicit',
    access: 'owned',
    visitEndsAt: null,
    serverTime: SERVER_TIME
  }
}

function renderSettings() {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <MemoryRouter>
        <PetSettings />
      </MemoryRouter>
    </I18nProvider>
  )
}

describe('PetSettings (owner-level Work pet)', () => {
  const readPet = vi.fn<() => Promise<WorkPetView>>()
  const writePet = vi.fn()
  const openPetOverlay = vi.fn(async () => undefined)
  const originalMatrix = window.atumMatrix

  beforeEach(() => {
    readPet.mockReset().mockResolvedValue(initialView)
    writePet.mockReset().mockImplementation(async (revision: number, pet) => ({
      ...initialView,
      sprite: pet.enabled && pet.ref ? { ...initialView.sprite!, scale: pet.scale } : undefined,
      selection: { ...initialView.selection, revision: revision + 1, pet }
    }))
    openPetOverlay.mockReset().mockResolvedValue(undefined)
    setPetRoam(true)
    window.atumMatrix = {
      ...(originalMatrix ?? {}),
      work: {
        ...(originalMatrix?.work ?? {}),
        readPet,
        writePet,
        openPetOverlay
      }
    } as typeof window.atumMatrix
  })

  afterEach(() => {
    cleanup()
    window.atumMatrix = originalMatrix
  })

  it('reads owner-level Work pet and persists Hide/Show, choice, and Pop out through writePet', async () => {
    const { container } = renderSettings()

    await waitFor(() => expect(container.querySelector('[data-work-pet-choice="bundled:gigi"]')).toBeTruthy())
    expect(container.querySelector('[data-work-pet-choice="bundled:cookie"]')).toBeTruthy()
    // Unowned catalog items are not selectable here.
    expect(container.querySelector('[data-work-pet-choice="bundled:mochi"]')).toBeNull()

    // Switch pet to Cookie (revision-fenced CAS).
    fireEvent.click(container.querySelector('[data-work-pet-choice="bundled:cookie"]')!)
    await waitFor(() =>
      expect(writePet).toHaveBeenCalledWith(3, {
        ref: { kind: 'bundled', slug: 'cookie' },
        enabled: true,
        scale: 1
      })
    )

    // Pop out opens the owner-level overlay.
    fireEvent.click(container.querySelector('[data-work-pet-pop-out]')!)
    await waitFor(() => expect(openPetOverlay).toHaveBeenCalledOnce())

    // Turn off (Hide) writes enabled: false with the updated revision (4).
    fireEvent.click(screen.getAllByRole('button', { name: 'Off' })[0]!)
    await waitFor(() =>
      expect(writePet).toHaveBeenCalledWith(4, {
        ref: { kind: 'bundled', slug: 'cookie' },
        enabled: false,
        scale: 1
      })
    )
  })

  it('keeps roaming synced and surfaces read failures honestly without pretending there is no pet', async () => {
    readPet.mockRejectedValueOnce(new Error('matrix_work_pet_unavailable'))
    renderSettings()

    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy())
    expect($petRoam.get()).toBe(true)

    readPet.mockResolvedValueOnce(initialView)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(screen.getByText('Gigi')).toBeTruthy())
  })

  it('P1-5(a): hides the Pop out action when Work is turned off', async () => {
    $work.set({ view: 'off', protons: 'ok' })
    const { container } = renderSettings()

    await waitFor(() => expect(container.querySelector('[data-work-pet-choice="bundled:gigi"]')).toBeTruthy())
    expect(container.querySelector('[data-work-pet-pop-out]')).toBeNull()
    $work.set(null)
  })
})
