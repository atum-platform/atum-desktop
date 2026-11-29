import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { atom } from 'nanostores'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import type { MatrixAgentSourcesView, MatrixReachMac } from '../../shared/matrix-agent-sources'

import { $assistantCard } from './assistant-card/store'
import { openMatrixConnections, openMatrixYourMacs } from './connections-request'
import type * as KnowledgeSources from './knowledge-sources-settings'
import { scenarioSnapshot } from './playground/fixtures'
import { type MatrixSettingsPane, SETTINGS_ROW_ROUTES, SETTINGS_SEARCH_ALIASES, settingsRowOf } from './settings-index'
import { settingsIndexCopy } from './settings-index-copy'
import { $matrixSettingsRequest } from './settings-requests'
import { MatrixSettingsSheet } from './settings-sheet'

/**
 * Settings plan, slice 2: the App sections hold what moved (Your Macs and macOS permissions in Devices & Macs, Reporting in
 * Privacy & security, AI plans first in Connections), old links land on their exact row, and outside callers reach those rows.
 * Money and deletion are fixtures (mocked wallet and deletion controls); nothing here writes an account value.
 */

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
vi.mock('./knowledge-sources-settings', () => ({
  MatrixKnowledgeSourcesSettings: ({ withMacs }: { withMacs?: boolean }) => (
    <button data-with-macs={String(withMacs ?? true)}>Knowledge sources</button>
  )
}))
vi.mock('@/app/connections/connections-section', () => ({
  AccountSubscriptionsSection: () => <button>Plans</button>,
  AccountToolsSection: () => <button>Home tools</button>
}))
vi.mock('@/app/work/work-settings', () => ({ MatrixWorkSettings: () => <button>Work on this Mac</button> }))
vi.mock('./workplace', () => ({
  workplacePageText: (page: string) => ({ title: page, help: 'Existing page' })
}))
vi.mock('./workplace-nav', () => ({ workplaceDeveloperPages: () => ['scheduled'] }))

const base = scenarioSnapshot('chat')

const snapshot: MatrixSnapshot = {
  ...base,
  displayPreferences: {
    appearance: { value: 'system', writable: true },
    textSize: { value: 100, writable: true },
    shareActivity: { value: true, writable: true }
  }
}

// A wallet fixture: the window draws the (mocked) wallet; no real balance or checkout is touched.
const protons = {
  data: { state: 'unavailable' },
  history: { state: 'idle' },
  onLoadMore: () => {}
} as unknown as React.ComponentProps<typeof MatrixSettingsSheet>['protons']

function Harness({ initial = 'general', state = snapshot }: { initial?: MatrixSettingsPane; state?: MatrixSnapshot }) {
  const [pane, setPane] = useState<MatrixSettingsPane>(initial)

  return (
    <MatrixSettingsSheet
      cloudOnly={false}
      fail={() => {}}
      onClose={() => {}}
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
const section = (id: string) => screen.getByRole('dialog').querySelector<HTMLElement>(`[data-matrix-settings-destination="${id}"]`)!

const MACS: MatrixReachMac[] = [
  { id: 'mac-this', name: 'MacBook Pro', thisMac: true, state: 'not_connected' },
  { id: 'mac-mini', name: 'Mac mini', thisMac: false, state: 'offline' }
]

function sources(macs: MatrixReachMac[] = MACS) {
  const read = vi.fn(async (): Promise<MatrixAgentSourcesView> => ({ gates: {} as never, sources: [], macs }))

  return { read, set: vi.fn(async () => ({ gates: {} as never, sources: [], macs })) }
}

let scroll: ReturnType<typeof vi.fn>

beforeEach(() => {
  scroll = vi.fn()
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scroll })
  window.atumMatrix = {
    command: vi.fn(async () => []),
    openLink: vi.fn(async () => undefined),
    pages: {},
    retry: vi.fn(async () => undefined)
  } as unknown as MatrixUiBridge
})

afterEach(() => {
  cleanup()
  $assistantCard.set(null)
  $matrixSettingsRequest.set(null)
  Reflect.deleteProperty(window, 'atumMatrix')
})

/** The element a row-precise link scrolled to, if it sits inside that row's marker. */
async function scrolledInto(row: string) {
  await waitFor(() => expect(scroll).toHaveBeenCalled())
  const marker = screen.getByRole('dialog').querySelector(`[data-settings-control="${row}"]`)!
  const target = scroll.mock.contexts.at(-1) as Element

  return marker === target || marker.contains(target)
}

describe('row-precise links', () => {
  it.each(Object.entries(SETTINGS_ROW_ROUTES))('%s opens %o and lands on that row', async (route, { row, section: id }) => {
    view(<Harness initial={route as MatrixSettingsPane} />)

    expect(selected()).toBe(id)
    expect(heading()).toBe(english.sections[id])
    expect(settingsRowOf(route as MatrixSettingsPane)).toBe(row)
    expect(await scrolledInto(row)).toBe(true)
  })

  it('a whole-section link scrolls nothing', async () => {
    view(<Harness initial="privacy" />)

    await act(async () => {
      await new Promise(resolve => requestAnimationFrame(resolve))
    })
    expect(scroll).not.toHaveBeenCalled()
  })
})

describe('old links still land where their control lives', () => {
  it('Protons opens the personal wallet (a fixture), never a company wallet', () => {
    view(<Harness initial="protons" />)

    expect(heading()).toBe('Billing & Protons')
    expect(within(section('billing')).getByRole('button', { name: 'Wallet activity' })).toBeTruthy()
  })

  it.each(['devices', 'cloud'] as const)('“%s” opens Devices & Macs with this Mac’s controls', id => {
    view(<Harness initial={id} />)

    expect(heading()).toBe('Devices & Macs')
    expect(within(section('devices')).getByRole('button', { name: 'Cloud devices' })).toBeTruthy()
  })

  it('recovery opens the recovery key; a device review opens the signed-in devices', async () => {
    const { unmount } = view(<Harness initial="recovery" />)

    expect(heading()).toBe('Privacy & security')
    expect(await scrolledInto('recovery-key')).toBe(true)
    expect(within(section('privacy')).getByRole('button', { name: 'Recovery key' })).toBeTruthy()
    unmount()
    scroll.mockClear()

    view(<Harness initial="signedInDevices" />)
    expect(await scrolledInto('signed-in-devices')).toBe(true)
    expect(within(section('privacy')).getByRole('button', { name: 'Trusted devices' })).toBeTruthy()
  })

  it('deleting the account stays a (fixture) control in Account, beside Sign out', () => {
    view(<Harness initial="account" />)

    const account = screen.getByRole('dialog').querySelector<HTMLElement>('[data-matrix-settings-section="account"]')!

    expect(within(account).getByRole('button', { name: 'Request account deletion' })).toBeTruthy()
    expect(within(account).getByRole('button', { name: 'Sign out' })).toBeTruthy()
  })
})

describe('what moved in slice 2', () => {
  it('Connections draws AI plans first and leaves Your Macs to Devices & Macs', () => {
    view(<Harness initial="connections" />)

    const controls = [...section('connections').querySelectorAll('[data-settings-control]')].map(each =>
      each.getAttribute('data-settings-control')
    )

    expect(controls[0]).toBe('plans')
    expect(controls.at(-1)).toBe('knowledge-sources')
    expect(section('connections').querySelector('[data-with-macs]')?.getAttribute('data-with-macs')).toBe('false')
    expect(section('connections').querySelector('[data-settings-control="your-macs"]')).toBeNull()
  })

  it('the knowledge-source switches no longer draw the Mac rows when Settings asks', async () => {
    const actual = await vi.importActual<typeof KnowledgeSources>('./knowledge-sources-settings')
    const bridge = sources()
    const { container } = view(<actual.MatrixKnowledgeSourcesSettings bridge={bridge} withMacs={false} />)

    await waitFor(() => expect(bridge.read).toHaveBeenCalled())
    await act(async () => {})
    expect(container.querySelector('[data-matrix-your-macs]')).toBeNull()
  })

  it('a disconnected Mac: this Mac offers Try again, an offline Mac says so with no button', async () => {
    window.atumMatrix = { ...window.atumMatrix, agentSources: sources() } as unknown as MatrixUiBridge
    view(<Harness initial="yourMacs" />)

    const devices = section('devices')

    const here = await waitFor(() => {
      const row = devices.querySelector<HTMLElement>('[data-matrix-mac="this"]')
      expect(row).toBeTruthy()

      return row!
    })

    expect(here.getAttribute('data-matrix-mac-row')).toBe('not_connected')
    fireEvent.click(within(here).getByRole('button', { name: 'Try again' }))
    expect(window.atumMatrix.retry).toHaveBeenCalledOnce()

    const other = devices.querySelector<HTMLElement>('[data-matrix-mac="other"]')!
    expect(other.getAttribute('data-matrix-mac-row')).toBe('offline')
    expect(other.textContent).toContain('Mac mini')
    expect(other.textContent).toContain('Offline')
    expect(within(other).queryByRole('button')).toBeNull()
  })

  it('macOS permissions fold into one row; a link that names them opens them unfolded', () => {
    const { unmount } = view(<Harness initial="devices" />)
    const toggle = screen.getByRole('button', { name: english.macPermissions })

    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(window.document.querySelector('[data-matrix-permissions-settings]')).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(window.document.querySelector('[data-matrix-permissions-settings]')).toBeTruthy()
    unmount()

    view(<Harness initial="macPermissions" />)
    expect(screen.getByRole('button', { name: english.macPermissions }).getAttribute('aria-expanded')).toBe('true')
    expect(window.document.querySelector('[data-matrix-permissions-settings]')).toBeTruthy()
  })

  it('Reporting sits in Privacy & security; Help keeps feedback only', () => {
    const { unmount } = view(<Harness initial="privacy" />)

    expect(within(section('privacy')).getByRole('button', { name: 'Share usage data' })).toBeTruthy()
    unmount()

    view(<Harness initial="help" />)
    expect(within(section('help')).queryByRole('button', { name: 'Share usage data' })).toBeNull()
    expect(within(section('help')).getByRole('button', { name: 'Feedback' })).toBeTruthy()
  })
})

describe('identity change', () => {
  it('another account never keeps this one’s row, Macs or section in front', async () => {
    const bridge = sources()
    window.atumMatrix = { ...window.atumMatrix, agentSources: bridge } as unknown as MatrixUiBridge
    const { rerender } = view(<Harness initial="yourMacs" />)

    await waitFor(() => expect(bridge.read).toHaveBeenCalledTimes(1))
    const other = { ...snapshot, identity: { ...snapshot.identity!, userId: '@someone-else:atum.chat' }, petScope: 'someone-else' }
    rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <Harness initial="yourMacs" state={other} />
      </I18nProvider>
    )

    await waitFor(() => expect(heading()).toBe('General'))
    const before = bridge.read.mock.calls.length
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Devices & Macs' }))
    // The Mac rows are read again for the new account, not carried over.
    await waitFor(() => expect(bridge.read.mock.calls.length).toBeGreaterThan(before))
    expect(selected()).toBe('devices')
  })
})

describe('callers outside the window', () => {
  it('a “Can use” fix opens Your Macs and steps the assistant card aside; the sources band opens Knowledge sources', () => {
    $assistantCard.set({ kind: 'agent', principal: 'agent:lan' })
    openMatrixYourMacs()

    expect($assistantCard.get()).toBeNull()
    expect($matrixSettingsRequest.get()?.pane).toBe('yourMacs')

    openMatrixConnections()
    expect($matrixSettingsRequest.get()?.pane).toBe('knowledgeSources')
  })

  it('every old label people may type opens a real section', () => {
    for (const [id, alias] of Object.entries(SETTINGS_SEARCH_ALIASES)) {
      view(<Harness initial={alias.pane} />)
      expect(selected()).toBe(id)
      cleanup()
    }

    const typed = Object.values(SETTINGS_SEARCH_ALIASES).flatMap(alias => alias.keywords)

    for (const old of ['Subscriptions', 'Your Macs', 'Device', 'Protons', 'About']) {
      expect(typed).toContain(old)
    }
  })
})
