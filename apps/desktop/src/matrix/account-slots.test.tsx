import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixWalletState } from '../../shared/matrix-wallet'

import { scenarioSnapshot } from './playground/fixtures'
import { MatrixRailAccount } from './rail-account'
import { type MatrixSettingsPane, MatrixSettingsSheet } from './settings-sheet'

afterEach(cleanup)

const wallet: MatrixWalletState = {
  state: 'ready',
  wallet: {
    unit: 'micro_proton',
    balances: { available: 1_200_000_000, paid: 1_200_000_000, earned: 0, promo: 0, held: 0 },
    allowance: null,
    checkoutOpen: false
  }
}

function wrap(node: React.ReactNode) {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      {node}
    </I18nProvider>
  )
}

describe('the account menu', () => {
  it("offers the phone feature's entry, and a Protons row without a balance once a wallet exists", async () => {
    const onOpen = vi.fn()
    const onOpenSettings = vi.fn()
    const onOpenProtons = vi.fn()

    wrap(
      <MatrixRailAccount
        balance={wallet}
        fail={() => {}}
        onOpenChange={() => {}}
        onOpenProtons={onOpenProtons}
        onOpenSettings={onOpenSettings}
        open
        phone={{ icon: <span />, label: 'Use on phone', onOpen }}
        snapshot={scenarioSnapshot('chat')}
      />
    )

    const menu = await screen.findByRole('menu')
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Use on phone' }))
    expect(onOpen).toHaveBeenCalledOnce()
    const protons = within(menu).getByRole('menuitem', { name: /Protons/ })
    expect(protons.textContent).not.toContain('1,200')
    expect(menu.querySelector('[data-matrix-balance]')).toBeNull()
    fireEvent.click(protons)
    expect(onOpenProtons).toHaveBeenCalledOnce()
    expect(onOpenSettings).not.toHaveBeenCalled()
  })

  it('puts the top-up beside the Protons row', async () => {
    const onTopUp = vi.fn()
    const onOpenProtons = vi.fn()

    wrap(
      <MatrixRailAccount
        balance={wallet}
        fail={() => {}}
        onOpenChange={() => {}}
        onOpenProtons={onOpenProtons}
        onOpenSettings={() => {}}
        onTopUp={onTopUp}
        open
        snapshot={scenarioSnapshot('chat')}
      />
    )

    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Top up' }))
    expect(onTopUp).toHaveBeenCalledOnce()
    expect(onOpenProtons).not.toHaveBeenCalled()
  })

  it('wears the app menu recipe, not its own glass, type or row padding (REQ-RAIL-AVATAR-POPOVER-POLISH-01)', async () => {
    wrap(
      <MatrixRailAccount
        balance={wallet}
        fail={() => {}}
        onOpenChange={() => {}}
        onOpenSettings={() => {}}
        onTopUp={() => {}}
        open
        snapshot={scenarioSnapshot('chat')}
      />
    )

    const menu = await screen.findByRole('menu')

    // Only the width is its own; radius, padding and material come from the shared recipe.
    for (const name of ['atum-account-menu', 'rounded-xl', 'p-1.5']) {
      expect(menu.classList.contains(name)).toBe(false)
    }

    expect(menu.classList.contains('w-64')).toBe(true)

    // Rows are the stock item, as in every other menu: no bespoke size or inset.
    for (const item of within(menu).getAllByRole('menuitem')) {
      expect(item.className).not.toMatch(/text-\[13px\]|px-2\.5|py-1\.5|gap-2\.5/u)
    }

    // The signed-in face is the Kit's own 28px circle: no size or radius of its own.
    const face = menu.querySelector('[data-matrix-account-identity]')!.firstElementChild!
    expect(face.classList.contains('ak-avatar')).toBe(true)
    expect(face.className).not.toMatch(/size-|rounded-/u)
  })

  it('has neither while their providers are missing', async () => {
    wrap(
      <MatrixRailAccount
        fail={() => {}}
        onOpenChange={() => {}}
        onOpenSettings={() => {}}
        open
        snapshot={scenarioSnapshot('chat')}
      />
    )

    const menu = await screen.findByRole('menu')
    expect(within(menu).queryByRole('menuitem', { name: 'Use on phone' })).toBeNull()
    expect(menu.querySelector('[data-matrix-balance]')).toBeNull()
  })

  it('keeps your rail face free of status dots and says trouble with the button', () => {
    const closed = (snapshot: ReturnType<typeof scenarioSnapshot>) =>
      wrap(
        <MatrixRailAccount fail={() => {}} onOpenChange={() => {}} onOpenSettings={() => {}} open={false} snapshot={snapshot} />
      )

    const healthy = closed(scenarioSnapshot('chat'))
    const quiet = screen.getByRole('button', { name: /^Account: / })
    expect(healthy.container.querySelector('.atum-rail-account-dot')).toBeNull()
    expect(quiet.getAttribute('aria-describedby')).toBeNull()
    healthy.unmount()

    const offline = closed({ ...scenarioSnapshot('chat'), state: 'offline' })
    expect(offline.container.querySelector('.atum-rail-account-dot')).toBeNull()
    expect(screen.getByRole('button', { name: /^Account: /, description: 'Offline · reconnecting' })).toBeTruthy()
  })

  it('draws your face, initials or photo, as a 24px circle in the 36px nav frame, selected while open', async () => {
    const snapshot = scenarioSnapshot('chat')
    const userId = snapshot.identity?.userId ?? ''
    const face = (button: HTMLElement) => button.querySelector('[data-matrix-rail-account-face]')!.firstElementChild!

    const initials = wrap(
      <MatrixRailAccount fail={() => {}} onOpenChange={() => {}} onOpenSettings={() => {}} open={false} snapshot={snapshot} />
    )

    const closed = screen.getByRole('button', { name: /^Account: / })
    expect(closed.classList.contains('atum-nav-item')).toBe(true)
    expect(closed.getAttribute('aria-expanded')).toBe('false')
    expect(face(closed).tagName).toBe('SPAN')
    expect(face(closed).classList.contains('size-6')).toBe(true)
    expect(face(closed).classList.contains('rounded-full')).toBe(true)
    initials.unmount()

    const previous = window.atumMatrix
    const read = vi.fn(async () => ({ avatarUrl: 'data:image/png;base64,AAAA', avatarMxc: null, userId }))
    Object.assign(window, { atumMatrix: { ...previous, profiles: { read } } })

    try {
      wrap(<MatrixRailAccount fail={() => {}} onOpenChange={() => {}} onOpenSettings={() => {}} open snapshot={snapshot} />)
      const open = screen.getAllByRole('button', { hidden: true }).find(node => node.hasAttribute('data-matrix-rail-account'))!
      expect(open.getAttribute('aria-expanded')).toBe('true')
      await vi.waitFor(() => expect(face(open).tagName).toBe('IMG'))
      expect(face(open).classList.contains('size-6')).toBe(true)
      expect(face(open).classList.contains('rounded-full')).toBe(true)
    } finally {
      Object.assign(window, { atumMatrix: previous })
    }
  })
})

describe('Settings', () => {
  function sheet(pane: MatrixSettingsPane, extra: Partial<React.ComponentProps<typeof MatrixSettingsSheet>> = {}) {
    const onClose = vi.fn()
    const onPaneChange = vi.fn()

    wrap(
      <MatrixSettingsSheet
        fail={() => {}}
        onClose={onClose}
        onPaneChange={onPaneChange}
        open
        pane={pane}
        // No identity: this is about the slots, not the security panes.
        snapshot={{ ...scenarioSnapshot('chat'), identity: null }}
        {...extra}
      />
    )

    return { onClose, onPaneChange }
  }

  it('opens Protons on Billing & Protons with honest provider and empty states', () => {
    const { onPaneChange } = sheet('protons', { protons: { data: wallet, onLoadMore: () => {} } })

    expect(screen.getByRole('heading', { name: 'Billing & Protons' })).toBeTruthy()
    expect(screen.getByText('Available to spend')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /General/ }))
    expect(onPaneChange).toHaveBeenCalledWith('general')
    cleanup()

    sheet('protons')
    // The destination is stable; without a provider it says why no balance is shown.
    expect(within(screen.getByRole('navigation')).getByRole('button', { name: 'Billing & Protons' }).getAttribute('aria-current')).toBe('page')
    expect(window.document.querySelector('[data-matrix-settings-section="protons"]')).toBeNull()
    expect(screen.getByText('Proton balance and activity will appear here when the wallet is available.')).toBeTruthy()
    expect(screen.queryByText('Available to spend')).toBeNull()
    expect(window.document.querySelector('[data-matrix-balance]')).toBeNull()
  })

  it('keeps the phone out of Privacy & Security: it has one home, in the account menu', () => {
    sheet('privacy')
    expect(screen.queryByRole('button', { name: 'Use on phone' })).toBeNull()
  })

  it('does not mount the removed local-permissions checklist in Settings', () => {
    const status = vi.fn(async () => ({
      platform: 'unsupported' as const,
      permissions: {
        accessibility: 'unknown' as const,
        screen: 'unknown' as const,
        microphone: 'unknown' as const,
        automation: 'unknown' as const,
        files: 'unknown' as const,
        fullDisk: 'unknown' as const,
        location: 'unknown' as const
      }
    }))

    const previous = window.atumMatrix
    window.atumMatrix = { ...previous, permissions: { status, openSettings: vi.fn() } }

    try {
      sheet('account')
      expect(status).not.toHaveBeenCalled()
      cleanup()
      sheet('devices', { open: false })
      expect(status).not.toHaveBeenCalled()
      cleanup()
      sheet('devices')
      expect(status).not.toHaveBeenCalled()
      cleanup()
      fireEvent.focus(window)
      expect(status).not.toHaveBeenCalled()
    } finally {
      window.atumMatrix = previous
    }
  })
})
