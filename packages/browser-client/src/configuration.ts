import { parseConfig, BrowserFailure } from './record'
import { parseDomainConfig } from './domain-record'

const LOOPBACK = ['127.0.0.1', 'localhost']

/**
 * The agent Screen's controller route (cloud-execution/2.3 `/v1/display`). `displayUrl` names it
 * directly; `deviceHubUrl` names the hub's `/v1` root, as desktop's `deviceHubUrl()` does
 * (apps/desktop/electron/matrix/device/connection.ts), and gains `/display`. Launch is `wss:` only;
 * proof also allows a loopback `ws:` hub with an explicit port. Absent means no Screen.
 */
function displayEndpoint(raw: { displayUrl?: unknown; deviceHubUrl?: unknown }, launch: boolean): string | undefined {
  const parse = (value: unknown, path: string): string => {
    let url: URL
    try { url = new URL(value as string) } catch { throw new BrowserFailure('configuration_required') }
    const loopback = !launch && url.protocol === 'ws:' && LOOPBACK.includes(url.hostname) && !!url.port
    if (typeof value !== 'string' || !(url.protocol === 'wss:' || loopback) || url.pathname.replace(/\/$/, '') !== path ||
        url.search || url.hash || url.username || url.password) throw new BrowserFailure('configuration_required')
    return `${url.protocol}//${url.host}${path}`
  }
  const direct = raw.displayUrl === undefined ? undefined : parse(raw.displayUrl, '/v1/display')
  const hub = raw.deviceHubUrl === undefined ? undefined : `${parse(raw.deviceHubUrl, '/v1')}/display`
  if (direct && hub && direct !== hub) throw new BrowserFailure('configuration_required')
  return direct ?? hub
}

export function runtimeConfiguration(value: unknown, origin: string) {
  const raw = value as { mode?: unknown; domain?: unknown; displayUrl?: unknown; deviceHubUrl?: unknown } | null
  const matrix = parseConfig(value, origin)
  if (raw?.mode !== undefined && !['proof', 'launch'].includes(raw.mode as string)) throw new BrowserFailure('configuration_required')
  const domain = parseDomainConfig(raw?.domain, matrix)
  const launch = raw?.mode === 'launch'
  if (launch && (!domain || new URL(origin).protocol !== 'https:' || new URL(domain.apiBaseUrl).protocol !== 'https:' ||
      new URL(matrix.baseUrl).protocol !== 'https:')) throw new BrowserFailure('configuration_required')
  const displayUrl = displayEndpoint(raw ?? {}, launch)
  // The Screen authenticates as the account owner principal: it needs the account grant.
  if (displayUrl && !domain) throw new BrowserFailure('configuration_required')
  return { matrix, domain, launch, ...(displayUrl ? { displayUrl } : {}) }
}
