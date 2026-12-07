import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FREE } from '@/lib/atum-price'
import type { AtumStoreCatalogWire, AtumStoreItemWire } from '@/lib/atum-store-items'
import type * as PetGallery from '@/store/pet-gallery'

import type * as AssistantDirectory from './assistant-directory'
import type * as EditAgent from './edit-agent'

/**
 * The pet picker in the assistant editor.
 *
 * The contract that matters is that the choice is *staged*: the sheet has a
 * Cancel button, so a picker that adopted on click would leave the assistant's
 * pet changed after the person backed out — the one outcome the button promises
 * will not happen.
 */

const editAtumAgent = vi.fn()
const loadAtumAgentInstructions = vi.fn()
const adoptPetFor = vi.fn()
const renameAtumMasterAssistant = vi.fn()
const loadPetGallery = vi.fn()
const loadPetThumb = vi.fn()
const refreshPetInfoFor = vi.fn()

vi.mock('./edit-agent', async importOriginal => ({
  ...(await importOriginal<typeof EditAgent>()),
  editAtumAgent,
  loadAtumAgentInstructions
}))

vi.mock('./assistant-directory', async importOriginal => ({
  ...(await importOriginal<typeof AssistantDirectory>()),
  renameAtumMasterAssistant
}))

vi.mock('@/store/pet-gallery', async importOriginal => ({
  ...(await importOriginal<typeof PetGallery>()),
  adoptPetFor,
  loadPetGallery,
  loadPetThumb,
  refreshPetInfoFor
}))

const { I18nProvider } = await import('@/i18n')
const { $atumAssistantDirectory } = await import('./assistant-directory')
const { $discoverShelf, $railDestination, resetAtumShellState } = await import('@/store/atum-shell')
const { $atumStoreCatalog, clearAtumStoreCatalog } = await import('@/store/atum-store-catalog')
const { $petGallery, $petGalleryStatus } = await import('@/store/pet-gallery')
const { $petInfoByAgent } = await import('@/store/pet')
const { $gatewayState } = await import('@/store/session')
const { AtumEditAgentDialog } = await import('./edit-agent-dialog')
const { AtumAssistantPetField } = await import('./assistant-pet-field')

const marketing = {
  avatar: '📣',
  description: '',
  id: 'marketing',
  identityId: '00000000-0000-4000-8000-50d86b120e98',
  lifecycleRevision: 1,
  isDefault: false,
  isManaged: true,
  pinned: false,
  title: 'Marketing'
}

/** A store catalog row claiming one gallery pet by slug. */
const catalogPet = (id: string, slug: string, priceProtons: number): AtumStoreItemWire => ({
  accent: 'var(--atum-sunk)',
  detail: { description: { en: 'Pet', vi: 'Thú cưng' }, needs: [], try_prompt: { en: 'Try', vi: 'Thử' } },
  featured: true,
  glyph: '🐾',
  hashes: [],
  id,
  kind: 'pet',
  offer: { id: '00000000-0000-4000-8000-a28c50c0e7e8', price_protons: priceProtons, version: 1 },
  sort_order: 1,
  source: { slug, type: 'bundled' },
  summary: { en: 'Pet', vi: 'Thú cưng' },
  title: { en: 'Pet', vi: 'Thú cưng' }
})

const catalogWithPet = (items: AtumStoreItemWire[]): AtumStoreCatalogWire => ({
  available_protons: 0,
  entitlements: [],
  items
})

function renderDialog() {
  const onClose = vi.fn()

  const view = render(
    <I18nProvider configClient={null} initialLocale="en">
      {/* The pet field's browse affordance goes through the storefront opener,
          which needs the router the app always provides. */}
      <MemoryRouter>
        <AtumEditAgentDialog agent={marketing} onClose={onClose} />
      </MemoryRouter>
    </I18nProvider>
  )

  return { ...view, onClose }
}

beforeEach(() => {
  resetAtumShellState()
  clearAtumStoreCatalog()
  $atumAssistantDirectory.set({ accountId: null, entries: [], state: 'empty' })
  $petInfoByAgent.set({})
  $gatewayState.set('open')
  $petGalleryStatus.set('ready')
  $petGallery.set({
    active: '',
    enabled: false,
    pets: [
      { displayName: 'Gigi', installed: true, price: FREE, slug: 'gigi' },
      { displayName: 'Boba', installed: false, price: FREE, slug: 'boba' }
    ]
  })
  editAtumAgent.mockReset().mockResolvedValue(undefined)
  loadAtumAgentInstructions.mockReset().mockResolvedValue({ job: 'Plans campaigns.', persona: 'Warm.' })
  adoptPetFor.mockReset().mockResolvedValue(true)
  renameAtumMasterAssistant.mockReset().mockResolvedValue(undefined)
  loadPetGallery.mockReset().mockResolvedValue(undefined)
  loadPetThumb.mockReset().mockResolvedValue(null)
  refreshPetInfoFor.mockReset().mockResolvedValue(undefined)
})

afterEach(cleanup)

describe('the assistant editor’s pet picker (removed in REQ-PETS-TO-WORK-01 D2)', () => {
  it('never renders a pet field or Choose/Change pet button in AtumEditAgentDialog', () => {
    $petInfoByAgent.set({
      default: { displayName: 'Boba', enabled: true, slug: 'boba' },
      marketing: { displayName: 'Gigi', enabled: true, slug: 'gigi' }
    })
    renderDialog()

    expect(globalThis.document.querySelector('[data-atum-agent-pet-field]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Choose a pet' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Change pet' })).toBeNull()
  })

  it('never renders a pet field on the default/master assistant editor either', () => {
    const onClose = vi.fn()
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MemoryRouter>
          <AtumEditAgentDialog agent={{ ...marketing, id: 'default', isDefault: true, title: '' }} onClose={onClose} />
        </MemoryRouter>
      </I18nProvider>
    )

    expect(globalThis.document.querySelector('[data-atum-agent-pet-field]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Choose a pet' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('never calls adoptPetFor when saving or cancelling an assistant edit', async () => {
    const { onClose } = renderDialog()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Growth' } })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })

    await waitFor(() => expect(editAtumAgent).toHaveBeenCalled())
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(adoptPetFor).not.toHaveBeenCalled()
    expect(renameAtumMasterAssistant).not.toHaveBeenCalled()
  })

  it('standalone AtumAssistantPetField keeps its own catalog & save-disabled guards until D3 removal', async () => {
    $atumStoreCatalog.set({
      accountId: 'account-1',
      catalog: catalogWithPet([catalogPet('bundled/boba', 'boba', 4000)]),
      state: 'ready'
    })
    const onClose = vi.fn()
    const field = (disabled: boolean) => (
      <I18nProvider configClient={null} initialLocale="en">
        <MemoryRouter>
          <AtumAssistantPetField agentId="agent-1" disabled={disabled} onChange={vi.fn()} onClose={onClose} value={null} />
        </MemoryRouter>
      </I18nProvider>
    )

    const { rerender } = render(field(false))

    fireEvent.click(screen.getByRole('button', { name: 'Choose a pet' }))
    const boba = (await screen.findByRole('button', { name: /Boba/u })) as HTMLButtonElement
    expect(boba.disabled).toBe(true)
    expect(boba.textContent).toContain('4,000 Protons')

    await waitFor(() => expect(globalThis.document.querySelector('[data-atum-agent-pet-browse]')).toBeTruthy())
    rerender(field(true))
    expect((globalThis.document.querySelector('[data-atum-agent-pet-browse]') as HTMLButtonElement).disabled).toBe(true)

    rerender(field(false))
    fireEvent.click(globalThis.document.querySelector('[data-atum-agent-pet-browse]')!)
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect($railDestination.get()).toBe('discover')
    expect($discoverShelf.get()).toBe('pets')
  })
})
