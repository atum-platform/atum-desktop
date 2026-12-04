import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $appViewOverlayCount } from '@/store/app-view-overlay'

import { matrixOrientationDecision, MatrixOrientationGate } from './orientation-gate'

const SEEN = 'hermes.desktop.atum.welcomeSeen'
const identity = { userId: '@person:atum.test', deviceId: 'MAC' }
const newAccount = { identity, firstRunOpen: true as const, firstRunWelcome: 'open' as const }

function replayBridge() {
  let replay = () => {}
  const unsubscribe = vi.fn()

  return {
    bridge: {
      orientation: {
        onReplay: (listener: () => void) => {
          replay = listener

          return unsubscribe
        }
      }
    },
    replay: () => act(() => replay()),
    unsubscribe
  }
}

beforeEach(() => window.localStorage.removeItem(SEEN))
afterEach(cleanup)

describe('matrixOrientationDecision', () => {
  it('opens for a new account, never for an existing one, and waits while the record is read', () => {
    expect(matrixOrientationDecision(newAccount)).toBe(true)
    // A second Mac joining an existing account: main reads `done`.
    expect(matrixOrientationDecision({ identity, firstRunWelcome: 'done' })).toBe(false)
    expect(matrixOrientationDecision({ identity, firstRunWelcome: 'dismissed' })).toBe(false)
    expect(matrixOrientationDecision({ identity, firstRunWelcome: 'unseen' })).toBeNull()
    expect(matrixOrientationDecision({ identity, firstRunWelcome: 'unknown' })).toBeNull()
    expect(matrixOrientationDecision({ identity, firstRunWelcome: 'open' })).toBeNull()
    expect(matrixOrientationDecision({ ...newAccount, identity: null })).toBeNull()
  })
})

describe('MatrixOrientationGate', () => {
  it('shows once for a new account and records it as seen', () => {
    const { bridge } = replayBridge()
    const view = render(<MatrixOrientationGate bridge={bridge} settled snapshot={newAccount} />)

    expect(screen.getByRole('dialog', { name: 'How Atum works' })).toBeTruthy()
    expect(window.localStorage.getItem(SEEN)).toBe('true')
    view.unmount()

    render(<MatrixOrientationGate bridge={bridge} settled snapshot={newAccount} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('never shows on a Mac joining an existing account, even if the record changes later', () => {
    const { bridge } = replayBridge()

    const view = render(
      <MatrixOrientationGate bridge={bridge} settled snapshot={{ identity, firstRunWelcome: 'done' }} />
    )

    view.rerender(<MatrixOrientationGate bridge={bridge} settled snapshot={newAccount} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('waits for the first snapshot and the account record before deciding', () => {
    const { bridge } = replayBridge()
    const view = render(<MatrixOrientationGate bridge={bridge} settled={false} snapshot={newAccount} />)

    expect(screen.queryByRole('dialog')).toBeNull()
    view.rerender(<MatrixOrientationGate bridge={bridge} settled snapshot={{ identity, firstRunWelcome: 'unseen' }} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    view.rerender(<MatrixOrientationGate bridge={bridge} settled snapshot={newAccount} />)
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('replays from Help › How Atum works, whatever the account, without showing the first-run greeting hint', () => {
    window.localStorage.setItem(SEEN, 'true')
    const { bridge, replay, unsubscribe } = replayBridge()
    const onOpenChange = vi.fn()

    const view = render(
      <MatrixOrientationGate
        bridge={bridge}
        onOpenChange={onOpenChange}
        settled
        snapshot={{ identity, firstRunWelcome: 'done' }}
      />
    )

    expect(screen.queryByRole('dialog')).toBeNull()
    expect($appViewOverlayCount.get()).toBe(0)
    replay()
    expect(screen.getByRole('dialog', { name: 'How Atum works' })).toBeTruthy()
    expect($appViewOverlayCount.get()).toBe(1)
    expect(screen.queryByRole('status')).toBeNull()
    expect(window.document.querySelector('.atum-orient-hint')).toBeNull()
    expect(onOpenChange).toHaveBeenLastCalledWith(true)

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onOpenChange).toHaveBeenLastCalledWith(false)

    view.unmount()
    expect($appViewOverlayCount.get()).toBe(0)
    expect(unsubscribe).toHaveBeenCalledOnce()
  })

  it('tells the cards when the greeting has arrived', () => {
    const { bridge } = replayBridge()
    const view = render(<MatrixOrientationGate bridge={bridge} settled snapshot={newAccount} />)

    expect(screen.getByRole('status').textContent).toBe('Your assistant is writing its hello…')
    view.rerender(
      <MatrixOrientationGate bridge={bridge} settled snapshot={{ ...newAccount, firstRunGreetingReplyId: '$hello' }} />
    )
    expect(screen.getByRole('status').textContent).toBe('Your assistant said hello.')
  })

  it('hides the greeting status hint on Help replay even while firstRunWelcome is still open', () => {
    window.localStorage.setItem(SEEN, 'true')
    const { bridge, replay } = replayBridge()

    render(<MatrixOrientationGate bridge={bridge} settled snapshot={newAccount} />)
    expect(screen.queryByRole('dialog')).toBeNull()

    replay()
    expect(screen.getByRole('dialog', { name: 'How Atum works' })).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
    expect(window.document.querySelector('.atum-orient-hint')).toBeNull()
  })
})
