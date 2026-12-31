import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { atom } from 'nanostores'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $accountConnections, resetAccountConnections } from '@/app/connections/store'
import { openWorkPreferences } from '@/app/work/settings-navigation'
import { $work, $workActive, resetWorkStoreForTests, setWorkActive } from '@/app/work/store'
import { I18nProvider } from '@/i18n'

import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../shared/account-connections'
import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import { MATRIX_SETTINGS_DESTINATIONS } from '../../shared/matrix-settings-revamp-copy'
import { parseMatrixWorkRequest } from '../../shared/matrix-work'

import { $assistantCard } from './assistant-card/store'
import { $matrixDriveGroupBy, $matrixDriveLayout, setMatrixDriveGroupBy, setMatrixDriveLayout } from './drive-finder'
import { scenarioSnapshot } from './playground/fixtures'
import {
  type MatrixSettingsPane,
  resolveSettingsSection,
  SETTINGS_APP_SECTIONS,
  SETTINGS_ENTRANCES,
  SETTINGS_INDEX,
  SETTINGS_INVENTORY,
  SETTINGS_LEGACY_ROUTES,
  SETTINGS_SCREEN_SECTIONS,
  SETTINGS_SEARCH_ALIASES,
  SETTINGS_WORK_LINKS,
  settingsGroupOf,
  type SettingsSectionId
} from './settings-index'
import { settingsIndexCopy } from './settings-index-copy'
import {
  $matrixSettingsRequest,
  $teamSpaceSettingsOpen,
  $teamSpaceSettingsSummary,
  $workSettingsTrip,
  endWorkSettingsTrip,
  requestMatrixSettings
} from './settings-requests'
import { MatrixSettingsSheet } from './settings-sheet'
import { $matrixStoreShelfRequest } from './store/top-up'
import { teamSpaceAccountKey } from './team-space/keys'

// The composed controls are mocked to a button each; the inventory looks for the marker around it.
vi.mock('./app-bots/settings', () => ({ AppBotSettings: () => <button>Installed apps</button> }))
vi.mock('./cloud-device-settings', () => ({ MatrixCloudDeviceSettings: () => <button>Cloud devices</button> }))
vi.mock('./desktop-settings', () => ({
  $matrixFeedbackOpen: atom(false),
  MatrixDesktopSettings: () => <button>Feedback</button>,
  MatrixReportingSettings: () => <button>Share usage data</button>,
  MatrixUpdateSettings: () => <button>Software update</button>
}))
vi.mock('./display-settings', () => ({
  MatrixDisplaySettings: () => <button>Display controls</button>,
  MatrixNotificationSettings: () => <button>Notification controls</button>,
  useMatrixDisplaySetting: () => ({
    change: vi.fn(async () => true),
    copy: { failed: 'Failed', waiting: 'Waiting', readonly: 'Read only' },
    disabled: false,
    notice: null,
    readonly: false
  })
}))
vi.mock('./domain', () => ({
  AssistantRepair: () => <button>Repair assistant</button>,
  DomainIdentity: () => <button>Technical identity</button>
}))
vi.mock('./founder/contact-us', () => ({ FounderContactUs: () => <button>Contact Atum</button> }))
vi.mock('./google-connection-settings', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  MatrixGoogleConnectionSettings: () => <button>Google connection</button>
}))
vi.mock('./ignored-people', () => ({ IgnoredPeople: () => <button>Blocked people</button> }))
vi.mock('./keep-awake-settings', () => ({ MatrixKeepAwakeSettings: () => <button>Keep awake</button> }))
vi.mock('./language', () => ({ MatrixLanguageSettings: () => <button>Language</button> }))
vi.mock('./legal-settings', () => ({
  MatrixDeleteAccount: () => <button>Request account deletion</button>,
  MatrixLegalSettings: () => <button>Legal</button>
}))
vi.mock('./login-startup-settings', () => ({ MatrixLoginStartupSettings: () => <button>Start at login</button> }))
vi.mock('./notification-policy-settings', () => ({ MatrixNotificationPolicySettings: () => <button>Quiet hours</button> }))
vi.mock('./security-panel', () => ({
  DevicesPanel: () => <button>Trusted devices</button>,
  RecoveryKeyPanel: () => <button>Recovery key</button>
}))
vi.mock('./store/protons-pane', () => ({ MatrixProtonsPane: () => <button>Wallet activity</button> }))
vi.mock('./video-consent-settings', () => ({ VideoConsentSettings: () => <button>Video consent</button> }))
vi.mock('./browser-import-settings', () => ({ MatrixBrowserImportSettings: () => <button>Browser import</button> }))
vi.mock('./knowledge-sources-settings', () => ({ MatrixKnowledgeSourcesSettings: () => <button>Knowledge sources</button> }))
vi.mock('@/app/connections/connections-section', () => ({
  AccountSubscriptionsSection: () => <button>Plans</button>,
  AccountToolsSection: () => <button>Home tools</button>
}))
vi.mock('@/app/work/work-settings', () => ({ MatrixWorkSettings: () => <button>Work on this Mac</button> }))
vi.mock('./workplace', () => ({
  workplacePageText: (page: string) => ({ title: page, help: 'Existing page' })
}))
vi.mock('./workplace-nav', () => ({ workplaceDeveloperPages: () => ['scheduled'] }))

const commands = vi.hoisted(() => ({ run: vi.fn(async () => undefined) }))

vi.mock('./text-document-actions', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runMatrixCommand: commands.run
}))

const base = scenarioSnapshot('chat')

const snapshot: MatrixSnapshot = {
  ...base,
  displayPreferences: {
    appearance: { value: 'system', writable: true },
    textSize: { value: 100, writable: true },
    shareActivity: { value: true, writable: true }
  }
}

const protons = {
  data: { state: 'unavailable' },
  history: { state: 'idle' },
  onLoadMore: () => {}
} as unknown as React.ComponentProps<typeof MatrixSettingsSheet>['protons']

function Harness({
  initial = 'general',
  onClosed,
  onOpenTeamSpace,
  state = snapshot
}: {
  initial?: MatrixSettingsPane
  onClosed?(): void
  onOpenTeamSpace?(): void
  state?: MatrixSnapshot
}) {
  const [pane, setPane] = useState<MatrixSettingsPane>(initial)

  return (
    <MatrixSettingsSheet
      cloudOnly={false}
      fail={() => {}}
      onClose={() => onClosed?.()}
      onEditProfile={() => {}}
      onOpenAdvancedPage={() => {}}
      onOpenTeamSpace={onOpenTeamSpace}
      onPaneChange={setPane}
      open
      pane={pane}
      protons={protons}
      snapshot={state}
    />
  )
}

function view(node: React.ReactNode) {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      {node}
    </I18nProvider>
  )
}

const english = settingsIndexCopy('en')
const heading = () => screen.getByRole('dialog').querySelector('h2')?.textContent
const selected = () => screen.getByRole('navigation').querySelector('[aria-current="page"]')?.getAttribute('data-matrix-settings-pane')

beforeEach(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  window.atumMatrix = {
    command: vi.fn(async () => []),
    openLink: vi.fn(async () => undefined),
    pages: {},
    retry: vi.fn(async () => undefined)
  } as unknown as MatrixUiBridge
})

afterEach(() => {
  cleanup()
  commands.run.mockClear()
  $assistantCard.set(null)
  $teamSpaceSettingsSummary.set(null)
  $teamSpaceSettingsOpen.set(null)
  $matrixSettingsRequest.set(null)
  $matrixStoreShelfRequest.set(null)
  resetWorkStoreForTests()
  endWorkSettingsTrip()
  Reflect.deleteProperty(window, 'atumMatrix')
})

describe('the index contract', () => {
  it('lists every section exactly once: App first, then Screens', () => {
    const all = SETTINGS_INDEX.flatMap(group => [...group.sections])

    expect(all).toEqual([...SETTINGS_APP_SECTIONS, ...SETTINGS_SCREEN_SECTIONS])
    expect(new Set(all).size).toBe(all.length)
    expect(all.map(settingsGroupOf)).toEqual([
      ...SETTINGS_APP_SECTIONS.map(() => 'app'),
      ...SETTINGS_SCREEN_SECTIONS.map(() => 'screens')
    ])
  })

  it('names every section and group in all five locales', () => {
    for (const locale of ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const) {
      const copy = settingsIndexCopy(locale)

      expect(Object.keys(copy)).toEqual(Object.keys(english))
      expect(Object.keys(copy.sections).sort()).toEqual([...SETTINGS_APP_SECTIONS, ...SETTINGS_SCREEN_SECTIONS].sort())
      expect(Object.values(copy.sections).every(name => name.trim().length > 0)).toBe(true)
      expect(Object.values(copy.groups).every(name => name.trim().length > 0)).toBe(true)
    }
  })

  it('keeps versions and updates in General and connections at App level (owner amendments)', () => {
    expect(SETTINGS_INVENTORY.find(row => row.control === 'update')?.section).toBe('general')

    for (const control of ['plans', 'tools', 'google', 'apps', 'knowledge-sources']) {
      expect(settingsGroupOf(SETTINGS_INVENTORY.find(row => row.control === control)!.section)).toBe('app')
    }
  })
})

describe('search finds invite privacy and message previews', () => {
  it('opens Privacy for "Invite privacy" and "Who can invite me", where the control is drawn', () => {
    const privacy = SETTINGS_SEARCH_ALIASES.privacy!

    expect(privacy.keywords).toEqual(expect.arrayContaining(['Invite privacy', 'Who can invite me']))
    expect(resolveSettingsSection(privacy.pane)).toBe('privacy')
    expect(SETTINGS_INVENTORY.find(row => row.control === 'invite-privacy')?.section).toBe('privacy')

    const { container } = view(<Harness initial={privacy.pane} />)

    expect(selected()).toBe('privacy')
    expect(container.querySelector('[data-settings-control="invite-privacy"]')).toBeTruthy()
  })

  it('opens Notifications for "Message previews"', () => {
    const notifications = SETTINGS_SEARCH_ALIASES.notifications!

    expect(notifications.keywords).toContain('Message previews')
    expect(resolveSettingsSection(notifications.pane)).toBe('notifications')
  })

  it('names each keyword under one section only', () => {
    const all = Object.values(SETTINGS_SEARCH_ALIASES).flatMap(alias => alias.keywords.map(each => each.toLowerCase()))

    expect(all.filter((each, index) => all.indexOf(each) !== index)).toEqual([])
  })
})

describe('routing: every entrance opens its own section', () => {
  it('opens the avatar on General with the full index (on a narrow window, the index itself)', () => {
    const { container } = view(<Harness initial={SETTINGS_ENTRANCES.avatar} />)

    expect(heading()).toBe('General')
    expect(selected()).toBe('general')
    expect(container.querySelectorAll('[data-matrix-settings-pane]')).toHaveLength(
      SETTINGS_APP_SECTIONS.length + SETTINGS_SCREEN_SECTIONS.length
    )
    expect(container.querySelector('.atum-settings-revamp')?.hasAttribute('data-narrow-detail')).toBe(false)
  })

  it.each(Object.entries(SETTINGS_ENTRANCES).filter(([entrance]) => entrance !== 'avatar'))(
    'opens the %s on its own section, as the detail on a narrow window',
    (_entrance, section) => {
      const { container } = view(<Harness initial={section} />)

      expect(heading()).toBe(english.sections[section])
      expect(selected()).toBe(section)
      expect(container.querySelector('[data-matrix-settings-crumb]')?.textContent).toBe(`Settings/${english.groups.screens}`)
      expect(container.querySelector(`[data-matrix-settings-destination="${section}"]`)).toBeTruthy()
      expect(container.querySelector('.atum-settings-revamp')?.hasAttribute('data-narrow-detail')).toBe(true)
    }
  )

  it('takes a gear drawn outside the window as a one-time request', () => {
    expect($matrixSettingsRequest.get()).toBeNull()
    requestMatrixSettings('teamSpace')
    const first = $matrixSettingsRequest.get()
    requestMatrixSettings('teamSpace')

    expect(first).toEqual({ pane: 'teamSpace', serial: 1 })
    expect($matrixSettingsRequest.get()).toEqual({ pane: 'teamSpace', serial: 2 })
  })

  it('opens an assistant’s own card from Chat › Assistants (the face’s controls), never a copy in Settings', async () => {
    const onClosed = vi.fn()
    view(<Harness initial="chat" onClosed={onClosed} />)
    const agent = snapshot.agents![0]!

    fireEvent.click(window.document.querySelector(`[data-matrix-settings-assistant="${agent.principal}"]`)!)

    expect(onClosed).toHaveBeenCalledOnce()
    await waitFor(() => expect($assistantCard.get()).toEqual({ kind: 'agent', principal: agent.principal }))
    expect(screen.queryByRole('textbox', { name: /name/iu })).toBeNull()
  })
})

describe('no setting lost', () => {
  it('maps every old route to a section that is drawn', () => {
    const drawn = new Set<SettingsSectionId>([...SETTINGS_APP_SECTIONS, ...SETTINGS_SCREEN_SECTIONS])

    for (const destination of MATRIX_SETTINGS_DESTINATIONS) {
      expect(destination in SETTINGS_LEGACY_ROUTES).toBe(true)
    }

    for (const [old, section] of Object.entries(SETTINGS_LEGACY_ROUTES)) {
      expect(resolveSettingsSection(old as MatrixSettingsPane)).toBe(section)
      expect(drawn.has(section)).toBe(true)
    }
  })

  it('opens each old route on its new section', () => {
    for (const [old, section] of Object.entries(SETTINGS_LEGACY_ROUTES)) {
      const { unmount } = view(<Harness initial={old as MatrixSettingsPane} />)

      expect(selected()).toBe(section)
      expect(heading()).toBe(english.sections[section])
      unmount()
    }
  })

  it('draws every control of the old Settings in the section the inventory names', () => {
    // Work present and on, a selected company: the screen sections draw their real rows.
    $work.set({ view: 'ready' } as never)
    window.atumMatrix = { ...window.atumMatrix, work: { openSettings: vi.fn(async () => {}) } } as unknown as MatrixUiBridge
    const withIdentity = { ...snapshot, domainEnabled: true }
    $teamSpaceSettingsSummary.set({
      accountKey: teamSpaceAccountKey(withIdentity.identity),
      scope: 'studio',
      companyName: 'Atum Studio',
      tabs: ['people', 'workspace', 'ai', 'billing']
    })

    const missing: string[] = []

    for (const section of [...SETTINGS_APP_SECTIONS, ...SETTINGS_SCREEN_SECTIONS]) {
      const { container, unmount } = view(<Harness initial={section} state={withIdentity} />)

      for (const row of SETTINGS_INVENTORY.filter(each => each.section === section)) {
        if (!container.querySelector(`[data-settings-control="${row.control}"]`)) {
          missing.push(`${row.control} → ${section}`)
        }
      }

      unmount()
    }

    expect(missing).toEqual([])
  })
})

describe('app connections and devices', () => {
  it('opens the native provider manager from Connections and remembers where Back goes', () => {
    const openSettings = vi.fn(async () => {})
    const onClosed = vi.fn()
    $work.set({ view: 'ready', protons: 'ok' })
    window.atumMatrix = { ...window.atumMatrix, work: { openSettings } } as unknown as MatrixUiBridge
    view(<Harness initial="aiPlans" onClosed={onClosed} />)

    fireEvent.click(screen.getByRole('button', { name: /All AI providers & logins/u }))
    expect(onClosed).toHaveBeenCalledOnce()
    expect($workActive.get()).toBe(true)
    const trip = $workSettingsTrip.get()
    expect(trip).toMatchObject({ workBefore: false, returnTo: { pane: 'aiPlans' } })
    expect(openSettings).toHaveBeenCalledExactlyOnceWith('providers', { trip: trip!.serial })
  })

  it('does not return to a previous pane when a superseded request fails late', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    const failed = vi.fn()
    const opening = openWorkPreferences('aiPlans', () => Promise.reject(new Error('old view closed')), undefined, failed)
    const next = openWorkPreferences('work', async () => {})
    const latest = $workSettingsTrip.get()

    await Promise.all([opening, next])
    expect(latest?.returnTo.pane).toBe('work')
    expect($workSettingsTrip.get()).toBe(latest)
    expect($workActive.get()).toBe(true)
    expect($matrixSettingsRequest.get()).toBeNull()
    expect(failed).not.toHaveBeenCalled()
  })

  it('restores Connections if the native page fails before it opens', async () => {
    const openSettings = vi.fn().mockRejectedValue(new Error('view closed'))
    $work.set({ view: 'ready', protons: 'ok' })
    window.atumMatrix = { ...window.atumMatrix, work: { openSettings } } as unknown as MatrixUiBridge
    view(<Harness initial="connections" />)

    fireEvent.click(screen.getByRole('button', { name: /All AI providers & logins/u }))
    await waitFor(() => expect($matrixSettingsRequest.get()?.pane).toBe('aiPlans'))
    expect($workSettingsTrip.get()).toBeNull()
    expect($workActive.get()).toBe(false)
  })

  it.each(['off', 'unavailable'] as const)('takes the user to device controls when Work is %s, without trying a provider sign-in', viewState => {
    const openSettings = vi.fn()
    $work.set({ view: viewState, protons: 'ok' })
    window.atumMatrix = { ...window.atumMatrix, work: { openSettings } } as unknown as MatrixUiBridge
    view(<Harness initial="aiPlans" />)

    fireEvent.click(screen.getByRole('button', { name: /All AI providers & logins/u }))
    expect(heading()).toBe('Devices & Macs')
    expect(openSettings).not.toHaveBeenCalled()
    expect($workActive.get()).toBe(false)
  })

  it('keeps a single Mac priority editor beside linked Macs, reachable from Connections once two Macs hold a plan', async () => {
    const readRelayPriority = vi.fn(async () => ({ ok: true, revision: 1, deviceOrder: [] }))
    const readOwnerMacs = vi.fn(async () => ({ ok: true, macs: [] }))
    window.atumMatrix = { ...window.atumMatrix, work: { readOwnerMacs, readRelayPriority, setRelayPriority: vi.fn() } } as unknown as MatrixUiBridge
    $accountConnections.set({
      ...ACCOUNT_CONNECTIONS_FIXTURE, connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.filter(row => row.id !== 'claude')
    })
    view(<Harness initial="connections" />)
    expect(screen.queryByRole('button', { name: /Mac priority/u })).toBeNull()
    act(() => $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE))
    expect(window.document.querySelector('[data-mac-priority]')).toBeNull()
    expect(readRelayPriority).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Mac priority/u }))

    expect(heading()).toBe('Devices & Macs')
    await waitFor(() => expect(window.document.querySelector('[data-settings-control="mac-priority"] [data-mac-priority]')).toBeTruthy())
    expect(readRelayPriority).toHaveBeenCalledOnce()
    expect(readOwnerMacs).toHaveBeenCalledOnce()
    expect(SETTINGS_SEARCH_ALIASES.devices?.keywords).toEqual(expect.arrayContaining(['Mac priority', 'Failover', 'Link a Mac']))
    resetAccountConnections()
  })
})

describe('screen sections', () => {
  it('Chat: shows the one empty state, then links the account notification preferences', () => {
    const quiet = { ...snapshot, rooms: snapshot.rooms?.map(room => ({ ...room, muted: false })) }
    view(<Harness initial="chat" state={quiet} />)

    expect(screen.getByText(english.noMutedChats)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: english.notificationPreferences }))
    expect(heading()).toBe('Notifications')
  })

  it('Chat: lists muted chats and opens one where its mute lives', () => {
    const room = snapshot.rooms![0]!
    const onClosed = vi.fn()
    view(<Harness initial="chat" onClosed={onClosed} state={{ ...snapshot, rooms: [{ ...room, muted: true }] }} />)

    fireEvent.click(window.document.querySelector(`[data-matrix-settings-muted-chat="${room.id}"]`)!)
    expect(onClosed).toHaveBeenCalledOnce()
    expect(commands.run).toHaveBeenCalledWith({ kind: 'select', roomId: room.id })
  })

  it('Work: opens T3’s own pages by name inside Work; never a URL', () => {
    const openSettings = vi.fn(async (_page: string, _options?: { trip?: number }) => {})
    $work.set({ view: 'ready' } as never)
    window.atumMatrix = { ...window.atumMatrix, work: { openSettings } } as unknown as MatrixUiBridge
    view(<Harness initial="work" />)

    fireEvent.click(screen.getByRole('button', { name: english.workPages.chat }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(english.moreWork, 'u') }))
    // S4: Providers & models, on this Mac, through the same allowlist.
    fireEvent.click(screen.getByRole('button', { name: english.workPages.providers }))
    expect(openSettings.mock.calls.map(([page]) => page)).toEqual(['chat', 'general', 'providers'])
    // Each opens with its own trip serial, so main can tell the trips apart.
    const serials = openSettings.mock.calls.map(call => (call as unknown[])[1] as { trip: number })
    expect(new Set(serials.map(each => each.trip)).size).toBe(3)

    // One list: every link Settings › Work draws is a page main accepts.
    expect(SETTINGS_WORK_LINKS).toContain('providers')
    for (const page of SETTINGS_WORK_LINKS) {
      expect(parseMatrixWorkRequest({ kind: 'openSettings', page })).toEqual({ kind: 'openSettings', page })
      expect(parseMatrixWorkRequest({ kind: 'openSettings', page, trip: 4 })).toEqual({ kind: 'openSettings', page, trip: 4 })
    }

    expect(parseMatrixWorkRequest({ kind: 'openSettings', page: 'https://example.invalid' })).toBeNull()
    expect(parseMatrixWorkRequest({ kind: 'openSettings', page: 'chat', path: '/x' })).toBeNull()
  })

  it('Work: colors and text size are Appearance’s, shared with Chat; one link there, no second choice', () => {
    $work.set({ view: 'ready' } as never)
    window.atumMatrix = { ...window.atumMatrix, work: { openSettings: vi.fn(async () => {}) } } as unknown as MatrixUiBridge
    view(<Harness initial="work" />)

    fireEvent.click(screen.getByRole('button', { name: new RegExp(english.workAppearance, 'u') }))
    expect(heading()).toBe('Appearance')
  })

  it('Work: a Work page starts a Settings trip that remembers the screen Settings was opened over', () => {
    const openSettings = vi.fn(async (_page: string, _options?: { trip?: number }) => {})
    $work.set({ view: 'ready' } as never)
    window.atumMatrix = { ...window.atumMatrix, work: { openSettings } } as unknown as MatrixUiBridge
    endWorkSettingsTrip()

    for (const workBefore of [false, true]) {
      setWorkActive(workBefore)
      const onClosed = vi.fn()
      const { unmount } = view(<Harness initial="work" onClosed={onClosed} />)

      fireEvent.click(screen.getByRole('button', { name: english.workPages.appearance }))
      expect(onClosed).toHaveBeenCalledOnce()
      expect($workActive.get()).toBe(true)
      expect($workSettingsTrip.get()?.workBefore).toBe(workBefore)
      unmount()
    }

    expect(openSettings.mock.calls.map(([page]) => page)).toEqual(['appearance', 'appearance'])
    expect($workSettingsTrip.get()?.returnTo).toEqual({ pane: 'work' })
    endWorkSettingsTrip()
  })

  it('Work: on this Mac, its state is always shown and links to its one switch in Devices & Macs (S4)', () => {
    $work.set({ view: 'ready' } as never)
    window.atumMatrix = { ...window.atumMatrix, work: { openSettings: vi.fn(async () => {}) } } as unknown as MatrixUiBridge
    view(<Harness initial="work" />)

    const state = window.document.querySelector<HTMLElement>('[data-matrix-settings-work-state="on"]')!
    expect(state.textContent).toContain(`${english.workOnThisMac}: ${english.workOn}`)
    expect(screen.getByRole('button', { name: new RegExp(english.moreWork, 'u') }).textContent).toContain('All Work preferences')
    fireEvent.click(state)
    expect(heading()).toBe('Devices & Macs')
  })

  it('Work: off on this Mac points at Devices & Macs, where its switch is', () => {
    $work.set({ view: 'off' } as never)
    window.atumMatrix = { ...window.atumMatrix, work: { openSettings: vi.fn(async () => {}) } } as unknown as MatrixUiBridge
    view(<Harness initial="work" />)

    fireEvent.click(screen.getByRole('button', { name: new RegExp(english.workOff, 'u') }))
    expect(heading()).toBe('Devices & Macs')
    expect(screen.getByRole('button', { name: 'Work on this Mac' })).toBeTruthy()
  })

  it('Work: no Work here draws one quiet row and no dead links', () => {
    view(<Harness initial="work" />)

    expect(screen.getByText(english.workAbsent)).toBeTruthy()
    expect(screen.queryByRole('button', { name: english.workPages.chat })).toBeNull()
  })

  it('Team Space: the selected company’s tabs open its own settings in Team Space', () => {
    const onOpenTeamSpace = vi.fn()
    $teamSpaceSettingsSummary.set({ accountKey: teamSpaceAccountKey(snapshot.identity), scope: 'studio', companyName: 'Atum Studio', tabs: ['people', 'ai'] })
    view(<Harness initial="teamSpace" onOpenTeamSpace={onOpenTeamSpace} />)

    expect(screen.getByText('Atum Studio')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Billing' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'AI' }))
    expect(onOpenTeamSpace).toHaveBeenCalledOnce()
    expect($teamSpaceSettingsOpen.get()).toEqual({ tab: 'ai', scope: 'studio' })
  })

  it('Team Space: another account’s company never shows; no company is one state', () => {
    $teamSpaceSettingsSummary.set({ accountKey: 'someone-else', scope: 'elsewhere', companyName: 'Elsewhere', tabs: ['ai'] })
    view(<Harness initial="teamSpace" />)

    expect(screen.queryByText('Elsewhere')).toBeNull()
    expect(screen.getByText(english.noTeamSpace)).toBeTruthy()
  })

  it('Drive: shows and changes the same Mac-local view and grouping the toolbar uses', async () => {
    setMatrixDriveLayout('list')
    setMatrixDriveGroupBy('none')
    view(<Harness initial="drive" />)

    const viewSelect = screen.getByRole('combobox', { name: 'View' })
    expect(viewSelect.textContent).toBe('List')
    fireEvent.click(viewSelect)
    fireEvent.click(await screen.findByRole('option', { name: 'Columns' }))
    expect($matrixDriveLayout.get()).toBe('column')

    fireEvent.click(screen.getByRole('combobox', { name: 'Group' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Kind' }))
    expect($matrixDriveGroupBy.get()).toBe('kind')
  })

  it('Store: purchases open the Store’s shelf; money opens the personal wallet', () => {
    const onClosed = vi.fn()
    view(<Harness initial="store" onClosed={onClosed} />)

    fireEvent.click(screen.getByRole('button', { name: english.purchased }))
    expect(onClosed).toHaveBeenCalledOnce()
    expect($matrixStoreShelfRequest.get()).toBe('purchased')
    expect(commands.run).toHaveBeenCalledWith({ kind: 'discoverApps' })

    fireEvent.click(within(screen.getByRole('dialog').querySelector<HTMLElement>('[data-matrix-settings-destination="store"]')!).getByRole('button', { name: english.sections.billing }))
    expect(heading()).toBe('Billing & Protons')
  })
})
