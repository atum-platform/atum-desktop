import * as nodeNet from 'node:net'

/**
 * Node.js Happy Eyeballs (`autoSelectFamily`) defaults to 250 ms per address-family
 * attempt. On IPv4-only mobile hotspots, roaming links, or hotel Wi-Fi where IPv6
 * fails immediately with `EHOSTUNREACH` and TCP SYN-ACK RTT to Cloudflare exceeds
 * 250 ms, bare `fetch()` calls abort in ~500 ms with `AggregateError [ETIMEDOUT]`.
 *
 * Raising the per-attempt timeout to 5 000 ms preserves Happy Eyeballs dual-stack
 * fallback while giving high-RTT links room to complete the TCP handshake.
 */
export const HIGH_RTT_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS = 5_000

export const HIGH_RTT_NODE_OPTION_FLAG = '--network-family-autoselection-attempt-timeout'

export const HIGH_RTT_NODE_OPTION = `${HIGH_RTT_NODE_OPTION_FLAG}=${HIGH_RTT_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS}`

const EXISTING_ATTEMPT_TIMEOUT_FLAG = /(?:^|\s)--network-family-autoselection-attempt-timeout(?:=|\s|$)/u

export interface AutoSelectFamilyTimeoutApi {
  getDefaultAutoSelectFamilyAttemptTimeout?: () => number
  setDefaultAutoSelectFamilyAttemptTimeout?: (value: number) => void
}

/**
 * Raise Node's Happy Eyeballs per-attempt timeout for the current process when its
 * active default is below `minTimeoutMs`. Safe no-op when already `>= minTimeoutMs`
 * or when the runtime does not expose the API.
 */
export function configureHighRttNetworkDefaults(
  api: AutoSelectFamilyTimeoutApi = nodeNet,
  minTimeoutMs = HIGH_RTT_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS
): number | undefined {
  if (typeof api.setDefaultAutoSelectFamilyAttemptTimeout !== 'function') {
    return undefined
  }

  let current: number | undefined

  if (typeof api.getDefaultAutoSelectFamilyAttemptTimeout === 'function') {
    try {
      current = api.getDefaultAutoSelectFamilyAttemptTimeout()
    } catch {
      current = undefined
    }
  }

  if (typeof current === 'number' && Number.isFinite(current) && current >= minTimeoutMs) {
    return current
  }

  try {
    api.setDefaultAutoSelectFamilyAttemptTimeout(minTimeoutMs)

    return minTimeoutMs
  } catch {
    return current
  }
}

/**
 * Append `--network-family-autoselection-attempt-timeout=<timeoutMs>` to `NODE_OPTIONS`
 * only when the flag is not already present, preserving any existing flags cleanly.
 */
export function withHighRttNodeOptions(
  existingNodeOptions?: string,
  timeoutMs = HIGH_RTT_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS
): string {
  const trimmed = existingNodeOptions?.trim() ?? ''
  const flag = `${HIGH_RTT_NODE_OPTION_FLAG}=${timeoutMs}`

  if (!trimmed) {
    return flag
  }

  if (EXISTING_ATTEMPT_TIMEOUT_FLAG.test(trimmed)) {
    return trimmed
  }

  return `${trimmed} ${flag}`
}
