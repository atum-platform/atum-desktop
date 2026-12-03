import { describe, expect, it } from 'vitest'

import {
  MATRIX_BROWSER_RETURN_WINDOW_MS,
  matrixFrontAction,
  MatrixFrontPolicy,
  type MatrixFrontReason,
  mayFocusViewContents
} from './window-focus'

const DIRECT: MatrixFrontReason[] = ['notification', 'menu', 'deep_link', 'pet']
const RETURNS: MatrixFrontReason[] = ['browser_return', 'sign_in_finished']

describe('matrixFrontAction', () => {
  it('shows the window for explicit clicks and links even while another app is active', () => {
    for (const reason of DIRECT) {
      expect(matrixFrontAction(reason, { now: 1_000, platform: 'darwin', macAppActive: false })).toBe('show')
    }
  })

  it('presents the window normally at startup on other platforms', () => {
    expect(matrixFrontAction('startup', { now: 1_000, platform: 'win32' })).toBe('show')
    expect(matrixFrontAction('startup', { now: 1_000, platform: 'linux' })).toBe('show')
  })

  it('on macOS never raises for our binary run again by a sidecar or script', () => {
    expect(matrixFrontAction('second_instance', { now: 1_000, platform: 'darwin' })).toBe('none')
    expect(matrixFrontAction('second_instance', { now: 1_000, browserTripAt: 1_000, platform: 'darwin' })).toBe('none')
    expect(matrixFrontAction('second_instance', { now: 1_000 })).toBe('none')
  })

  it('elsewhere a relaunch arrives as second-instance and still shows the window', () => {
    expect(matrixFrontAction('second_instance', { now: 1_000, platform: 'win32' })).toBe('show')
    expect(matrixFrontAction('second_instance', { now: 1_000, platform: 'linux' })).toBe('show')
  })

  it('takes the screen back only for a browser trip started in this session, within the window', () => {
    for (const reason of RETURNS) {
      expect(matrixFrontAction(reason, { now: 1_000 })).toBe('none')
      expect(matrixFrontAction(reason, { now: 61_000, browserTripAt: 1_000 })).toBe('steal')
      expect(matrixFrontAction(reason, { now: 1_000 + MATRIX_BROWSER_RETURN_WINDOW_MS, browserTripAt: 1_000 })).toBe('steal')
      expect(matrixFrontAction(reason, { now: 1_001 + MATRIX_BROWSER_RETURN_WINDOW_MS, browserTripAt: 1_000 })).toBe('none')
      // A clock that went backwards is not a fresh trip.
      expect(matrixFrontAction(reason, { now: 500, browserTripAt: 1_000 })).toBe('none')
    }
  })
})

describe('MatrixFrontPolicy', () => {
  it('handles a macOS reopen only when AppKit has activated the app', () => {
    const policy = new MatrixFrontPolicy(() => 1_000, 'darwin')

    expect(policy.decide('mac_reopen')).toBe('none')
    expect(policy.decide('startup')).toBe('show_inactive')

    policy.setMacAppActive(true)
    expect(policy.decide('mac_reopen')).toBe('show')
    expect(policy.decide('startup')).toBe('show')

    policy.setMacAppActive(false)
    expect(policy.decide('mac_reopen')).toBe('none')
    expect(policy.decide('startup')).toBe('show_inactive')
  })

  it('a background reconnect hours after a sign-in stays behind the active app', () => {
    let now = 10_000
    const policy = new MatrixFrontPolicy(() => now, 'darwin')

    expect(policy.decide('browser_return')).toBe('none')

    policy.browserTripStarted()
    now += 30_000
    expect(policy.decide('browser_return')).toBe('steal')
    expect(policy.decide('sign_in_finished')).toBe('steal')

    now += 4 * 60 * 60_000
    expect(policy.decide('browser_return')).toBe('none')
    expect(policy.decide('second_instance')).toBe('none')
  })
})

describe('mayFocusViewContents', () => {
  const window = (focused: boolean, destroyed = false) => ({ isFocused: () => focused, isDestroyed: () => destroyed })

  it('focuses an embedded view only while its window already has focus', () => {
    expect(mayFocusViewContents(window(true))).toBe(true)
    expect(mayFocusViewContents(window(false))).toBe(false)
    expect(mayFocusViewContents(window(true, true))).toBe(false)
    expect(mayFocusViewContents(null)).toBe(false)
    expect(mayFocusViewContents(undefined)).toBe(false)
  })
})
