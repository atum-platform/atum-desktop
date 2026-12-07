import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { atom } from 'nanostores'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $work } from '@/app/work/store'
import { I18nProvider } from '@/i18n'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'

import { CardMenu } from './assistant-card/card-menu'
import { $matrixDriveLayout, setMatrixDriveGroupBy, setMatrixDriveLayout } from './drive-finder'
import { scenarioSnapshot } from './playground/fixtures'
import { type MatrixSettingsPane, SETTINGS_SEARCH_ALIASES } from './settings-index'
import { settingsIndexCopy } from './settings-index-copy'
import {
  $matrixSettingsRequest,
  $settingsAssistantMcp,
  $settingsAssistantSubject,
  $teamSpaceSettingsOpen,
  $teamSpaceSettingsSummary,
  requestAssistantSettings
} from './settings-requests'
import { MatrixSettingsSheet } from './settings-sheet'
import { $matrixStoreShelfRequest } from './store/top-up'
import { readLastCompanyId } from './team-space/company-switcher'
import { $companyDirectories } from './team-space/directory-store'
import { teamSpaceAccountKey } from './team-space/keys'

/**
 * Settings revamp slice 3 (plan row 3): Team Space, Drive, Discover and the assistant card as entrances; scoped pages and
 * deep links. Each test drives the real window through the entrance a person uses and checks what it shows or changes.
 */

// The composed App controls are mocked to a button each; these tests are about the screen sections and the entrances.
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
vi.mock('./hermes-setup', () => ({ HermesSetup: () => <button>Providers and ChatGPT</button> }))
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
// Every assistant here has its runtime pages on this Mac (a local home).
vi.mock('./workplace-nav', () => ({ workplaceDeveloperPages: () => ['scheduled'] }))

const commands = vi.hoisted(() => ({ run: vi.fn(async () => undefined) }))

vi.mock('./text-document-actions', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runMatrixCommand: commands.run
}))

const base = scenarioSnapshot('chat')

const snapshot: MatrixSnapshot = {
  ...base,
  domainEnabled: true,
  displayPreferences: {
    appearance: { value: 'system', writable: true },
    textSize: { value: 100, writable: true },
    shareActivity: { value: true, writable: true }
  }
}

const accountKey = teamSpaceAccountKey(snapshot.identity)

const protons = {
  data: { state: 'unavailable' },
  history: { state: 'idle' },
  onLoadMore: () => {}
} as unknown as React.ComponentProps<typeof MatrixSettingsSheet>['protons']

function Harness({
  initial = 'general',
  onClosed,
  onOpenAdvancedPage,
  onOpenTeamSpace,
  state = snapshot
}: {
  initial?: MatrixSettingsPane
  onClosed?(): void
  onOpenAdvancedPage?(page: string, principal: string): void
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
      onOpenAdvancedPage={(page, principal) => onOpenAdvancedPage?.(page, principal)}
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
const dialog = () => screen.getByRole('dialog')
const heading = () => dialog().querySelector('h2')?.textContent
const section = (id: string) => dialog().querySelector<HTMLElement>(`[data-matrix-settings-destination="${id}"]`)!

/** What a section offers a person: each control and link, by its marker and its words, in order. */
function controlsOf(id: string): string[] {
  return [...section(id).querySelectorAll<HTMLElement>('button, [role="combobox"], [role="status"], [data-settings-control]')].map(
    element =>
      [
        element.getAttribute('data-settings-control') ?? element.getAttribute('role') ?? element.tagName.toLowerCase(),
        element.textContent?.trim() ?? ''
      ].join(':')
  )
}

/** The avatar's way in: General, then the section picked from the index. */
function openFromAvatar(id: string) {
  fireEvent.click(dialog().querySelector<HTMLElement>(`[data-matrix-settings-pane="${id}"]`)!)
}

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
  $teamSpaceSettingsSummary.set(null)
  $teamSpaceSettingsOpen.set(null)
  $matrixSettingsRequest.set(null)
  $settingsAssistantSubject.set(null)
  $matrixStoreShelfRequest.set(null)
  $companyDirectories.setKey(accountKey, undefined)
  localStorage.clear()
  Reflect.deleteProperty(window, 'atumMatrix')
})

describe('both entrances open the same controls', () => {
  it.each(['teamSpace', 'drive', 'store'])('the %s gear and the avatar’s index draw the identical section', id => {
    $teamSpaceSettingsSummary.set({ accountKey, companyName: 'Atum Studio', role: 'owner', tabs: ['people', 'workspace', 'ai', 'billing'] })

    const gear = view(<Harness initial={id as MatrixSettingsPane} onOpenTeamSpace={() => {}} />)
    const fromGear = controlsOf(id)
    gear.unmount()

    view(<Harness initial="general" onOpenTeamSpace={() => {}} />)
    expect(heading()).toBe('General')
    openFromAvatar(id)

    expect(heading()).toBe(english.sections[id as keyof typeof english.sections])
    expect(controlsOf(id)).toEqual(fromGear)
    expect(fromGear.length).toBeGreaterThan(0)
  })

  it('the assistant card’s Advanced settings opens the same pages as choosing that assistant from the avatar', async () => {
    const lan = snapshot.agents!.find(agent => !agent.isDefault)!
    const opened = vi.fn()

    // The avatar: Advanced, then Lan picked in the chooser.
    const avatar = view(<Harness initial="general" onOpenAdvancedPage={opened} />)
    openFromAvatar('advanced')
    fireEvent.click(screen.getByRole('combobox', { name: 'Assistants' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Lan' }))
    const pagesFromAvatar = dialog().querySelector('[data-matrix-advanced-pages]')!.textContent
    expect(pagesFromAvatar).toContain(english.toolsFor('Lan'))
    avatar.unmount()

    // The card: one request names Lan; the window opens Advanced on Lan's pages.
    view(<Harness initial="general" onOpenAdvancedPage={opened} />)
    act(() => requestAssistantSettings(lan.principal))
    expect($matrixSettingsRequest.get()?.pane).toBe('advanced')
    // The app's window takes the request (app.tsx) by setting the pane; the harness does it by the same pane.
    openFromAvatar('advanced')

    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Assistants' }).textContent).toBe('Lan'))
    expect(dialog().querySelector('[data-matrix-advanced-pages]')!.textContent).toBe(pagesFromAvatar)

    fireEvent.click(dialog().querySelector<HTMLElement>('[data-matrix-advanced-page="scheduled"]')!)
    expect(opened).toHaveBeenLastCalledWith('scheduled', lan.principal)
  })

  it('a request naming an assistant this account does not have targets no one else', () => {
    view(<Harness initial="advanced" />)
    const before = screen.getByRole('combobox', { name: 'Assistants' }).textContent

    act(() => requestAssistantSettings('agent-someone-else'))

    expect(screen.getByRole('combobox', { name: 'Assistants' }).textContent).toBe(before)
    expect(dialog().querySelector('[data-matrix-advanced-pages]')!.textContent).toContain(english.toolsFor(before ?? ''))
  })

  it('the card’s “…” offers Advanced settings only where the assistant has pages', () => {
    const lan = snapshot.agents!.find(agent => !agent.isDefault)!
    const onAdvanced = vi.fn()
    const props = { agent: lan, handle: { editable: false }, name: 'Lan', onHandleChanged: () => {}, ready: true, snapshot }

    const { unmount } = view(<CardMenu {...props} onAdvanced={onAdvanced} />)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Advanced settings' }))
    expect(onAdvanced).toHaveBeenCalledOnce()
    unmount()

    view(<CardMenu {...props} />)
    // Nothing else to offer for this assistant: no "…" at all, never a dead item.
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
  })
})

describe('Team Space: companies, roles and memberships', () => {
  it('follows the selected company: an owner sees every tab, a member of the second company only what the role opens', () => {
    $teamSpaceSettingsSummary.set({ accountKey, companyName: 'Atum Studio', role: 'owner', tabs: ['people', 'workspace', 'ai', 'billing'] })
    view(<Harness initial="teamSpace" onOpenTeamSpace={() => {}} />)

    expect(within(section('teamSpace')).getByText('Owner')).toBeTruthy()
    expect(section('teamSpace').querySelectorAll('[data-matrix-settings-company-tab]')).toHaveLength(4)

    // Team Space switches to the second company, where this person is a member.
    act(() => $teamSpaceSettingsSummary.set({ accountKey, companyName: 'River Co', role: 'member', tabs: ['ai'] }))

    expect(within(section('teamSpace')).getByText('River Co')).toBeTruthy()
    expect(within(section('teamSpace')).getByText('Member')).toBeTruthy()
    expect([...section('teamSpace').querySelectorAll('[data-matrix-settings-company-tab]')].map(tab => tab.textContent)).toEqual(['AI'])
    expect(screen.queryByRole('button', { name: 'People' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Billing' })).toBeNull()
  })

  it('a read-only member: the company and role, no settings tab, and the way into Team Space', () => {
    const onOpenTeamSpace = vi.fn()
    const onClosed = vi.fn()
    $teamSpaceSettingsSummary.set({ accountKey, companyName: 'River Co', role: 'member', tabs: [] })
    view(<Harness initial="teamSpace" onClosed={onClosed} onOpenTeamSpace={onOpenTeamSpace} />)

    expect(within(section('teamSpace')).getByText('River Co')).toBeTruthy()
    expect(within(section('teamSpace')).getByText('Member')).toBeTruthy()
    expect(section('teamSpace').querySelectorAll('[data-matrix-settings-company-tab]')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: english.openTeamSpace }))
    expect(onClosed).toHaveBeenCalledOnce()
    expect(onOpenTeamSpace).toHaveBeenCalledOnce()
    expect($teamSpaceSettingsOpen.get()).toBeNull()
  })

  it('nothing selected yet: offers the memberships this account has, and opens Team Space on the one picked', () => {
    const onOpenTeamSpace = vi.fn()
    $companyDirectories.setKey(accountKey, {
      schemaVersion: 1,
      companies: [
        { id: 'company-studio', displayName: 'Atum Studio', role: 'admin', authorityGeneration: 1 },
        { id: 'company-river', displayName: 'River Co', role: 'member', authorityGeneration: 1 }
      ],
      invitations: []
    })
    view(<Harness initial="teamSpace" onOpenTeamSpace={onOpenTeamSpace} />)

    const rows = [...section('teamSpace').querySelectorAll<HTMLElement>('[data-matrix-settings-membership]')]
    expect(rows.map(row => row.textContent)).toEqual(['Atum StudioAdmin', 'River CoMember'])

    fireEvent.click(rows[1]!)
    expect(readLastCompanyId(accountKey)).toBe('company-river')
    expect(onOpenTeamSpace).toHaveBeenCalledOnce()
  })

  it('no membership at all is one state', () => {
    view(<Harness initial="teamSpace" onOpenTeamSpace={() => {}} />)

    expect(within(section('teamSpace')).getByText(english.noTeamSpace)).toBeTruthy()
    expect(section('teamSpace').querySelectorAll('[data-matrix-settings-membership]')).toHaveLength(0)
  })
})

describe('Drive', () => {
  it('a layout changed in Settings is what Drive and a reopened Settings show, and survives a restart', async () => {
    setMatrixDriveLayout('icon')
    setMatrixDriveGroupBy('none')

    const first = view(<Harness initial="drive" />)
    fireEvent.click(screen.getByRole('combobox', { name: 'View' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Gallery' }))
    expect($matrixDriveLayout.get()).toBe('gallery')
    first.unmount()

    // Reopen Settings: the same choice.
    view(<Harness initial="drive" />)
    expect(screen.getByRole('combobox', { name: 'View' }).textContent).toBe('Gallery')

    // A restart reads it back from this Mac.
    vi.resetModules()
    const fresh = await import('./drive-finder')
    expect(fresh.$matrixDriveLayout.get()).toBe('gallery')
  })

  it('links the Google Drive source, landing on Connections › Google', () => {
    view(<Harness initial="drive" />)

    fireEvent.click(screen.getByRole('button', { name: new RegExp(english.googleDrive, 'u') }))

    expect(heading()).toBe('Connections')
    expect(section('connections').querySelector('[data-settings-control="google"]')).toBeTruthy()
  })
})

describe('Discover', () => {
  it('with no purchases: still two links and no balance', () => {
    const empty = { ...snapshot, store: { ...snapshot.store, entitlements: [] } } as MatrixSnapshot
    view(<Harness initial="store" state={empty} />)

    expect(heading()).toBe('Discover')
    expect(within(section('store')).getAllByRole('button').map(button => button.textContent)).toEqual([
      english.purchased,
      english.sections.billing
    ])
    expect(section('store').textContent).not.toMatch(/\d/u)
  })

  it('finds Discover, Team Space and Drive by the words people type, including the old “Store”', () => {
    expect(SETTINGS_SEARCH_ALIASES.store?.keywords).toContain('Store')

    for (const id of ['teamSpace', 'drive', 'store'] as const) {
      const { unmount } = view(<Harness initial={SETTINGS_SEARCH_ALIASES[id]!.pane} />)
      expect(dialog().querySelector('[aria-current="page"]')?.getAttribute('data-matrix-settings-pane')).toBe(id)
      unmount()
    }
  })
})

describe('MCP servers for a cloud assistant (Work parity, P1 gap 3)', () => {
  const lan = snapshot.agents!.find(agent => !agent.isDefault)!

  const hosted: MatrixSnapshot = {
    ...snapshot,
    agents: snapshot.agents!.map(agent => (agent.principal === lan.principal ? { ...agent, runtime: 'hermes' as const } : agent))
  }

  const mcp = () => {
    const request = vi.fn(async (_principal: string, request: { kind: string }) =>
      request.kind === 'snapshot'
        ? { servers: [{ name: 'docs', transport: 'stdio', auth: 'none', enabled: true }], catalog: [] }
        : { status: 'applied' }
    )

    ;(window.atumMatrix as unknown as Record<string, unknown>).agentMcp = { request }

    return request
  }

  afterEach(() => {
    $settingsAssistantMcp.set(null)
    $work.set(undefined)
  })

  it('Advanced lists MCP servers for an assistant whose Hermes runs in the cloud and opens its page there', async () => {
    const request = mcp()
    view(<Harness initial="advanced" state={hosted} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Assistants' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Lan' }))
    expect(dialog().querySelector('[data-matrix-advanced-mcp]')!.textContent).toContain(english.toolsFor('Lan'))
    // The Mac page of the same name is not listed twice for it.
    expect(dialog().querySelectorAll('[data-matrix-advanced-page="mcp"]')).toHaveLength(1)

    fireEvent.click(dialog().querySelector<HTMLElement>('[data-matrix-advanced-page="mcp"]')!)
    await waitFor(() => expect(screen.getByText('docs')).toBeTruthy())
    expect(dialog().querySelector(`[data-matrix-assistant-mcp="${lan.principal}"]`)).toBeTruthy()
    expect(request).toHaveBeenCalledWith(lan.principal, { kind: 'snapshot' })

    fireEvent.click(dialog().querySelector<HTMLElement>('[data-matrix-assistant-mcp-back]')!)
    expect(dialog().querySelector('[data-matrix-advanced-mcp]')).toBeTruthy()
  })

  it('an assistant without a cloud Hermes gets no MCP row, and nothing is asked of main', () => {
    const request = mcp()
    view(<Harness initial="advanced" state={snapshot} />)
    expect(dialog().querySelector('[data-matrix-advanced-mcp]')).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })

  it('Settings › Work links to the assistant’s MCP servers, which open straight away', async () => {
    const request = mcp()
    window.atumMatrix!.work = { openSettings: vi.fn(async () => undefined) } as never
    $work.set({ view: 'ready', protons: 'ok' } as never)
    view(<Harness initial="work" state={hosted} />)
    const link = dialog().querySelector<HTMLElement>('[data-matrix-settings-link="assistant-mcp"]')!
    expect(link.textContent).toContain(english.workMcpHelp('Lan'))

    fireEvent.click(link)
    expect($settingsAssistantMcp.get()?.principal).toBe(lan.principal)
    expect($matrixSettingsRequest.get()?.pane).toBe('advanced')
    // The app's window takes the request (app.tsx) by setting the pane; the harness does it by the same pane.
    openFromAvatar('advanced')
    await waitFor(() => expect(dialog().querySelector(`[data-matrix-assistant-mcp="${lan.principal}"]`)).toBeTruthy())
    expect(request).toHaveBeenCalledWith(lan.principal, { kind: 'snapshot' })

    // S4: opened from Work, its Back says Work and returns there, not to Advanced.
    const back = dialog().querySelector<HTMLElement>('[data-matrix-assistant-mcp-back]')!
    expect(back.textContent).toContain('Work')
    fireEvent.click(back)
    expect($matrixSettingsRequest.get()?.pane).toBe('work')
  })
})
