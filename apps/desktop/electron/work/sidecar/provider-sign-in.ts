export const WORK_PROVIDER_SIGN_IN_CHANNEL = 'atum:work:open-provider-sign-in'
export const WORK_ANTIGRAVITY_SIGN_IN_COPY_CHANNEL = 'atum:work:copy-antigravity-sign-in'

const CODEX_PATHS = new Set(['/oauth/authorize', '/authorize', '/api/accounts/authorize', '/codex/device'])
const CLAUDE_ORIGINS = new Set(['https://claude.ai', 'https://platform.claude.com', 'https://console.anthropic.com'])

function antigravitySignIn(url: URL): boolean {
  const state = url.searchParams.get('state')

  if (url.origin !== 'https://accounts.google.com' || url.searchParams.getAll('redirect_uri').length !== 1 ||
      url.searchParams.getAll('response_type').length !== 1 || url.searchParams.get('response_type') !== 'code' ||
      url.searchParams.getAll('state').length !== 1 || !state || state.length > 512 || /\s/u.test(state)) {
    return false
  }

  const redirect = url.searchParams.get('redirect_uri')!

  if (url.pathname === '/o/oauth2/auth') {
    return redirect === 'https://antigravity.google/oauth-callback'
  }

  // Antigravity's local callback uses an ephemeral loopback port.
  const port = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{3,4})\/$/u.exec(redirect)?.[1]

  return url.pathname === '/o/oauth2/v2/auth' && Number(port) >= 1_024 && Number(port) <= 65_535
}

/** Work owns the auth exchange. Main opens only the supported providers' sign-in pages. */
export function workProviderSignInUrl(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }

  const { provider, url } = value as { provider?: unknown; url?: unknown }

  if (typeof url !== 'string' || url.length > 16_384 || /[^!-~]|\\/u.test(url)) {
    return undefined
  }

  const parsed = URL.parse(url)

  if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) {
    return undefined
  }

  switch (provider) {
    case 'antigravity':
      return antigravitySignIn(parsed) ? url : undefined

    case 'codex':
      return parsed.origin === 'https://auth.openai.com' && CODEX_PATHS.has(parsed.pathname) ? url : undefined

    case 'claudeAgent':
      return (CLAUDE_ORIGINS.has(parsed.origin) && parsed.pathname === '/oauth/authorize') ||
        (parsed.origin === 'https://claude.com' && parsed.pathname === '/cai/oauth/authorize') ? url : undefined

    default:
      return undefined
  }
}
