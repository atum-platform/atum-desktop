import type { CompanyAIView } from './company-desktop-adapter'

const DISPLAY_NAME = 'Chief of Staff'

export interface CompanyAIMentionMatch {
  start: number
  end: number
}

export function companyAIMentionMatch(text: string, cursor = text.length): CompanyAIMentionMatch | null {
  const before = text.slice(0, cursor)
  const match = /(^|\s)@([^@\n]*)$/u.exec(before)

  if (!match) {
    return null
  }

  const query = match[2]!.trim().toLocaleLowerCase()

  if (query && !DISPLAY_NAME.toLocaleLowerCase().startsWith(query)) {
    return null
  }

  return { start: cursor - match[2]!.length - 1, end: cursor }
}

export function insertCompanyAIMention(text: string, match: CompanyAIMentionMatch): string {
  return `${text.slice(0, match.start)}@${DISPLAY_NAME} ${text.slice(match.end)}`
}

/** The Chief of Staff is mentioned only while it can answer: a not-ready mention would wait forever. */
export function companyAIMentionUserIds(text: string, view: CompanyAIView | undefined): string[] {
  return view?.enabled && view.state === 'ready' && text.includes(`@${DISPLAY_NAME}`) ? [view.agent.userId] : []
}
