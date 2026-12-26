import { useStore } from '@nanostores/react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type {
  CompanyPeopleRolesResponse,
  CompanyPersonRoleEntry,
  MatrixCompanyMemberDescriptionPatchResult,
  MatrixCompanyMemberDescriptionUpdateInput,
  MatrixCompanyPeopleRolesBridge,
  MatrixCompanyPeopleRolesReadResult
} from '../../../shared/matrix-company-people-roles'
import { MatrixCompanyWorkspace } from '../company-workspace'
import { requestTeamSpaceIntent } from '../team-space/intents'
import { type CompanyPeopleRolesStore, createCompanyPeopleRolesStore } from '../team-space/people-roles-store'
import {
  CHANNEL_IDS,
  COMPANY_ID,
  OTHER_COMPANY_ID,
  platform,
  type Platform,
  REFS,
  resetTeamSpace,
  TestResizeObserver
} from '../team-space/test-support'

import { CompanyPeopleRolesProvider } from './context'
import { copies } from './copy'
import { CompanyPeopleRolesDialog } from './directory'
import { useTeamSpacePeopleRoles } from './team-space-entry'

vi.stubGlobal('ResizeObserver', TestResizeObserver)

beforeEach(() => resetTeamSpace())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const en = copies.en
const OWNER = { userId: '@minh:atum.example', deviceId: 'DEVICE' }
const DIGEST = 'a'.repeat(64)

function entry(memberRef: string, role: CompanyPersonRoleEntry['role'], extra: Partial<CompanyPersonRoleEntry> = {}): CompanyPersonRoleEntry {
  return { memberRef, role, channelLeadOf: [], title: null, reportsTo: null, descriptionRevision: 1, ...extra }
}

const PEOPLE: CompanyPersonRoleEntry[] = [
  entry(REFS.owner, 'owner', { title: 'Founder' }),
  entry(REFS.admin, 'admin', { channelLeadOf: [{ channelId: CHANNEL_IDS.general, revision: 1 }], reportsTo: REFS.owner }),
  entry(REFS.member, 'member', {
    title: 'Designer',
    reportsTo: REFS.admin,
    descriptionRevision: 3,
    channelLeadOf: [{ channelId: CHANNEL_IDS.general, revision: 1 }, { channelId: CHANNEL_IDS.ops, revision: 1 }]
  }),
  entry(REFS.other, 'member')
]

function roster(companyId: string, viewer: 'owner' | 'admin' | 'member', people = PEOPLE): CompanyPeopleRolesResponse {
  const memberRef = viewer === 'owner' ? REFS.owner : viewer === 'admin' ? REFS.admin : REFS.member

  return { schemaVersion: 1, companyId, viewer: { memberRef, role: viewer }, snapshotDigest: DIGEST, people }
}

function peopleBridge(options: {
  viewer?: 'owner' | 'admin' | 'member'
  read?: (companyId: string) => Promise<MatrixCompanyPeopleRolesReadResult>
  update?: (input: MatrixCompanyMemberDescriptionUpdateInput) => Promise<MatrixCompanyMemberDescriptionPatchResult>
} = {}) {
  const readAnswer = options.read ?? (async (companyId: string) => ({ outcome: 'ok' as const, data: roster(companyId, options.viewer ?? 'owner') }))
  const read = vi.fn((companyId: string, _identity?: { userId: string; deviceId: string }) => readAnswer(companyId))

  const updateAnswer = options.update ?? (async (input: MatrixCompanyMemberDescriptionUpdateInput) => ({
    outcome: 'ok' as const,
    companyId: input.companyId,
    description: {
      memberRef: input.memberRef,
      title: input.title === undefined ? null : input.title,
      reportsTo: input.reportsTo === undefined ? null : input.reportsTo,
      descriptionRevision: input.expectedRevision + 1
    }
  }))

  const updateDescription = vi.fn((input: MatrixCompanyMemberDescriptionUpdateInput, _identity?: { userId: string; deviceId: string }) =>
    updateAnswer(input))

  const bridge: MatrixCompanyPeopleRolesBridge = {
    read: (companyId, identity) => read(companyId, identity),
    updateDescription: (input, identity) => updateDescription(input, identity)
  }

  return { bridge, read, updateDescription }
}

const PROFILES = new Map([
  [REFS.owner, { displayName: 'Minh', handle: 'minh' }],
  [REFS.admin, { displayName: 'Bảo', handle: 'bao' }],
  [REFS.member, { displayName: 'Lan Nguyễn', handle: 'lan_nguyen' }]
])

const CHANNELS = new Map([[CHANNEL_IDS.general, 'general']])

function Harness({ onClose = () => {}, store }: { onClose?: () => void; store: CompanyPeopleRolesStore }) {
  const state = useStore(store.$state)

  return (
    <CompanyPeopleRolesDialog
      channelNames={CHANNELS}
      fallbackName="Someone"
      onClose={onClose}
      open
      profiles={PROFILES}
      state={state}
      store={store}
    />
  )
}

function mount(node: ReactNode, locale = 'en') {
  return render(<I18nProvider configClient={null} initialLocale={locale as never}>{node}</I18nProvider>)
}

async function loadedStore(bridge: MatrixCompanyPeopleRolesBridge) {
  const store = createCompanyPeopleRolesStore({ bridge })
  store.setScope(OWNER, COMPANY_ID, 7)
  await store.load()

  return store
}

const memberRow = (ref: string) => document.querySelector(`[data-people-roles-member="${ref}"]`) as HTMLElement

describe('People & roles directory', () => {
  it('draws names, server roles, channel leads and descriptive fields, never the opaque member reference', async () => {
    const { bridge } = peopleBridge()
    mount(<Harness store={await loadedStore(bridge)} />)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(en.title)).toBeTruthy()
    expect(within(dialog).getByText(en.subtitle)).toBeTruthy()
    expect(within(dialog).getByText('4 people')).toBeTruthy()

    const owner = memberRow(REFS.owner)
    expect(within(owner).getByText('Minh')).toBeTruthy()
    expect(within(owner).getByText(en.youBadge)).toBeTruthy()
    expect(owner.querySelector('[data-people-roles-role]')?.textContent).toBe('Owner')
    expect(within(owner).getByText('Founder')).toBeTruthy()
    expect(within(owner).getByText(en.noManagerSet)).toBeTruthy()

    const admin = memberRow(REFS.admin)
    expect(admin.querySelector('[data-people-roles-role]')?.textContent).toBe('Admin')
    expect(within(admin).getByText(en.channelLeadBadge)).toBeTruthy()
    expect(within(admin).getByText('Leads general')).toBeTruthy()
    expect(within(admin).getByText(en.noTitleSet)).toBeTruthy()
    expect(within(admin).getByText('Reports to Minh')).toBeTruthy()

    const member = memberRow(REFS.member)
    expect(within(member).getByText('Leads 2 channels')).toBeTruthy()
    expect(within(member).getByText('Reports to Bảo')).toBeTruthy()

    // No profile facts: the generic name, never the reference.
    const other = memberRow(REFS.other)
    expect(within(other).getByText('Someone')).toBeTruthy()
    expect(dialog.textContent).not.toContain(REFS.other)
    expect(dialog.textContent).not.toContain(REFS.owner)
  })

  it('offers editing to owners and admins only, and says so to members', async () => {
    const owner = peopleBridge({ viewer: 'owner' })
    const view = mount(<Harness store={await loadedStore(owner.bridge)} />)
    await screen.findByRole('dialog')
    expect(document.querySelectorAll('[data-people-roles-edit]')).toHaveLength(4)
    expect(screen.getByRole('button', { name: `${en.editRoleDetailsAction}: Lan Nguyễn` }).textContent).toBe(en.editAction)
    expect(document.querySelector('[data-people-roles-read-only]')).toBeNull()
    view.unmount()

    const member = peopleBridge({ viewer: 'member' })
    mount(<Harness store={await loadedStore(member.bridge)} />)
    await screen.findByRole('dialog')
    expect(document.querySelectorAll('[data-people-roles-edit]')).toHaveLength(0)
    expect(screen.getByText(en.readOnlyHint)).toBeTruthy()
  })

  it('filters and searches with counts, and tells a search miss from an empty filter', async () => {
    const { bridge } = peopleBridge({
      read: async companyId => ({ outcome: 'ok', data: roster(companyId, 'owner', PEOPLE.map(person => ({ ...person, channelLeadOf: [] }))) })
    })

    mount(<Harness store={await loadedStore(bridge)} />)
    await screen.findByRole('dialog')

    fireEvent.click(screen.getByRole('button', { name: en.filterAdmins }))
    expect(screen.getByText('Showing 2 of 4')).toBeTruthy()
    expect(memberRow(REFS.member)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: en.filterChannelLeads }))
    expect(screen.getByText(en.filterEmptyTitle)).toBeTruthy()
    expect(screen.getByText(en.filterEmptyBody)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: en.filterAll }))
    fireEvent.change(screen.getByRole('searchbox', { name: en.searchPlaceholder }), { target: { value: 'designer' } })
    expect(screen.getByText('Showing 1 of 4')).toBeTruthy()
    expect(memberRow(REFS.member)).toBeTruthy()

    fireEvent.change(screen.getByRole('searchbox', { name: en.searchPlaceholder }), { target: { value: 'nobody-here' } })
    expect(screen.getByText(en.searchEmptyTitle)).toBeTruthy()
    expect(screen.getByText(en.searchEmptyBody)).toBeTruthy()
  })

  it('shows the zero-member empty state', async () => {
    const { bridge } = peopleBridge({ read: async companyId => ({ outcome: 'ok', data: roster(companyId, 'owner', []) }) })
    mount(<Harness store={await loadedStore(bridge)} />)
    expect(await screen.findByText(en.emptyTitle)).toBeTruthy()
    expect(screen.getByText(en.emptyBody)).toBeTruthy()
  })

  it('keeps the last roster visible under a stale banner when a refresh fails, never an empty list', async () => {
    let fail = false

    const { bridge, read } = peopleBridge({
      read: async companyId => (fail ? { outcome: 'unavailable' } : { outcome: 'ok', data: roster(companyId, 'owner') })
    })

    mount(<Harness store={await loadedStore(bridge)} />)
    await screen.findByRole('dialog')
    fail = true
    fireEvent.click(screen.getByRole('button', { name: en.refreshAction }))
    expect(await screen.findByText(en.staleBanner)).toBeTruthy()
    expect(memberRow(REFS.owner)).toBeTruthy()
    expect(screen.queryByText(en.emptyTitle)).toBeNull()

    fail = false
    fireEvent.click(within(document.querySelector('[data-people-roles-stale]') as HTMLElement).getByRole('button', { name: en.refreshAction }))
    await waitFor(() => expect(screen.queryByText(en.staleBanner)).toBeNull())
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('shows a cold failure card with Try again, and the loading line before any roster', async () => {
    let answer: MatrixCompanyPeopleRolesReadResult = { outcome: 'unavailable' }
    const { bridge } = peopleBridge({ read: async () => answer })
    const store = await loadedStore(bridge)
    mount(<Harness store={store} />)

    expect(await screen.findByText(en.loadFailedTitle)).toBeTruthy()
    expect(screen.getByText(en.loadFailedBody)).toBeTruthy()
    answer = { outcome: 'ok', data: roster(COMPANY_ID, 'owner') }
    fireEvent.click(screen.getByRole('button', { name: en.retryAction }))
    await waitFor(() => expect(memberRow(REFS.owner)).toBeTruthy())

    cleanup()
    const pending = createCompanyPeopleRolesStore({ bridge: { read: () => new Promise(() => {}), updateDescription: vi.fn() } })
    pending.setScope(OWNER, COMPANY_ID, 7)
    void pending.load()
    mount(<Harness store={pending} />)
    expect(await screen.findByText(en.loading)).toBeTruthy()
  })

  it('reads in the window language', async () => {
    const { bridge } = peopleBridge()
    mount(<Harness store={await loadedStore(bridge)} />, 'vi')
    expect(await screen.findByText(copies.vi.title)).toBeTruthy()
    expect(screen.getByText('Báo cáo cho Minh')).toBeTruthy()
  })
})

describe('People & roles editor', () => {
  async function openEditor(bridge: MatrixCompanyPeopleRolesBridge, name = 'Lan Nguyễn', onClose = () => {}) {
    const store = await loadedStore(bridge)
    mount(<Harness onClose={onClose} store={store} />)
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: `${en.editRoleDetailsAction}: ${name}` }))

    return { store, editor: document.querySelector('[data-company-people-roles-editor]') as HTMLElement }
  }

  const titleField = () => screen.getByLabelText(en.titleLabel) as HTMLInputElement
  const save = () => fireEvent.click(screen.getByRole('button', { name: en.saveAction }))

  it('keeps the role read-only and explains that title and reporting line grant nothing', async () => {
    const { bridge } = peopleBridge()
    const { editor } = await openEditor(bridge)

    expect(within(editor).getByText(en.editorTitle)).toBeTruthy()
    expect(within(editor).getByText(en.membershipRoleLabel)).toBeTruthy()
    expect(within(editor).getByText(en.membershipRoleReadOnlyNote)).toBeTruthy()
    expect(within(editor).getByText(en.descriptiveOnlyHint)).toBeTruthy()
    expect(within(editor).getByText(en.titleHelper)).toBeTruthy()
    expect(within(editor).getByText(en.reportsToHelper)).toBeTruthy()
    expect(titleField().value).toBe('Designer')
    expect(titleField().placeholder).toBe(en.titlePlaceholder)
    expect(within(editor).queryByRole('combobox')).toBeNull()
  })

  it('never calls the server for a no-op, an over-long title or unsupported characters', async () => {
    const { bridge, updateDescription } = peopleBridge()
    await openEditor(bridge)

    save()
    expect(await screen.findByText(en.errorNoChanges)).toBeTruthy()

    fireEvent.change(titleField(), { target: { value: 'x'.repeat(161) } })
    expect(screen.getByText(en.errorTitleTooLong)).toBeTruthy()
    save()

    fireEvent.change(titleField(), { target: { value: 'Bad‮title' } })
    expect(screen.getByText(en.errorInvalidCharacters)).toBeTruthy()
    save()

    expect(updateDescription).not.toHaveBeenCalled()
  })

  it('sends only the changed fields with the revision it was based on, and closes the editor on success', async () => {
    const { bridge, updateDescription } = peopleBridge()
    await openEditor(bridge)

    fireEvent.change(titleField(), { target: { value: '  Lead   Designer ' } })
    save()

    await waitFor(() => expect(document.querySelector('[data-company-people-roles-directory]')).toBeTruthy())
    expect(updateDescription).toHaveBeenCalledTimes(1)
    expect(updateDescription.mock.calls[0]![0]).toEqual({ companyId: COMPANY_ID, memberRef: REFS.member, expectedRevision: 3, title: 'Lead Designer' })
    expect(within(memberRow(REFS.member)).getByText('Lead Designer')).toBeTruthy()
  })

  it('clears a title to nothing with Clear', async () => {
    const { bridge, updateDescription } = peopleBridge()
    await openEditor(bridge)

    fireEvent.click(screen.getByRole('button', { name: en.clearFieldAction }))
    expect(titleField().value).toBe('')
    save()
    await waitFor(() => expect(updateDescription).toHaveBeenCalledTimes(1))
    expect(updateDescription.mock.calls[0]![0]).toEqual({ companyId: COMPANY_ID, memberRef: REFS.member, expectedRevision: 3, title: null })
  })

  it('keeps the active manager option mounted after End and a manual scroll', async () => {
    const people = [...PEOPLE, ...Array.from({ length: 100 }, (_, index) => entry(`extra-${index}`, 'member'))]
    const { bridge } = peopleBridge({ read: async id => ({ outcome: 'ok', data: roster(id, 'owner', people) }) })
    const { editor } = await openEditor(bridge)
    fireEvent.click(within(editor).getByRole('button', { name: en.reportsToChangeAction }))
    const picker = within(editor).getByRole('listbox')
    const search = within(editor).getByRole('searchbox')
    fireEvent.keyDown(search, { key: 'End' })
    fireEvent.scroll(picker, { target: { scrollTop: 300 } })
    const active = document.getElementById(search.getAttribute('aria-activedescendant')!)
    expect(active?.getAttribute('aria-posinset')).toBe(String(people.length))
    expect(within(picker).getAllByRole('option').length).toBeLessThan(people.length)
  })

  it('picks a manager from the other members only, and removes one', async () => {
    const { bridge, updateDescription } = peopleBridge()
    const { editor } = await openEditor(bridge)

    expect(within(editor).getByText('Bảo')).toBeTruthy()
    fireEvent.click(within(editor).getByRole('button', { name: en.reportsToChangeAction }))
    const picker = within(editor).getByRole('listbox', { name: en.reportsToPickerTitle })
    const options = within(picker).getAllByRole('option').map(option => option.textContent)

    expect(options[0]).toBe(en.reportsToNoneOption)
    expect(options.some(option => option?.includes('Lan Nguyễn'))).toBe(false)
    expect(options.some(option => option?.startsWith('Minh'))).toBe(true)

    fireEvent.change(within(editor).getByRole('searchbox', { name: en.reportsToPickerSearchPlaceholder }), { target: { value: 'min' } })
    fireEvent.click(within(picker).getByRole('option', { name: /^Minh/u }))
    expect(editor.querySelector('[data-people-roles-manager]')?.textContent).toBe('Minh')

    fireEvent.click(within(editor).getByRole('button', { name: en.removeManagerAction }))
    expect(editor.querySelector('[data-people-roles-manager]')?.textContent).toBe(en.reportsToNoneOption)
    expect(within(editor).getByRole('button', { name: en.reportsToSelectAction })).toBeTruthy()

    save()
    await waitFor(() => expect(updateDescription).toHaveBeenCalledTimes(1))
    expect(updateDescription.mock.calls[0]![0]).toEqual({ companyId: COMPANY_ID, memberRef: REFS.member, expectedRevision: 3, reportsTo: null })
  })

  it('saves once however often Save is pressed', async () => {
    let finish: (value: MatrixCompanyMemberDescriptionPatchResult) => void = () => {}
    const { bridge, updateDescription } = peopleBridge({ update: () => new Promise(resolve => { finish = resolve }) })
    await openEditor(bridge)

    fireEvent.change(titleField(), { target: { value: 'Lead' } })
    save()
    expect(await screen.findByRole('button', { name: en.savingAction })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.savingAction }))
    fireEvent.submit(document.querySelector('[data-company-people-roles-editor]')!)
    expect(updateDescription).toHaveBeenCalledTimes(1)

    await act(async () => finish({
      outcome: 'ok',
      companyId: COMPANY_ID,
      description: { memberRef: REFS.member, title: 'Lead', reportsTo: REFS.admin, descriptionRevision: 4 }
    }))
    await waitFor(() => expect(document.querySelector('[data-company-people-roles-directory]')).toBeTruthy())
  })

  function conflicting() {
    const peers = peopleBridge()

    peers.updateDescription.mockImplementationOnce(async () => ({
      outcome: 'conflict' as const,
      scope: 'description' as const,
      current: { memberRef: REFS.member, title: 'Principal Designer', reportsTo: REFS.owner, descriptionRevision: 9 }
    }))

    return peers
  }

  it('on a conflict says so, holds Save, and rebases only the user-changed fields onto the newer version when asked', async () => {
    const { bridge, updateDescription } = conflicting()
    const { editor } = await openEditor(bridge)

    fireEvent.change(titleField(), { target: { value: 'Lead' } })
    save()
    expect(await screen.findByText(en.errorConflictUpdated)).toBeTruthy()
    expect((screen.getByRole('button', { name: en.saveAction }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.submit(editor)
    expect(updateDescription).toHaveBeenCalledTimes(1)

    fireEvent.click(within(editor).getByRole('button', { name: en.conflictKeepMyChangesAction }))
    expect(screen.queryByText(en.errorConflictUpdated)).toBeNull()
    expect(titleField().value).toBe('Lead')
    // Untouched manager adopts the colleague's newer assignment (Minh), never overwriting it back to Bảo.
    expect(editor.querySelector('[data-people-roles-manager]')?.textContent).toBe('Minh')
    save()
    await waitFor(() => expect(updateDescription).toHaveBeenCalledTimes(2))
    expect(updateDescription.mock.calls[1]![0]).toEqual({
      companyId: COMPANY_ID, memberRef: REFS.member, expectedRevision: 9, title: 'Lead'
    })
  })

  it('on a conflict keeps edits made while reviewing the conflict (such as Remove manager) when clicking Keep my changes', async () => {
    const { bridge, updateDescription } = conflicting()
    const { editor } = await openEditor(bridge)

    fireEvent.change(titleField(), { target: { value: 'Lead' } })
    save()
    expect(await screen.findByText(en.errorConflictUpdated)).toBeTruthy()

    // While reviewing the 409 conflict, the user also removes the manager before clicking Keep my changes.
    fireEvent.click(within(editor).getByRole('button', { name: en.removeManagerAction }))
    expect(editor.querySelector('[data-people-roles-manager]')?.textContent).toBe(en.reportsToNoneOption)

    fireEvent.click(within(editor).getByRole('button', { name: en.conflictKeepMyChangesAction }))
    expect(screen.queryByText(en.errorConflictUpdated)).toBeNull()
    expect(titleField().value).toBe('Lead')
    expect(editor.querySelector('[data-people-roles-manager]')?.textContent).toBe(en.reportsToNoneOption)

    save()
    await waitFor(() => expect(updateDescription).toHaveBeenCalledTimes(2))
    expect(updateDescription.mock.calls[1]![0]).toEqual({
      companyId: COMPANY_ID, memberRef: REFS.member, expectedRevision: 9, title: 'Lead', reportsTo: null
    })
  })

  it('on a conflict treats Keep my changes as a no-op when the colleague already saved the same title', async () => {
    const { bridge, updateDescription } = conflicting()
    const { editor } = await openEditor(bridge)

    fireEvent.change(titleField(), { target: { value: 'Principal Designer' } })
    save()
    fireEvent.click(await within(editor).findByRole('button', { name: en.conflictKeepMyChangesAction }))
    expect(await screen.findByText(en.errorNoChanges)).toBeTruthy()
    expect(editor.querySelector('[data-people-roles-manager]')?.textContent).toBe('Minh')
    save()
    expect(updateDescription).toHaveBeenCalledTimes(1)
  })

  it('lets keyboard-only users navigate and select a manager with Arrow keys, Enter, and Escape', async () => {
    const { bridge, updateDescription } = peopleBridge()
    const { editor } = await openEditor(bridge)

    fireEvent.click(within(editor).getByRole('button', { name: en.reportsToChangeAction }))
    const picker = editor.querySelector<HTMLElement>('[data-people-roles-picker]')!
    const search = within(picker).getByRole('searchbox', { name: en.reportsToPickerSearchPlaceholder })

    // Escape closes the picker without submitting the editor.
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(editor.querySelector('[data-people-roles-picker]')).toBeNull()
    expect(updateDescription).not.toHaveBeenCalled()

    // Reopen, arrow down to Minh (option 1 after "No manager"), and press Enter to select.
    fireEvent.click(within(editor).getByRole('button', { name: en.reportsToChangeAction }))
    const reopenedSearch = within(editor.querySelector<HTMLElement>('[data-people-roles-picker]')!).getByRole(
      'searchbox',
      { name: en.reportsToPickerSearchPlaceholder }
    )

    fireEvent.keyDown(reopenedSearch, { key: 'ArrowDown' })
    fireEvent.keyDown(reopenedSearch, { key: 'Enter' })

    expect(editor.querySelector('[data-people-roles-picker]')).toBeNull()
    expect(editor.querySelector('[data-people-roles-manager]')?.textContent).toBe('Minh')
    expect(updateDescription).not.toHaveBeenCalled()

    save()
    await waitFor(() => expect(updateDescription).toHaveBeenCalledTimes(1))
    expect(updateDescription.mock.calls[0]![0]).toEqual({
      companyId: COMPANY_ID, memberRef: REFS.member, expectedRevision: 3, reportsTo: REFS.owner
    })
  })

  it('hides the entry point while an authority-change refresh is in flight and keeps the stale roster on transient error', async () => {
    let finishRefresh!: (result: MatrixCompanyPeopleRolesReadResult) => void
    const peers = peopleBridge()

    peers.read.mockImplementationOnce(async () => ({ outcome: 'ok', data: roster(COMPANY_ID, 'owner') }))
    peers.read.mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve }))

    function EntryProbe({ authorityGeneration }: { authorityGeneration: number }) {
      const entry = useTeamSpacePeopleRoles({
        authorityGeneration,
        channels: [],
        companyId: COMPANY_ID,
        fallbackName: 'Someone',
        roster: []
      })

      return entry.menuEntry ? <button onClick={entry.menuEntry.onOpen} type="button">{entry.menuEntry.label}</button> : null
    }

    const { rerender } = render(
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyPeopleRolesProvider bridge={peers.bridge} owner={OWNER}>
          <EntryProbe authorityGeneration={1} />
        </CompanyPeopleRolesProvider>
      </I18nProvider>
    )

    expect(await screen.findByRole('button', { name: en.title })).toBeTruthy()

    // Authority generation advances -> refresh starts -> entry hides while access is rechecked.
    rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyPeopleRolesProvider bridge={peers.bridge} owner={OWNER}>
          <EntryProbe authorityGeneration={2} />
        </CompanyPeopleRolesProvider>
      </I18nProvider>
    )
    await waitFor(() => expect(peers.read).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('button', { name: en.title })).toBeNull()

    // Transient 503 preserves the retained stale roster so the entry returns cleanly.
    await act(async () => finishRefresh({ outcome: 'unavailable' }))
    expect(await screen.findByRole('button', { name: en.title })).toBeTruthy()
  })

  it('on a conflict can take the newer version into the form instead', async () => {
    const { bridge, updateDescription } = conflicting()
    const { editor } = await openEditor(bridge)

    fireEvent.change(titleField(), { target: { value: 'Lead' } })
    save()
    fireEvent.click(await within(editor).findByRole('button', { name: en.conflictUseLatestAction }))
    expect(titleField().value).toBe('Principal Designer')
    expect(editor.querySelector('[data-people-roles-manager]')?.textContent).toBe('Minh')

    save()
    expect(await screen.findByText(en.errorNoChanges)).toBeTruthy()
    fireEvent.change(titleField(), { target: { value: 'Staff Designer' } })
    save()
    await waitFor(() => expect(updateDescription).toHaveBeenCalledTimes(2))
    expect(updateDescription.mock.calls[1]![0]).toEqual({ companyId: COMPANY_ID, memberRef: REFS.member, expectedRevision: 9, title: 'Staff Designer' })
  })

  it.each([
    ['rate_limited', en.errorRateLimited],
    ['unauthenticated', en.errorReauth],
    ['unavailable', en.errorSaveFailed],
    ['too_large', en.errorTitleTooLong]
  ] as const)('shows the locked words for %s and keeps the form', async (outcome, words) => {
    const { bridge } = peopleBridge({ update: async () => ({ outcome }) })
    await openEditor(bridge)

    fireEvent.change(titleField(), { target: { value: 'Lead' } })
    save()
    expect(await screen.findByText(words)).toBeTruthy()
    expect(titleField().value).toBe('Lead')
  })

  it('names an invalid manager', async () => {
    const { bridge } = peopleBridge({ update: async () => ({ outcome: 'invalid' }) })
    const { editor } = await openEditor(bridge)

    fireEvent.click(within(editor).getByRole('button', { name: en.reportsToChangeAction }))
    fireEvent.click(within(editor).getByRole('option', { name: /^Minh/u }))
    save()
    expect(await screen.findByText(en.errorInvalidManager)).toBeTruthy()
  })

  it.each(['denied', 'not_found'] as const)('closes everything when a save is refused with %s', async outcome => {
    const onClose = vi.fn()
    const { bridge } = peopleBridge({ update: async () => ({ outcome }) })
    const { store } = await openEditor(bridge, 'Lan Nguyễn', onClose)

    fireEvent.change(titleField(), { target: { value: 'Lead' } })
    save()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(store.getState().people).toEqual([])
    expect(store.getState().status).toBe(outcome === 'denied' ? 'denied' : 'disabled')
  })
})

describe('People & roles inside Team Space', () => {
  function teamSpace(source: Platform, bridge: MatrixCompanyPeopleRolesBridge, owner: typeof OWNER | null = OWNER, show = true) {
    return (
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyPeopleRolesProvider bridge={bridge} owner={owner}>
          {show && (
            <MatrixCompanyWorkspace accountKey="account-a" bridge={source.bridge} ensureDefaultChannels={false}
              onOpenChannel={vi.fn(async () => {})} overviewFallback />
          )}
        </CompanyPeopleRolesProvider>
      </I18nProvider>
    )
  }

  const trigger = () => document.querySelector('[data-matrix-company-menu-trigger]') as HTMLElement

  function openMenu() {
    fireEvent.keyDown(trigger(), { key: 'Enter' })
  }

  const entryItem = () => screen.queryByRole('menuitem', { name: en.title })
  const directory = () => document.querySelector('[data-company-people-roles]')

  async function openDirectory() {
    await waitFor(() => {
      openMenu()
      expect(entryItem()).toBeTruthy()
    })
    fireEvent.click(entryItem()!)
    await waitFor(() => expect(directory()).toBeTruthy())
  }

  it('adds People & roles to the company menu only once the roster is authoritative', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => { release = resolve })

    const { bridge, read } = peopleBridge({
      read: async companyId => {
        await gate

        return { outcome: 'ok', data: roster(companyId, 'owner') }
      }
    })

    render(teamSpace(platform(), bridge))
    await screen.findByRole('button', { name: 'Open # general' })
    await waitFor(() => expect(read).toHaveBeenCalledWith(COMPANY_ID, OWNER))
    openMenu()
    expect(await screen.findByRole('menuitem', { name: /Company overview/u })).toBeTruthy()
    expect(entryItem()).toBeNull()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    await act(async () => release())
    await openDirectory()
    expect(within(directory() as HTMLElement).getByText('Minh')).toBeTruthy()
  })

  it('keeps the People & roles dialog and unsaved editor draft open when pressing Escape inside the manager picker', async () => {
    const { bridge } = peopleBridge()

    render(teamSpace(platform(), bridge))
    await screen.findByRole('button', { name: 'Open # general' })
    await openDirectory()

    const lanRow = memberRow(REFS.member)
    fireEvent.click(lanRow.querySelector<HTMLElement>('[data-people-roles-edit]')!)

    const editor = await waitFor(() => {
      const form = document.querySelector<HTMLElement>('[data-company-people-roles-editor]')
      expect(form).toBeTruthy()
      return form!
    })
    const titleInput = within(editor).getByLabelText(en.titleLabel) as HTMLInputElement
    fireEvent.change(titleInput, { target: { value: 'Unsaved Draft Title' } })
    fireEvent.click(within(editor).getByRole('button', { name: en.reportsToChangeAction }))

    const picker = editor.querySelector<HTMLElement>('[data-people-roles-picker]')!
    const search = within(picker).getByRole('searchbox', { name: en.reportsToPickerSearchPlaceholder })

    // Escape closes ONLY the manager picker — the Radix dialog and unsaved draft MUST stay open!
    fireEvent.keyDown(search, { key: 'Escape' })
    await waitFor(() => expect(editor.querySelector('[data-people-roles-picker]')).toBeNull())
    expect(directory()).toBeTruthy()
    expect((within(editor).getByLabelText(en.titleLabel) as HTMLInputElement).value).toBe('Unsaved Draft Title')
  })

  it.each([
    ['denied', 'denied'],
    ['disabled', 'not_found'],
    ['cold error', 'unavailable']
  ] as const)('never offers People & roles while %s', async (_label, outcome) => {
    const { bridge, read } = peopleBridge({ read: async () => ({ outcome }) })

    render(teamSpace(platform(), bridge))
    await screen.findByRole('button', { name: 'Open # general' })
    await waitFor(() => expect(read).toHaveBeenCalled())
    openMenu()
    expect(await screen.findByRole('menuitem', { name: /Company overview/u })).toBeTruthy()
    expect(entryItem()).toBeNull()
  })

  it('closes when the user leaves Team Space and does not reopen on return', async () => {
    const { bridge } = peopleBridge()
    const source = platform()
    const view = render(teamSpace(source, bridge))
    await screen.findByRole('button', { name: 'Open # general' })
    await openDirectory()

    view.rerender(teamSpace(source, bridge, OWNER, false))
    expect(directory()).toBeNull()

    view.rerender(teamSpace(source, bridge, OWNER, true))
    await screen.findByRole('button', { name: 'Open # general' })
    expect(directory()).toBeNull()
  })

  it('closes on sign-out and on switching accounts', async () => {
    const { bridge } = peopleBridge()
    const source = platform()
    const view = render(teamSpace(source, bridge))
    await screen.findByRole('button', { name: 'Open # general' })
    await openDirectory()

    view.rerender(teamSpace(source, bridge, null))
    await waitFor(() => expect(directory()).toBeNull())

    view.rerender(teamSpace(source, bridge, OWNER))
    await openDirectory()
    view.rerender(teamSpace(source, bridge, { userId: '@someone-else:atum.example', deviceId: 'OTHER' }))
    await waitFor(() => expect(directory()).toBeNull())
  })

  it('closes when the user switches company', async () => {
    const { bridge, read } = peopleBridge()
    const source = platform({ companies: [{ id: COMPANY_ID, displayName: 'Atum Studio' }, { id: OTHER_COMPANY_ID, displayName: 'Beta Works' }] })
    render(teamSpace(source, bridge))
    await screen.findByRole('button', { name: 'Open # general' })
    await openDirectory()

    // Switching company from the window (a shortcut, a notification): the directory goes with the old company.
    act(() => requestTeamSpaceIntent({ kind: 'switch-company', to: { slot: 2 } }))
    await waitFor(() => expect(read).toHaveBeenCalledWith(OTHER_COMPANY_ID, OWNER))
    expect(directory()).toBeNull()
  })

  it('closes on a 403 or 404 from a refresh', async () => {
    let answer: MatrixCompanyPeopleRolesReadResult | undefined
    const { bridge } = peopleBridge({ read: async companyId => answer ?? { outcome: 'ok', data: roster(companyId, 'owner') } })
    render(teamSpace(platform(), bridge))
    await screen.findByRole('button', { name: 'Open # general' })
    await openDirectory()

    answer = { outcome: 'denied' }
    fireEvent.click(within(directory() as HTMLElement).getByRole('button', { name: en.refreshAction }))
    await waitFor(() => expect(directory()).toBeNull())
    openMenu()
    expect(await screen.findByRole('menuitem', { name: /Company overview/u })).toBeTruthy()
    expect(entryItem()).toBeNull()
  })

  it('draws nothing without the native bridge', async () => {
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyPeopleRolesProvider bridge={undefined} owner={OWNER}>
          <MatrixCompanyWorkspace accountKey="account-a" bridge={platform().bridge} ensureDefaultChannels={false}
            onOpenChannel={vi.fn(async () => {})} overviewFallback />
        </CompanyPeopleRolesProvider>
      </I18nProvider>
    )
    await screen.findByRole('button', { name: 'Open # general' })
    openMenu()
    expect(await screen.findByRole('menuitem', { name: /Company overview/u })).toBeTruthy()
    expect(entryItem()).toBeNull()
  })
})
