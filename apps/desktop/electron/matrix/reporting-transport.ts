import { net } from 'electron'

const REPORTING_FETCH_TIMEOUT_MS = 15_000

/** Send reporting through Chromium without participating in the default session's credentials or cache. */
export function fetchMatrixReporting(url: string, init: RequestInit) {
  return net.fetch(url, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(REPORTING_FETCH_TIMEOUT_MS),
    credentials: 'omit',
    cache: 'no-store'
  })
}
