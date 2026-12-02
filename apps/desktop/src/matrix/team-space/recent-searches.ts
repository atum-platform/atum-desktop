/**
 * Mattermost's recent searches, per account and company, on this device. They are the person's own
 * words, kept locally (never synced or sent anywhere) and cleared with the browser's site data.
 */
export const RECENT_SEARCHES_MAX = 5

function key(accountKey: string, companyId: string): string {
  return `atum.team-space.recent-searches:${accountKey}:${companyId}`
}

export function readRecentSearches(accountKey: string, companyId: string): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key(accountKey, companyId)) ?? '[]')

    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 200).slice(0, RECENT_SEARCHES_MAX)
      : []
  } catch {
    return []
  }
}

function write(accountKey: string, companyId: string, list: string[]): string[] {
  try {
    window.localStorage.setItem(key(accountKey, companyId), JSON.stringify(list))
  } catch {
    // Recent searches are a convenience: search still works without them.
  }

  return list
}

/** The newest search first; the same words again move to the top instead of repeating. */
export function rememberRecentSearch(accountKey: string, companyId: string, query: string): string[] {
  const trimmed = query.trim()

  if (!trimmed) {return readRecentSearches(accountKey, companyId)}

  return write(accountKey, companyId, [trimmed, ...readRecentSearches(accountKey, companyId).filter(item => item !== trimmed)]
    .slice(0, RECENT_SEARCHES_MAX))
}

export function forgetRecentSearch(accountKey: string, companyId: string, query: string): string[] {
  return write(accountKey, companyId, readRecentSearches(accountKey, companyId).filter(item => item !== query))
}
