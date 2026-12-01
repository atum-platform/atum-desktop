export type MatrixCompanySearchTab = 'messages' | 'files'
export type MatrixCompanySearchFileType = 'all' | 'images' | 'pdfs' | 'documents' | 'other'
export type MatrixCompanySearchOperator = 'from' | 'in' | 'before' | 'after' | 'on'
export type MatrixCompanySearchQueryError = 'duplicate_operator' | 'invalid_date' | 'invalid_operator' | 'invalid_range' | 'unterminated_quote'

export interface MatrixCompanySearchTerm {
  value: string
  quoted: boolean
  /** Mattermost's trailing `*`: words that begin with the value. */
  prefix?: boolean
}

export interface MatrixCompanySearchChip {
  operator: MatrixCompanySearchOperator | 'phrase' | 'exclude'
  value: string
  label: string
}

export interface ParsedMatrixCompanySearchQuery {
  raw: string
  terms: MatrixCompanySearchTerm[]
  /** The first `from:`; `fromAll` holds every one (repeated senders are an OR, as on the Shell). */
  from?: string
  /** The first `in:`; `inAll` holds every one (repeated rooms are an OR, as on the Shell). */
  in?: string
  fromAll: string[]
  inAll: string[]
  before?: string
  after?: string
  /** Mattermost's `on:`: that one calendar day. */
  on?: string
  /** Mattermost's exclusions: `-term`, `-"phrase"`. */
  excluded: MatrixCompanySearchTerm[]
  /** `-in:#channel` (or any `in:` form), any number of them. */
  excludedIn: string[]
  /** `-from:@person` or `-from:me`, any number of them. */
  excludedFrom: string[]
  chips: MatrixCompanySearchChip[]
  errors: MatrixCompanySearchQueryError[]
  /** Search term sent to Matrix when the query can stay server-side. */
  serverTerm: string
}

interface Token {
  value: string
  quoted: boolean
  closed: boolean
  negated?: boolean
}

/** Reads one quoted value starting at the opening quote; returns the text, whether it closed, and the next index. */
function quotedAt(raw: string, start: number): { value: string; closed: boolean; next: number } {
  let index = start + 1
  let value = ''

  while (index < raw.length) {
    const character = raw[index]!

    if (character === '"') {
      return { value, closed: true, next: index + 1 }
    }

    if (character === '\\' && ['"', '\\'].includes(raw[index + 1] ?? '')) {
      value += raw[index + 1]
      index += 2

      continue
    }

    value += character
    index += 1
  }

  return { value, closed: false, next: index }
}

function tokens(raw: string): Token[] {
  const result: Token[] = []
  let index = 0

  while (index < raw.length) {
    while (/\s/u.test(raw[index] ?? '')) {index += 1}

    if (index >= raw.length) {break}

    // A hyphen right before a quote negates the phrase (Mattermost's `-"exact words"`).
    const negatedPhrase = raw[index] === '-' && raw[index + 1] === '"'

    if (negatedPhrase) {index += 1}

    if (raw[index] === '"') {
      const quoted = quotedAt(raw, index)
      index = quoted.next
      result.push({ value: quoted.value, quoted: true, closed: quoted.closed, ...(negatedPhrase ? { negated: true } : {}) })

      continue
    }

    const start = index
    let token: Token | undefined

    while (index < raw.length && !/\s/u.test(raw[index] ?? '')) {
      // `in:"Release Planning"` and `from:"…"`: an operator's quoted value may hold spaces (the Shell's grammar).
      if (raw[index] === '"' && /^-?(?:in|from):$/iu.test(raw.slice(start, index))) {
        const quoted = quotedAt(raw, index)
        token = { value: `${raw.slice(start, index)}${quoted.value}`, quoted: false, closed: quoted.closed }
        index = quoted.next

        break
      }

      index += 1
    }

    result.push(token ?? { value: raw.slice(start, index), quoted: false, closed: true })
  }

  return result
}

function validDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value)

  if (!match) {return false}
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function uniqueErrors(errors: MatrixCompanySearchQueryError[]): MatrixCompanySearchQueryError[] {
  return [...new Set(errors)]
}

function label(value: string): string {
  return /\s/u.test(value) ? `"${value}"` : value
}

/** Parse the small, intentionally familiar Team space search language without reading any authority. */
export function parseMatrixCompanySearchQuery(raw: string): ParsedMatrixCompanySearchQuery {
  const parsed: ParsedMatrixCompanySearchQuery = {
    raw,
    terms: [],
    fromAll: [],
    inAll: [],
    excluded: [],
    excludedIn: [],
    excludedFrom: [],
    chips: [],
    errors: [],
    serverTerm: ''
  }

  const seen = new Set<MatrixCompanySearchOperator>()

  // The Shell's grammar (wave 2, 1.13): `from:` takes me, a handle with or without `@`, a full Matrix user ID or a
  // member reference; `in:` takes `#name`, a name or its hyphenated form (quoted when it has spaces), a target UUID,
  // a Matrix room ID, or a DM peer's `@handle`. Matrix fallback narrows what it can resolve of these.
  const validValue = (name: MatrixCompanySearchOperator, value: string) => name === 'from'
    ? value === 'me' || /^@?[^\s@|":]+(?::[^\s|"]+)?$/u.test(value)
    : name === 'in'
      ? value.trim().length > 0 && value.length <= 255 && !value.includes('|') && !value.includes('\u0000')
      : validDate(value)

  for (const read of tokens(raw.trim())) {
    // Mattermost's exclusion: a leading hyphen on a word, a phrase, or an in:/from: modifier.
    const negated = Boolean(read.negated) || (!read.quoted && read.value.length > 1 && read.value.startsWith('-'))
    const token = negated && !read.quoted ? { ...read, value: read.value.slice(1) } : read

    if (!token.closed && !token.quoted) {parsed.errors.push('unterminated_quote')}

    if (token.quoted) {
      if (!token.closed) {parsed.errors.push('unterminated_quote')}

      if (token.value && negated) {
        parsed.excluded.push({ value: token.value, quoted: true })
        parsed.chips.push({ operator: 'exclude', value: token.value, label: `-“${token.value}”` })
      } else if (token.value) {
        parsed.terms.push({ value: token.value, quoted: true })
        parsed.chips.push({ operator: 'phrase', value: token.value, label: `“${token.value}”` })
      }

      continue
    }

    const operator = /^(from|in|before|after|on):(.*)$/iu.exec(token.value)

    if (!operator) {
      if (!token.value) {continue}

      // A wildcard sits only at a word's end (Mattermost): `rea*`, never `*each` or `re*ch`.
      const star = token.value.indexOf('*')

      if (star >= 0 && (star !== token.value.length - 1 || star === 0)) {
        parsed.errors.push('invalid_operator')

        continue
      }

      const term = { value: star < 0 ? token.value : token.value.slice(0, -1), quoted: false, ...(star < 0 ? {} : { prefix: true }) }

      if (negated) {
        parsed.excluded.push(term)
        parsed.chips.push({ operator: 'exclude', value: term.value, label: `-${token.value}` })
      } else {
        parsed.terms.push(term)
      }

      continue
    }

    const name = operator[1]!.toLocaleLowerCase('en-US') as MatrixCompanySearchOperator
    const value = operator[2]!

    if (negated) {
      if ((name !== 'in' && name !== 'from') || !validValue(name, value)) {
        parsed.errors.push('invalid_operator')

        continue
      }

      ;(name === 'in' ? parsed.excludedIn : parsed.excludedFrom).push(value)
      parsed.chips.push({ operator: 'exclude', value, label: `-${name}:${label(value)}` })

      continue
    }

    // Repeated senders and rooms are an OR within their own kind (the Shell's rule); dates still say one each.
    if (name === 'from' || name === 'in') {
      if (!validValue(name, value)) {
        parsed.errors.push('invalid_operator')

        continue
      }

      ;(name === 'in' ? parsed.inAll : parsed.fromAll).push(value)
      parsed[name] ??= value
      parsed.chips.push({ operator: name, value, label: `${name}:${label(value)}` })

      continue
    }

    if (seen.has(name)) {
      parsed.errors.push('duplicate_operator')

      continue
    }

    seen.add(name)

    if (!validValue(name, value)) {
      parsed.errors.push(name === 'before' || name === 'after' || name === 'on' ? 'invalid_date' : 'invalid_operator')

      continue
    }

    parsed[name] = value
    parsed.chips.push({ operator: name, value, label: `${name}:${value}` })
  }

  if ((parsed.before && parsed.after && parsed.before <= parsed.after) ||
    (parsed.on && ((parsed.before && parsed.on >= parsed.before) || (parsed.after && parsed.on <= parsed.after)))) {
    parsed.errors.push('invalid_range')
  }

  parsed.errors = uniqueErrors(parsed.errors)
  parsed.serverTerm = parsed.terms.map(term => term.value).join(' ').trim()

  return parsed
}

/** Dates are calendar dates in the Mac's current timezone, matching what the result row shows. */
export function matrixCompanySearchDate(at: number): string {
  const date = new Date(at)
  const year = date.getFullYear().toString().padStart(4, '0')
  const month = (date.getMonth() + 1).toString().padStart(2, '0')
  const day = date.getDate().toString().padStart(2, '0')

  return `${year}-${month}-${day}`
}

export function matrixCompanySearchNeedsLoadedHistory(
  parsed: ParsedMatrixCompanySearchQuery,
  _tab: MatrixCompanySearchTab
): boolean {
  // Matrix /search supplies full-history candidates for messages and files.
  // Client-side phrase/date/file-type checks refine those candidates. Only an
  // operator-only query has no search term for the native API.
  return parsed.serverTerm.length === 0
}

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/gu, 'd').toLocaleLowerCase().replace(/\s+/gu, ' ').trim()
}

function contains(foldedBody: string, term: MatrixCompanySearchTerm): boolean {
  const needle = fold(term.value)

  if (!term.prefix) {return foldedBody.includes(needle)}

  // A wildcard term matches the start of a word.
  return foldedBody.split(/[^\p{L}\p{N}_]+/u).some(word => word.startsWith(needle))
}

/** Every term is in the text, and no excluded term or phrase is (Mattermost's `-`). */
export function matrixCompanySearchTermMatches(body: string, parsed: ParsedMatrixCompanySearchQuery): boolean {
  const foldedBody = fold(body)

  return parsed.terms.every(term => contains(foldedBody, term)) &&
    !(parsed.excluded ?? []).some(term => contains(foldedBody, term))
}

/**
 * Calendar days in the Mac's own timezone, as Mattermost reads them: `before:` and `after:` leave out
 * the day they name (`after:` starts the next day, search_params.go GetAfterDateMillis), `on:` is that
 * day alone.
 */
export function matrixCompanySearchDateMatches(at: number, parsed: ParsedMatrixCompanySearchQuery): boolean {
  const date = matrixCompanySearchDate(at)

  return (!parsed.before || date < parsed.before) && (!parsed.after || date > parsed.after) && (!parsed.on || date === parsed.on)
}
