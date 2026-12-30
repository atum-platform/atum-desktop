import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { matrixCompanyBotCopy } from '../../../shared/matrix-company-bot-copy'
import type {
  CompanyBotProfileViewMember,
  CompanyBotProfileViewOwner,
  MatrixCompanyBotProfileBridge
} from '../../../shared/matrix-company-bot-profile'
import { $companySpacePreferences, companySpaceScope } from '../company-space-store'
import { $teamSpaceSettingsOpen } from '../settings-requests'

import { CompanyBotDmIntro } from './company-bot-dm-intro'
import { CompanyBotSettings } from './company-bot-settings'
import {
  $companyBots,
  bindCompanyBotAccount,
  clearCompanyBots,
  companyBotIdentity,
  companyBotLocalPortrait,
  loadCompanyBotProfile,
  putCompanyBotProfile,
  rememberCompanyBotPortrait
} from './company-bot-store'
import { CompanyCreateDialog } from './company-create-dialog'
import { $companyDirectories } from './directory-store'
import type { MutationOutcome, TeamSpaceMutate } from './outcome'

vi.mock('../assistant-card/photo', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  prepareBitmapPhoto: vi.fn(async () => ({ type: 'image/webp' as const, bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46]) })),
  photoPreviewUrl: vi.fn(() => 'blob:company-bot-photo')
}))

const COMPANY = '5b1e2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const ACCOUNT = '@owner:atum.example:DEVICEA'
const MXC = 'mxc://atum.example/BotPortrait01'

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

function fakeBridge(read: () => CompanyBotProfileViewOwner | CompanyBotProfileViewMember) {
  return {
    readCompanyBotProfile: vi.fn<Bridge['readCompanyBotProfile']>(async () => ({ outcome: 'ok', profile: read() })),
    updateCompanyBotProfile: vi.fn<Bridge['updateCompanyBotProfile']>(async (_companyId, payload) => ({
      outcome: 'ok',
      profile: owner({
        profileRevision: payload.expectedProfileRevision + 1,
        ...(payload.displayName ? { displayName: payload.displayName, customDisplayName: payload.displayName } : {})
      })
    })),
    checkCompanyBotHandle: vi.fn<Bridge['checkCompanyBotHandle']>(async (_companyId, handle) => ({
      outcome: 'ok',
      check: { schemaVersion: 1, handle, available: true, code: null }
    })),
    setCompanyBotHandle: vi.fn<Bridge['setCompanyBotHandle']>(async (_companyId, handle) => ({
      outcome: 'ok',
      handle: { schemaVersion: 1, handle, state: 'assigned', principal: null, generation: 2, previous: null, profileRevision: 5, replayed: false }
    })),
    uploadCompanyBotPresetAvatar: vi.fn<Bridge['uploadCompanyBotPresetAvatar']>(async () => ({ outcome: 'ok', avatarMxc: MXC })),
    uploadCompanyBotAvatarFile: vi.fn<Bridge['uploadCompanyBotAvatarFile']>(async () => ({ outcome: 'ok', avatarMxc: MXC }))
  }
}

const mount = (node: ReactNode, locale = 'en') =>
  render(<I18nProvider configClient={null} initialLocale={locale}>{node}</I18nProvider>)

const section = () => document.querySelector('[data-company-bot-settings]') as HTMLElement

beforeEach(() => {
  clearCompanyBots()
  $companyDirectories.set({ [ACCOUNT]: { schemaVersion: 1, companies: [{ id: COMPANY, displayName: 'Skinexa', role: 'admin', authorityGeneration: 1 }], invitations: [] } as never })
  $companySpacePreferences.set({})
  $teamSpaceSettingsOpen.set(null)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('company bot store', () => {
  it('splits the Team Space account key into its Matrix identity and refuses the signed-out key', () => {
    expect(companyBotIdentity(ACCOUNT)).toEqual({ userId: '@owner:atum.example', deviceId: 'DEVICEA' })
    expect(companyBotIdentity('signed-out')).toBeUndefined()
  })

  it('retires owner reads and local portraits across switches, including a return to the same account', async () => {
    const bridge = fakeBridge(() => owner())
    const other = '@other:atum.example:DEVICEB'
    bindCompanyBotAccount(ACCOUNT)
    rememberCompanyBotPortrait(ACCOUNT, MXC, 'local')
    expect(companyBotLocalPortrait(other, MXC)).toBeUndefined()
    const pending = loadCompanyBotProfile(ACCOUNT, COMPANY, { bridge })
    bindCompanyBotAccount(other)
    bindCompanyBotAccount(ACCOUNT)
    await pending
    await loadCompanyBotProfile('signed-out', COMPANY, { bridge })
    expect(bridge.readCompanyBotProfile).toHaveBeenCalledTimes(1)
    expect($companyBots.get()).toEqual({})
    expect(companyBotLocalPortrait(ACCOUNT, MXC)).toBeUndefined()
  })

  it('never restores an older read over a save or retains owner instructions after access is denied', async () => {
    const bridge = fakeBridge(() => owner())
    const pending = loadCompanyBotProfile(ACCOUNT, COMPANY, { bridge })
    putCompanyBotProfile(ACCOUNT, owner({ profileRevision: 6 }))
    await pending
    expect($companyBots.get()[`${ACCOUNT}\n${COMPANY}`]?.profile?.profileRevision).toBe(6)
    bridge.readCompanyBotProfile.mockResolvedValueOnce({ outcome: 'denied' })
    await loadCompanyBotProfile(ACCOUNT, COMPANY, { bridge, force: true })
    expect($companyBots.get()[`${ACCOUNT}\n${COMPANY}`]).toEqual({ status: 'error', outcome: 'denied' })
  })

  it('keeps each account’s profile apart: another account never sees it', () => {
    putCompanyBotProfile(ACCOUNT, owner())
    const other = '@other:atum.example:DEVICEB'
    mount(<CompanyBotDmIntro accountKey={other} companyId={COMPANY} />)

    expect(screen.queryByText('Evelyn')).toBeNull()
    expect(screen.getByText('Assistant', { selector: '[data-company-bot-dm-intro-name]' })).toBeTruthy()
  })
})

describe('Company bot settings — owner', () => {
  it('reads the canonical profile and saves name and instructions with the profile and definition revisions', async () => {
    const bridge = fakeBridge(() => owner())
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    const name = await screen.findByLabelText('Bot name')
    expect(bridge.readCompanyBotProfile).toHaveBeenCalledWith(COMPANY, { userId: '@owner:atum.example', deviceId: 'DEVICEA' })
    expect(screen.getByText('@evelyn_bot')).toBeTruthy()
    expect((screen.getByLabelText('Instructions') as HTMLTextAreaElement).value).toBe('Help the Skinexa team plan the week.')
    expect(screen.getByText('Model')).toBeTruthy()
    expect(section().textContent).not.toContain('binh-minh')

    fireEvent.change(name, { target: { value: '  Eve  ' } })
    fireEvent.change(screen.getByLabelText('Instructions'), { target: { value: 'Keep the board tidy.' } })
    fireEvent.click(section().querySelector('[data-company-bot-save]')!)

    await waitFor(() => expect(bridge.updateCompanyBotProfile).toHaveBeenCalledTimes(1))
    const [, payload] = bridge.updateCompanyBotProfile.mock.calls[0]!
    expect(payload).toMatchObject({
      expectedProfileRevision: 4,
      expectedDefinitionRevision: 2,
      displayName: 'Eve',
      definition: { schema_version: 1, soul: 'Keep the board tidy.', model_alias: 'binh-minh', reasoning: null, skills: [] }
    })
    expect(payload).not.toHaveProperty('avatarMxc')
    expect(await screen.findByText('Bot profile saved.')).toBeTruthy()
    expect($companyBots.get()[`${ACCOUNT}\n${COMPANY}`]).toMatchObject({ status: 'ready', profile: { profileRevision: 5 } })
  })

  it('on a revision conflict keeps the owner’s edits, reloads, and retries on the new revision', async () => {
    let revision = 4
    const bridge = fakeBridge(() => owner({ profileRevision: revision,
      definition: { ...owner().definition, soul: `Instructions from revision ${revision}` } }))
    bridge.updateCompanyBotProfile.mockImplementationOnce(async () => ({ outcome: 'revision_conflict' }) as never)
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    fireEvent.change(await screen.findByLabelText('Bot name'), { target: { value: 'Ava' } })
    fireEvent.click(section().querySelector('[data-company-bot-save]')!)

    const alert = await screen.findByText('Someone already updated this bot')
    expect(alert.closest('[role="alert"]')).toBeTruthy()
    expect((screen.getByLabelText('Bot name') as HTMLInputElement).value).toBe('Ava')

    revision = 7
    fireEvent.click(screen.getByRole('button', { name: 'Reload and retry' }))

    await waitFor(() => expect(bridge.updateCompanyBotProfile).toHaveBeenCalledTimes(2))
    expect(bridge.readCompanyBotProfile).toHaveBeenCalledTimes(2)
    const [, first] = bridge.updateCompanyBotProfile.mock.calls[0]!
    const [, second] = bridge.updateCompanyBotProfile.mock.calls[1]!
    expect(first).toMatchObject({ expectedProfileRevision: 4, displayName: 'Ava' })
    expect(second).toMatchObject({ expectedProfileRevision: 7, displayName: 'Ava' })
    expect(second.requestId).not.toBe(first.requestId)
    expect(second).not.toHaveProperty('definition')
    expect(second).not.toHaveProperty('expectedDefinitionRevision')
    expect(await screen.findByText('Bot profile saved.')).toBeTruthy()
  })

  it('edits instructions with a default name and never retries against a failed refresh', async () => {
    const bridge = fakeBridge(() => owner({ customDisplayName: null, isNamed: false }))
    bridge.updateCompanyBotProfile.mockResolvedValueOnce({ outcome: 'revision_conflict' })
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)
    fireEvent.change(await screen.findByLabelText('Instructions'), { target: { value: 'New instructions' } })
    fireEvent.click(section().querySelector('[data-company-bot-save]')!)
    const retry = await screen.findByRole('button', { name: 'Reload and retry' })
    bridge.readCompanyBotProfile.mockResolvedValueOnce({ outcome: 'unavailable' })
    fireEvent.click(retry)
    await screen.findByRole('button', { name: 'Reload and retry' })
    expect(bridge.updateCompanyBotProfile).toHaveBeenCalledTimes(1)
    expect(bridge.updateCompanyBotProfile.mock.calls[0]![1]).not.toHaveProperty('displayName')
    expect((screen.getByLabelText('Instructions') as HTMLTextAreaElement).value).toBe('New instructions')
  })

  it('rejects a foreign homeserver before committing an uploaded portrait', async () => {
    const bridge = fakeBridge(() => owner())
    bridge.uploadCompanyBotPresetAvatar.mockResolvedValueOnce({ outcome: 'ok', avatarMxc: 'mxc://foreign.example/portrait' })
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)
    fireEvent.click(await screen.findByRole('radio', { name: 'Linh' }))
    fireEvent.click(section().querySelector('[data-company-bot-save]')!)
    await screen.findByText(matrixCompanyBotCopy('en').portraitHttpsRejected)
    expect(bridge.updateCompanyBotProfile).not.toHaveBeenCalled()
  })

  it('picks one of the 8 preset portraits and commits only its uploaded mxc:// URI', async () => {
    const bridge = fakeBridge(() => owner())
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    const group = await screen.findByRole('radiogroup', { name: 'Choose a portrait' })
    const presets = within(group).getAllByRole('radio')
    expect(presets).toHaveLength(8)
    fireEvent.click(within(group).getByRole('radio', { name: 'Linh' }))
    expect(within(group).getByRole('radio', { name: 'Linh' }).getAttribute('aria-checked')).toBe('true')

    // Arrow keys move the choice within the group.
    fireEvent.keyDown(within(group).getByRole('radio', { name: 'Linh' }), { key: 'ArrowRight' })
    expect(within(group).getByRole('radio', { name: 'David' }).getAttribute('aria-checked')).toBe('true')

    fireEvent.click(section().querySelector('[data-company-bot-save]')!)
    await waitFor(() => expect(bridge.updateCompanyBotProfile).toHaveBeenCalledTimes(1))
    expect(bridge.uploadCompanyBotPresetAvatar).toHaveBeenCalledWith(COMPANY, 'preset-04-david', expect.objectContaining({ deviceId: 'DEVICEA' }))
    const [, payload] = bridge.updateCompanyBotProfile.mock.calls[0]!
    expect(payload).toMatchObject({ avatarMxc: MXC, expectedProfileRevision: 4 })
    expect(payload).not.toHaveProperty('definition')
  })

  it('uploads a custom photo through Matrix media, and refuses an upload that is not mxc://', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 640, height: 640, close() {} })))
    const bridge = fakeBridge(() => owner())
    bridge.uploadCompanyBotAvatarFile.mockResolvedValueOnce({ outcome: 'ok', avatarMxc: 'https://cdn.example/bot.png' })
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    const input = (await screen.findByRole('radiogroup', { name: 'Choose a portrait' })).parentElement!.querySelector('input[type="file"]')!
    fireEvent.change(input, { target: { files: [new File([new Uint8Array([1])], 'bot.png', { type: 'image/png' })] } })
    await waitFor(() => expect(section().querySelector('[data-testid="company-bot-avatar-local"]')?.getAttribute('src')).toBe('blob:company-bot-photo'))

    fireEvent.click(section().querySelector('[data-company-bot-save]')!)
    expect(await screen.findByText('Only uploaded workspace portraits can be used for your company bot.')).toBeTruthy()
    expect(bridge.updateCompanyBotProfile).not.toHaveBeenCalled()

    fireEvent.click(section().querySelector('[data-company-bot-save]')!)
    await waitFor(() => expect(bridge.updateCompanyBotProfile).toHaveBeenCalledTimes(1))
    expect(bridge.uploadCompanyBotAvatarFile).toHaveBeenCalledWith(COMPANY, { type: 'image/webp', bytes: expect.any(Uint8Array) }, expect.anything())
    expect(bridge.updateCompanyBotProfile.mock.calls[0]![1]).toMatchObject({ avatarMxc: MXC })
  })

  it('clears a committed portrait with avatarMxc null', async () => {
    const bridge = fakeBridge(() => owner({ avatarMxc: MXC }))
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Remove photo' }))
    fireEvent.click(section().querySelector('[data-company-bot-save]')!)

    await waitFor(() => expect(bridge.updateCompanyBotProfile).toHaveBeenCalledTimes(1))
    expect(bridge.updateCompanyBotProfile.mock.calls[0]![1]).toMatchObject({ avatarMxc: null })
    expect(bridge.uploadCompanyBotPresetAvatar).not.toHaveBeenCalled()
  })

  it('checks a handle live, requires _bot, and shows the 30-day rename cooldown with its date', async () => {
    const bridge = fakeBridge(() => owner())
    bridge.setCompanyBotHandle.mockResolvedValueOnce({ outcome: 'rename_too_soon', retryAfterSeconds: 3 * 86_400 - 60 } as never)
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    const handle = await screen.findByLabelText('Handle (optional)')
    expect((handle as HTMLInputElement).value).toBe('@evelyn_bot')

    fireEvent.change(handle, { target: { value: '@ava' } })
    expect(await screen.findByText('Company bot handles must end with _bot.')).toBeTruthy()
    expect(bridge.checkCompanyBotHandle).not.toHaveBeenCalled()

    fireEvent.change(handle, { target: { value: '@Ava_Bot' } })
    expect(await screen.findByText('Checking availability…')).toBeTruthy()
    expect(await screen.findByText('@ava_bot is available.')).toBeTruthy()
    expect(bridge.checkCompanyBotHandle).toHaveBeenCalledWith(COMPANY, 'ava_bot', expect.anything())

    fireEvent.click(section().querySelector('[data-company-bot-handle-save]')!)
    const cooldown = await screen.findByText('You can change Evelyn\'s handle again in 3 days.')
    expect(cooldown.closest('[data-company-bot-handle-cooldown]')!.querySelector('time')?.getAttribute('datetime')).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect((section().querySelector('[data-company-bot-handle-save]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('reports a taken handle from the advisory check and saves a free one into its pending hold', async () => {
    const bridge = fakeBridge(() => owner({ handle: null, handleState: 'unset' }))
    bridge.checkCompanyBotHandle.mockResolvedValueOnce({ outcome: 'ok', check: { schemaVersion: 1, handle: 'mark_bot', available: false, code: 'alias_unavailable' } })
    bridge.setCompanyBotHandle.mockResolvedValueOnce({ outcome: 'ok', handle: { schemaVersion: 1, handle: 'ava_bot', state: 'held_unassigned',
      principal: null, generation: 1, previous: null, profileRevision: 5, replayed: false } })
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    const handle = await screen.findByLabelText('Handle (optional)')
    fireEvent.change(handle, { target: { value: 'mark_bot' } })
    expect(await screen.findByText('@mark_bot is already taken.')).toBeTruthy()
    expect((section().querySelector('[data-company-bot-handle-save]') as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(handle, { target: { value: 'ava_bot' } })
    await screen.findByText('@ava_bot is available.')
    fireEvent.click(section().querySelector('[data-company-bot-handle-save]')!)

    expect(await screen.findByText('@ava_bot is reserved for this workspace and activates once setup finishes.')).toBeTruthy()
    expect(bridge.setCompanyBotHandle).toHaveBeenCalledWith(COMPANY, 'ava_bot', expect.stringMatching(/^[0-9a-f-]{36}$/u), expect.anything())
  })

  it('ignores a stale availability answer and never replays a lost handle write for a new candidate', async () => {
    const bridge = fakeBridge(() => owner())
    let resolveFirst!: (answer: Awaited<ReturnType<Bridge['checkCompanyBotHandle']>>) => void
    bridge.checkCompanyBotHandle.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
    bridge.setCompanyBotHandle.mockResolvedValueOnce({ outcome: 'unavailable' })
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)
    const input = await screen.findByLabelText('Handle (optional)')
    fireEvent.change(input, { target: { value: 'old_bot' } })
    await waitFor(() => expect(bridge.checkCompanyBotHandle).toHaveBeenCalledTimes(1))
    fireEvent.change(input, { target: { value: 'new_bot' } })
    await screen.findByText('@new_bot is available.')
    await act(async () => resolveFirst({ outcome: 'ok',
      check: { schemaVersion: 1, handle: 'old_bot', available: false, code: 'alias_unavailable' } }))
    expect(screen.getByText('@new_bot is available.')).toBeTruthy()
    fireEvent.click(section().querySelector('[data-company-bot-handle-save]')!)
    await screen.findByText(matrixCompanyBotCopy('en').unavailableError)
    fireEvent.change(input, { target: { value: 'next_bot' } })
    await screen.findByText('@next_bot is available.')
    fireEvent.click(section().querySelector('[data-company-bot-handle-save]')!)
    await waitFor(() => expect(bridge.setCompanyBotHandle).toHaveBeenCalledTimes(2))
    const [first, second] = bridge.setCompanyBotHandle.mock.calls
    expect(second![2]).not.toBe(first![2])
    expect($companyBots.get()[`${ACCOUNT}\n${COMPANY}`]?.profile?.handle).toBe('next_bot')
  })

  it('shows a pending company hold on the current handle', async () => {
    const bridge = fakeBridge(() => owner({ handleState: 'pending' }))
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    expect(await screen.findByText('@evelyn_bot is reserved for this workspace and activates once setup finishes.')).toBeTruthy()
  })

  it('offers Retry when the profile cannot be read', async () => {
    const bridge = fakeBridge(() => owner())
    bridge.readCompanyBotProfile.mockResolvedValueOnce({ outcome: 'unavailable' } as never)
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    expect(await screen.findByText('Could not reach Atum right now. Please try again.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByLabelText('Bot name')).toBeTruthy()
  })
})

describe('Company bot settings — members', () => {
  it('rechecks a cached owner before exposing the editor after an ownership transfer', async () => {
    putCompanyBotProfile(ACCOUNT, owner())
    const bridge = fakeBridge(() => member())
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)
    expect(screen.queryByLabelText('Instructions')).toBeNull()
    await screen.findByText('Owner managed')
    expect($companyBots.get()[`${ACCOUNT}\n${COMPANY}`]?.profile).not.toHaveProperty('definition')
  })

  it('shows the named bot read-only and never renders instructions or edit controls', async () => {
    const bridge = fakeBridge(() => member({ handleState: 'pending' }))
    mount(<CompanyBotSettings accountKey={ACCOUNT} bridge={bridge} companyId={COMPANY} />)

    expect(await screen.findByText('Only the workspace owner can edit the company bot.')).toBeTruthy()
    expect(screen.getByText('Owner managed')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Evelyn' })).toBeTruthy()
    expect(screen.getByText('@evelyn_bot')).toBeTruthy()
    expect(screen.getByText('@evelyn_bot is reserved for this workspace and activates once setup finishes.')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.queryByText('Instructions')).toBeNull()
    expect(section().textContent).not.toContain('Help the Skinexa team')
    expect(bridge.checkCompanyBotHandle).not.toHaveBeenCalled()
  })

  it('treats an owner view without an editing bridge as read-only too', async () => {
    putCompanyBotProfile(ACCOUNT, owner())
    mount(<CompanyBotSettings accountKey={ACCOUNT} companyId={COMPANY} />)

    expect(await screen.findByText('Only the workspace owner can edit the company bot.')).toBeTruthy()
    expect(section().textContent).not.toContain('Help the Skinexa team')
  })
})

describe('Create Team Space with a named bot (Atum-Company-Wire 1.12)', () => {
  const created = (bot?: object): MutationOutcome => ({
    ok: true,
    value: { schemaVersion: 2, defaultChannelId: null, projects: [], members: [],
      company: { id: COMPANY, displayName: 'Skinexa', role: 'admin', authorityGeneration: 1 }, ...(bot ? { bot } : {}) }
  } as MutationOutcome)

  const toBotStep = async () => {
    const dialog = await screen.findByRole('dialog', { name: 'New company' })
    fireEvent.change(within(dialog).getByLabelText('Company name'), { target: { value: 'Skinexa' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }))

    return screen.findByRole('dialog', { name: 'Name your company bot' })
  }

  const finishFrom = (dialog: HTMLElement) => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
  }

  it('sends the optional bot (name, handle, preset portrait as mxc://) on the one create request', async () => {
    const mutate = vi.fn<TeamSpaceMutate>(async () => created({ displayName: 'Evelyn', isNamed: true, handle: 'evelyn_bot',
      handleStatus: 'pending', avatarMxc: MXC, profileRevision: 1 }))

    const uploadAvatar = vi.fn(async () => MXC)
    const onClose = vi.fn()
    const onCreated = vi.fn()
    mount(<CompanyCreateDialog accountKey={ACCOUNT} blocked={false} mutate={mutate} onClose={onClose} onCreated={onCreated} open uploadAvatar={uploadAvatar} />)

    const dialog = await toBotStep()
    expect(within(dialog).getByText('Everyone in Skinexa will see this name and portrait. You can change it anytime in settings.')).toBeTruthy()
    fireEvent.change(within(dialog).getByLabelText('Bot name'), { target: { value: 'Evelyn' } })
    fireEvent.change(within(dialog).getByLabelText('Handle (optional)'), { target: { value: 'evelyn' } })
    expect(within(dialog).getByText('Company bot handles must end with _bot.')).toBeTruthy()
    expect((within(dialog).getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(within(dialog).getByLabelText('Handle (optional)'), { target: { value: '@Evelyn_bot' } })
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Evelyn' }))
    expect(dialog.querySelector('[data-company-create-bot-preview]')).toBeTruthy()
    finishFrom(dialog)

    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1))
    expect(mutate.mock.calls[0]![0]).toEqual({
      action: 'create',
      requestId: expect.any(String),
      displayName: 'Skinexa',
      bot: { displayName: 'Evelyn', handle: 'evelyn_bot', avatarMxc: MXC }
    })
    expect(uploadAvatar).toHaveBeenCalledWith({ type: 'image/jpeg', bytes: expect.any(Uint8Array) })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ companyId: COMPANY }))
  })

  it('keeps the 1.1 request when the bot step is skipped', async () => {
    const mutate = vi.fn<TeamSpaceMutate>(async () => created())
    mount(<CompanyCreateDialog accountKey={ACCOUNT} blocked={false} mutate={mutate} onClose={vi.fn()} onCreated={vi.fn()} open />)

    const dialog = await toBotStep()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))

    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1))
    expect(mutate.mock.calls[0]![0]).not.toHaveProperty('bot')
  })

  it('completes setup when the handle is taken and leaves the notice to the workspace', async () => {
    const mutate = vi.fn<TeamSpaceMutate>(async () => created({ displayName: 'Evelyn', isNamed: true, handle: null,
      handleStatus: 'unavailable', avatarMxc: null, profileRevision: 1 }))

    const onClose = vi.fn()
    const onCreated = vi.fn()
    mount(<CompanyCreateDialog accountKey={ACCOUNT} blocked={false} mutate={mutate} onClose={onClose} onCreated={onCreated} open />)

    const dialog = await toBotStep()
    fireEvent.change(within(dialog).getByLabelText('Bot name'), { target: { value: 'Evelyn' } })
    fireEvent.change(within(dialog).getByLabelText('Handle (optional)'), { target: { value: 'evelyn_bot' } })
    finishFrom(dialog)

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ companyId: COMPANY })))
    expect(onClose).toHaveBeenCalled()
  })

  it('still creates the workspace when the portrait upload fails, without an avatar', async () => {
    const mutate = vi.fn<TeamSpaceMutate>(async () => created())
    const uploadAvatar = vi.fn(async () => { throw new Error('offline') })
    mount(<CompanyCreateDialog accountKey={ACCOUNT} blocked={false} mutate={mutate} onClose={vi.fn()} onCreated={vi.fn()} open uploadAvatar={uploadAvatar} />)

    const dialog = await toBotStep()
    fireEvent.change(within(dialog).getByLabelText('Bot name'), { target: { value: 'Evelyn' } })
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Mark' }))
    finishFrom(dialog)

    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1))
    expect(mutate.mock.calls[0]![0]).toMatchObject({ bot: { displayName: 'Evelyn' } })
    expect((mutate.mock.calls[0]![0] as { bot: object }).bot).not.toHaveProperty('avatarMxc')
  })
})

describe('Named bot DM intro', () => {
  it('draws portrait, name, handle badge, role, prompt and visibility, and lets the owner customize', async () => {
    putCompanyBotProfile(ACCOUNT, owner())
    mount(<CompanyBotDmIntro accountKey={ACCOUNT} companyId={COMPANY} />)

    const intro = screen.getByRole('region', { name: 'Evelyn' })
    expect(within(intro).getByText('@evelyn_bot')).toBeTruthy()
    expect(within(intro).getByText('Skinexa\'s assistant')).toBeTruthy()
    expect(within(intro).getByText('Ask Evelyn about work, tasks, or anything on your company board.')).toBeTruthy()
    expect(within(intro).getByText('Only you can see this chat. Your workspace owner sets Evelyn\'s name and instructions.')).toBeTruthy()
    // No committed portrait: the company's deterministic preset.
    expect(within(intro).getByTestId('company-bot-avatar-preset')).toBeTruthy()

    fireEvent.click(within(intro).getByRole('button', { name: 'Open company board' }))
    expect($companySpacePreferences.get()[companySpaceScope(ACCOUNT, COMPANY)]?.tab).toBe('board')

    fireEvent.click(within(intro).getByRole('button', { name: 'Customize bot' }))
    expect($teamSpaceSettingsOpen.get()).toEqual({ tab: 'ai', scope: companySpaceScope(ACCOUNT, COMPANY) })
  })

  it('offers members no customization', () => {
    putCompanyBotProfile(ACCOUNT, member())
    mount(<CompanyBotDmIntro accountKey={ACCOUNT} companyId={COMPANY} />)

    expect(screen.getByRole('region', { name: 'Evelyn' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Customize bot' })).toBeNull()
  })

  it.each([
    ['en', 'Skinexa Assistant'],
    ['vi', 'Trợ lý Skinexa'],
    ['ja', 'Skinexa アシスタント'],
    ['zh', 'Skinexa 助手'],
    ['zh-hant', 'Skinexa 助理']
  ])('falls back to the company default name in %s until the profile answers', (locale, name) => {
    mount(<CompanyBotDmIntro accountKey={ACCOUNT} companyId={COMPANY} />, locale)
    const copy = matrixCompanyBotCopy(locale)

    expect(screen.getByRole('region', { name })).toBeTruthy()
    expect(screen.getByText(copy.dmIntroRole('Skinexa'))).toBeTruthy()
    expect(screen.getByText(copy.dmIntroVisibility(name))).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Chief of Staff|\bCoS\b/u)
  })

  it.each(['light', 'dark'])('draws with theme tokens only in %s mode', theme => {
    document.documentElement.dataset.theme = theme
    putCompanyBotProfile(ACCOUNT, owner({ avatarMxc: MXC }))
    mount(<CompanyBotDmIntro accountKey={ACCOUNT} companyId={COMPANY} />)

    const intro = document.querySelector('[data-company-bot-dm-intro]')!
    expect(intro.querySelector('[style*="color"]')).toBeNull()
    expect(intro.querySelector('[data-company-bot-avatar="mxc"]')).toBeTruthy()
    delete document.documentElement.dataset.theme
  })

  it('repaints every surface when the owner saves a new name', async () => {
    putCompanyBotProfile(ACCOUNT, owner())
    mount(<CompanyBotDmIntro accountKey={ACCOUNT} companyId={COMPANY} />)

    act(() => putCompanyBotProfile(ACCOUNT, owner({ displayName: 'Ava', customDisplayName: 'Ava', profileRevision: 5 })))
    expect(await screen.findByRole('region', { name: 'Ava' })).toBeTruthy()
  })
})
