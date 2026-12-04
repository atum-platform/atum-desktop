import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $appViewOverlayCount } from '@/store/app-view-overlay'

import {
  AtumOrientationCards,
  calculateOrientationTransit,
  ORIENTATION_HANDOFF_MS,
  ORIENTATION_REDUCED_HANDOFF_MS
} from './orientation-cards'

function reducedMotion(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({ addEventListener: vi.fn(), matches, removeEventListener: vi.fn() }))
  })
}

function title() {
  return screen.getByRole('heading').textContent
}

beforeEach(() => {
  vi.useFakeTimers()
  reducedMotion(false)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AtumOrientationCards', () => {
  it('walks the four cards with Next and ends on Start chatting', () => {
    const complete = vi.fn()
    render(<AtumOrientationCards greetingReady={false} onComplete={complete} />)

    const dialog = screen.getByRole('dialog', { name: 'How Atum works' })
    expect(title()).toBe('Your assistants')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(title()).toBe('Work')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(title()).toBe('Discover')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(title()).toBe('Leave your Mac on')
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Start chatting' }))
    expect(dialog.getAttribute('data-handoff')).toBe('true')
    expect(complete).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(ORIENTATION_HANDOFF_MS))
    expect(complete).toHaveBeenCalledOnce()
  })

  it('moves with the arrow keys and Enter, and Esc leaves from any card', () => {
    const complete = vi.fn()
    render(<AtumOrientationCards greetingReady={false} onComplete={complete} />)

    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(title()).toBe('Discover')
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(title()).toBe('Work')
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(title()).toBe('Your assistants')

    fireEvent.keyDown(document.body, { key: 'Escape' })
    act(() => vi.advanceTimersByTime(ORIENTATION_HANDOFF_MS))
    expect(complete).toHaveBeenCalledOnce()
  })

  it('keeps its keys from the chat underneath', () => {
    const underneath = vi.fn()
    window.addEventListener('keydown', underneath)

    try {
      render(<AtumOrientationCards greetingReady={false} onComplete={vi.fn()} />)
      fireEvent.keyDown(document.body, { key: 'ArrowRight' })
      expect(underneath).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', underneath)
    }
  })

  it('Skip goes straight to the chat, once, however often it is pressed', () => {
    const complete = vi.fn()
    render(<AtumOrientationCards greetingReady={false} onComplete={complete} />)

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    act(() => vi.advanceTimersByTime(ORIENTATION_HANDOFF_MS * 3))
    expect(complete).toHaveBeenCalledOnce()
  })

  it.each([false, true])('returns keyboard focus when Skip starts the handoff (replay=%s)', replay => {
    const complete = vi.fn()
    render(<><button>Help</button><textarea aria-label="Chat" id="matrix-composer" /></>)
    const destination = replay ? screen.getByRole('button', { name: 'Help' }) : screen.getByRole('textbox', { name: 'Chat' })
    if (replay) {destination.focus()}

    render(<AtumOrientationCards greetingReady={false} onComplete={complete} />)
    const dialog = screen.getByRole('dialog')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))

    expect(document.activeElement).toBe(destination)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(dialog.getAttribute('data-handoff')).toBe('true')
    expect(dialog.hasAttribute('inert')).toBe(true)
    expect(complete).not.toHaveBeenCalled()
  })

  it('never waits for the greeting: the quiet line only says where it is', () => {
    const complete = vi.fn()
    const view = render(<AtumOrientationCards greetingReady={false} onComplete={complete} />)

    expect(screen.getByRole('status').textContent).toBe('Your assistant is writing its hello…')
    view.rerender(<AtumOrientationCards greetingReady onComplete={complete} />)
    expect(screen.getByRole('status').textContent).toBe('Your assistant said hello.')
    view.rerender(<AtumOrientationCards greetingReady={false} onComplete={complete} />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    act(() => vi.advanceTimersByTime(ORIENTATION_HANDOFF_MS))
    expect(complete).toHaveBeenCalledOnce()
  })

  it('shows the real specialists on the Discover card with what each one does', () => {
    render(<AtumOrientationCards greetingReady={false} onComplete={vi.fn()} />)
    const discover = document.querySelector('[data-orientation-card="discover"]')!
    const apps = [...discover.querySelectorAll('[data-orientation-app]')]

    expect(apps.map(app => app.getAttribute('data-orientation-app'))).toEqual(['Moon', 'Andy', 'Taylor', 'Ben'])
    expect(apps.map(app => app.querySelector('small')?.textContent)).toEqual([
      'Astrology readings',
      'Emotional wellbeing',
      'Investment research',
      'Career guidance'
    ])
    // Apps are squircles in the Kit's frame; Moon is its own app face.
    expect(apps.every(app => app.querySelector('.ak-appicon-frame > img.ak-appicon'))).toBe(true)
    expect(apps[0]!.querySelector('img')!.getAttribute('src')).toContain('moon-app-icon.png')
  })

  it('does not restart the handoff when its parent rerenders', () => {
    const first = vi.fn()
    const latest = vi.fn()
    const view = render(<AtumOrientationCards greetingReady={false} onComplete={first} />)

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    act(() => vi.advanceTimersByTime(ORIENTATION_HANDOFF_MS - 100))
    view.rerender(<AtumOrientationCards greetingReady onComplete={latest} />)
    act(() => vi.advanceTimersByTime(100))
    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledOnce()
  })

  it('fades out without moving anything under reduced motion', () => {
    reducedMotion(true)
    const complete = vi.fn()
    render(<AtumOrientationCards greetingReady={false} onComplete={complete} />)

    const dialog = screen.getByRole('dialog')
    expect(dialog.getAttribute('data-reduced')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(dialog.getAttribute('data-transit')).toBeNull()
    act(() => vi.advanceTimersByTime(ORIENTATION_REDUCED_HANDOFF_MS - 1))
    expect(complete).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(complete).toHaveBeenCalledOnce()
  })

  it('computes the mark transit between rect centres and sizes', () => {
    expect(calculateOrientationTransit(new DOMRect(500, 300, 24, 24), new DOMRect(92, 118, 40, 40))).toEqual({
      x: -400,
      y: -174,
      scale: 40 / 24
    })
  })

  it('holds the native app-view overlay while mounted and releases it on unmount', () => {
    expect($appViewOverlayCount.get()).toBe(0)
    const view = render(<AtumOrientationCards greetingReady={false} onComplete={vi.fn()} />)
    expect($appViewOverlayCount.get()).toBe(1)
    view.unmount()
    expect($appViewOverlayCount.get()).toBe(0)
  })

  it('hides the greeting status hint when showGreetingStatus is false (replay)', () => {
    render(<AtumOrientationCards greetingReady={false} onComplete={vi.fn()} showGreetingStatus={false} />)
    expect(screen.queryByRole('status')).toBeNull()
    expect(window.document.querySelector('.atum-orient-hint')).toBeNull()
  })

  it('announces step progress, title, and description in a single polite live region', () => {
    const view = render(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumOrientationCards greetingReady={false} onComplete={vi.fn()} showGreetingStatus={false} />
      </I18nProvider>
    )

    const liveRegions = view.container.querySelectorAll('[aria-live="polite"]')
    expect(liveRegions).toHaveLength(1)
    const live = liveRegions[0]!
    expect(live.textContent).toContain('1 of 4')
    expect(live.textContent).toContain('Your assistants')
    expect(live.textContent).toContain('Talk to them like people. They get things done for you.')

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(live.textContent).toContain('2 of 4')
    expect(live.textContent).toContain('Work')
    expect(live.textContent).toContain('Documents and tasks, done with your assistant on your Mac.')

    view.unmount()

    const viView = render(
      <I18nProvider configClient={null} initialLocale="vi">
        <AtumOrientationCards greetingReady={false} onComplete={vi.fn()} showGreetingStatus={false} />
      </I18nProvider>
    )

    expect(viView.container.querySelector('[aria-live="polite"]')?.textContent).toContain('1 / 4')
  })

  it('falls back to the rail account button on handoff when neither previous focus nor composer is available (Work replay)', () => {
    render(<button data-matrix-rail-account type="button">Account</button>)
    const railAccount = screen.getByRole('button', { name: 'Account' })

    render(<AtumOrientationCards greetingReady={false} onComplete={vi.fn()} showGreetingStatus={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))

    expect(window.document.activeElement).toBe(railAccount)
  })
})
