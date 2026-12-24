import * as nodeNet from 'node:net'

import { describe, expect, it, vi } from 'vitest'

import {
  configureHighRttNetworkDefaults,
  HIGH_RTT_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS,
  HIGH_RTT_NODE_OPTION,
  withHighRttNodeOptions
} from './network-family-timeout'

describe('configureHighRttNetworkDefaults', () => {
  it('raises the default attempt timeout to 5000 ms when current default is lower', () => {
    let active = 250

    const setDefaultAutoSelectFamilyAttemptTimeout = vi.fn((value: number) => {
      active = value
    })

    const getDefaultAutoSelectFamilyAttemptTimeout = vi.fn(() => active)

    expect(
      configureHighRttNetworkDefaults({
        getDefaultAutoSelectFamilyAttemptTimeout,
        setDefaultAutoSelectFamilyAttemptTimeout
      })
    ).toBe(HIGH_RTT_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS)
    expect(setDefaultAutoSelectFamilyAttemptTimeout).toHaveBeenCalledExactlyOnceWith(5_000)
    expect(active).toBe(5_000)
  })

  it('does not lower an already higher timeout and is idempotent', () => {
    const setDefaultAutoSelectFamilyAttemptTimeout = vi.fn()
    const getDefaultAutoSelectFamilyAttemptTimeout = vi.fn(() => 8_000)

    expect(
      configureHighRttNetworkDefaults({
        getDefaultAutoSelectFamilyAttemptTimeout,
        setDefaultAutoSelectFamilyAttemptTimeout
      })
    ).toBe(8_000)
    expect(setDefaultAutoSelectFamilyAttemptTimeout).not.toHaveBeenCalled()
  })

  it('safely no-ops when the runtime does not expose the setter', () => {
    expect(configureHighRttNetworkDefaults({})).toBeUndefined()
  })

  it('sets the timeout when getter is absent', () => {
    const setDefaultAutoSelectFamilyAttemptTimeout = vi.fn()

    expect(configureHighRttNetworkDefaults({ setDefaultAutoSelectFamilyAttemptTimeout })).toBe(5_000)
    expect(setDefaultAutoSelectFamilyAttemptTimeout).toHaveBeenCalledExactlyOnceWith(5_000)
  })

  it('works against Node.js node:net directly without throwing', () => {
    const before = nodeNet.getDefaultAutoSelectFamilyAttemptTimeout()

    try {
      nodeNet.setDefaultAutoSelectFamilyAttemptTimeout(250)
      expect(configureHighRttNetworkDefaults()).toBe(5_000)
      expect(nodeNet.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(5_000)
    } finally {
      nodeNet.setDefaultAutoSelectFamilyAttemptTimeout(before)
    }
  })
})

describe('withHighRttNodeOptions', () => {
  it('returns the flag alone when NODE_OPTIONS is empty or unset', () => {
    expect(withHighRttNodeOptions()).toBe(HIGH_RTT_NODE_OPTION)
    expect(withHighRttNodeOptions('')).toBe(HIGH_RTT_NODE_OPTION)
    expect(withHighRttNodeOptions('   ')).toBe(HIGH_RTT_NODE_OPTION)
  })

  it('appends the flag while preserving existing flags', () => {
    expect(withHighRttNodeOptions('--max-old-space-size=4096 --dns-result-order=ipv4first')).toBe(
      `--max-old-space-size=4096 --dns-result-order=ipv4first ${HIGH_RTT_NODE_OPTION}`
    )
  })

  it('is idempotent and leaves an existing timeout flag untouched', () => {
    const once = withHighRttNodeOptions('--max-old-space-size=4096')
    expect(withHighRttNodeOptions(once)).toBe(once)
    expect(withHighRttNodeOptions('--network-family-autoselection-attempt-timeout=10000')).toBe(
      '--network-family-autoselection-attempt-timeout=10000'
    )
    expect(withHighRttNodeOptions('--network-family-autoselection-attempt-timeout 7500 --trace-warnings')).toBe(
      '--network-family-autoselection-attempt-timeout 7500 --trace-warnings'
    )
  })
})
