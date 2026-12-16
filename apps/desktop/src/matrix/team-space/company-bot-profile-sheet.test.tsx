import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type {
  CompanyBotProfileViewMember,
  CompanyBotProfileViewOwner,
  MatrixCompanyBotProfileBridge
} from '../../../shared/matrix-company-bot-profile'

import {
  $companyBotProfile,
  CompanyBotProfileButton,
  CompanyBotProfileHost,
  openCompanyBotProfile
} from './company-bot-profile-sheet'
import { bindCompanyBotAccount, clearCompanyBots } from './company-bot-store'
import { $companyDirectories } from './directory-store'

const COMPANY = '5b1e2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const OTHER_COMPANY = '6c2f3d4e-5f60-4b7c-9d8e-0f1a2b3c4d5e'
const ACCOUNT = '@owner:atum.example:DEVICEA'
const ROOM = '!evelyn:atum.example'

const owner = (over: Partial<CompanyBotProfileViewOwner> = {}): CompanyBotProfileViewOwner => ({
  schemaVersion: 1,
  companyId: COMPANY,
  displayName: 'Evelyn',
  customDisplayName: 'Evelyn',
  isNamed: true,
  handle: 'evelyn_bot',
  handleState: 'assigned',
  avatarMxc: null,
  modelAlias: 'binh-minh',
  profileRevision: 4,
  definitionRevision: 2,
  enabled: true,
  agentState: 'ready',
  agentUserId: '@company-bot:atum.example',
  canEdit: true,
  definition: { schema_version: 1, soul: 'Help the Skinexa team plan the week.', model_alias: 'binh-minh', reasoning: null, skills: [] },
  ...over
})

const member = (over: Partial<CompanyBotProfileViewMember> = {}): CompanyBotProfileViewMember => {
  const { definition: _definition, ...base } = owner()

  return { ...base, canEdit: false, ...over }
}

type Bridge = MatrixCompanyBotProfileBridge

function fakeBridge(read: (companyId: string) => CompanyBotProfileViewOwner | CompanyBotProfileViewMember) {
  return {
    readCompanyBotProfile: vi.fn<Bridge['readCompanyBotProfile']>(async companyId => ({ outcome: 'ok', profile: read(companyId) })),
    updateCompanyBotProfile: vi.fn<Bridge['updateCompanyBotProfile']>(async () => ({ outcome: 'ok', profile: owner() })),
    checkCompanyBotHandle: vi.fn<Bridge['checkCompanyBotHandle']>(async (_companyId, handle) => ({
      outcome: 'ok',
      check: { schemaVersion: 1, handle, available: true, code: null }
    })),
    setCompanyBotHandle: vi.fn<Bridge['setCompanyBotHandle']>(),
    uploadCompanyBotPresetAvatar: vi.fn<Bridge['uploadCompanyBotPresetAvatar']>(),
    uploadCompanyBotAvatarFile: vi.fn<Bridge['uploadCompanyBotAvatarFile']>()
  }
}

const mount = (node: ReactNode, locale = 'en') =>
  render(<I18nProvider configClient={null} initialLocale={locale}>{node}</I18nProvider>)

const sheet = () => window.document.querySelector<HTMLElement>('[data-company-bot-profile-sheet]')
const settingsState = () => sheet()?.querySelector('[data-company-bot-settings]')?.getAttribute('data-company-bot-settings-state')

beforeEach(() => {
  clearCompanyBots()
  bindCompanyBotAccount(ACCOUNT)
  $companyBotProfile.set(null)
  $companyDirectories.set({ [ACCOUNT]: { schemaVersion: 1, companies: [
    { id: COMPANY, displayName: 'Skinexa', role: 'owner', authorityGeneration: 1 },
    { id: OTHER_COMPANY, displayName: 'Lumen', role: 'member', authorityGeneration: 1 }
  ], invitations: [] } as never })
})

afterEach(() => {
  cleanup()
  $companyBotProfile.set(null)
})

describe('company bot profile sheet', () => {
  it('opens from a click on the bot and shows a member its profile, read only, under its own name', async () => {
    const bridge = fakeBridge(() => member())

    mount(
      <>
        <CompanyBotProfileButton target={{ accountKey: ACCOUNT, companyId: COMPANY, roomId: ROOM }}>face</CompanyBotProfileButton>
        <CompanyBotProfileHost accountKey={ACCOUNT} bridge={bridge} compact={false} roomId={ROOM} />
      </>
    )

    // Until its profile answers, the bot goes by the company default.
    expect(sheet()).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Skinexa Assistant info' }))

    const dialog = await screen.findByRole('dialog', { name: 'Evelyn info' })
    expect(dialog.getAttribute('data-company-bot-profile-sheet')).toBe(COMPANY)
    await waitFor(() => expect(settingsState()).toBe('read-only'))
    expect(dialog.querySelector('[data-company-bot-name]')?.textContent).toBe('Evelyn')
    expect(dialog.querySelector('[data-company-bot-name-input]')).toBeNull()
    expect(bridge.readCompanyBotProfile).toHaveBeenCalledWith(COMPANY, { userId: '@owner:atum.example', deviceId: 'DEVICEA' })
    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')!
    fireEvent.pointerDown(overlay, { button: 0, pointerType: 'mouse' })
    fireEvent.click(overlay)
    await waitFor(() => expect(sheet()).toBeNull())
  })

  it('lets the owner edit the name and portrait right there, and Done closes it', async () => {
    const bridge = fakeBridge(() => owner())

    mount(<CompanyBotProfileHost accountKey={ACCOUNT} bridge={bridge} compact={false} roomId={ROOM} />)
    act(() => openCompanyBotProfile({ accountKey: ACCOUNT, companyId: COMPANY, roomId: ROOM }))

    await waitFor(() => expect(settingsState()).toBe('owner'))
    expect((sheet()!.querySelector('[data-company-bot-name-input]') as HTMLInputElement).value).toBe('Evelyn')

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(sheet()).toBeNull())
    expect($companyBotProfile.get()).toBeNull()
  })

  it('closes on Escape, but Escape in the name field leaves the field first', async () => {
    const bridge = fakeBridge(() => owner())

    mount(<CompanyBotProfileHost accountKey={ACCOUNT} bridge={bridge} compact={false} roomId={ROOM} />)
    act(() => openCompanyBotProfile({ accountKey: ACCOUNT, companyId: COMPANY, roomId: ROOM }))
    await waitFor(() => expect(settingsState()).toBe('owner'))

    const field = sheet()!.querySelector<HTMLInputElement>('[data-company-bot-name-input]')!
    field.focus()
    fireEvent.change(field, { target: { value: 'Evie' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(document.activeElement).toBe(sheet())
    expect(field.value).toBe('Evie')
    expect(bridge.updateCompanyBotProfile).not.toHaveBeenCalled()

    fireEvent.keyDown(sheet()!, { key: 'Escape' })
    await waitFor(() => expect(sheet()).toBeNull())
  })

  it('names itself in the reader’s language', async () => {
    mount(<CompanyBotProfileHost accountKey={ACCOUNT} bridge={fakeBridge(() => member())} compact={false} roomId={ROOM} />, 'vi')
    act(() => openCompanyBotProfile({ accountKey: ACCOUNT, companyId: COMPANY, roomId: ROOM }))

    expect(await screen.findByRole('dialog', { name: 'Thông tin Evelyn' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Xong' })).toBeTruthy()
  })

  it('closes when the person leaves the room it was opened from, or the account changes', async () => {
    const bridge = fakeBridge(() => member())

    const view = mount(<CompanyBotProfileHost accountKey={ACCOUNT} bridge={bridge} compact={false} roomId={ROOM} />)
    act(() => openCompanyBotProfile({ accountKey: ACCOUNT, companyId: COMPANY, roomId: ROOM }))
    await waitFor(() => expect(settingsState()).toBe('read-only'))

    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyBotProfileHost accountKey={ACCOUNT} bridge={bridge} compact={false} roomId="!another:atum.example" />
      </I18nProvider>
    )
    await waitFor(() => expect(sheet()).toBeNull())
    expect($companyBotProfile.get()).toBeNull()

    act(() => openCompanyBotProfile({ accountKey: ACCOUNT, companyId: COMPANY }))
    await waitFor(() => expect(sheet()).toBeTruthy())

    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyBotProfileHost accountKey="@other:atum.example:DEVICEB" bridge={bridge} compact={false} roomId={ROOM} />
      </I18nProvider>
    )
    await waitFor(() => expect(sheet()).toBeNull())
    expect($companyBotProfile.get()).toBeNull()
  })

  it('re-keys to the other company’s bot, never showing the first company’s profile there', async () => {
    const bridge = fakeBridge(companyId => companyId === COMPANY
      ? member()
      : member({ companyId: OTHER_COMPANY, displayName: 'Lumi', customDisplayName: 'Lumi', handle: 'lumi_bot' }))

    mount(<CompanyBotProfileHost accountKey={ACCOUNT} bridge={bridge} compact={false} roomId={undefined} />)
    act(() => openCompanyBotProfile({ accountKey: ACCOUNT, companyId: COMPANY }))
    await waitFor(() => expect(sheet()?.querySelector('[data-company-bot-name]')?.textContent).toBe('Evelyn'))

    act(() => openCompanyBotProfile({ accountKey: ACCOUNT, companyId: OTHER_COMPANY }))
    await waitFor(() => expect(sheet()?.getAttribute('data-company-bot-profile-sheet')).toBe(OTHER_COMPANY))
    await waitFor(() => expect(sheet()?.querySelector('[data-company-bot-name]')?.textContent).toBe('Lumi'))
    expect(sheet()?.textContent).not.toContain('Evelyn')
  })
})
