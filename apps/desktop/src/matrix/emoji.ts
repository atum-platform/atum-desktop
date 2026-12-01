/**
 * The emoji behind the full reaction picker (Mattermost's and Slack's): every standard emoji by
 * group, searchable by its CLDR name or a familiar shortcode, with skin tones and recently used.
 * The data loads on first open, so the transcript never pays for it.
 */

export type EmojiGroup = 'smileys' | 'people' | 'nature' | 'food' | 'travel' | 'activities' | 'objects' | 'symbols' | 'flags'
export type EmojiSkinTone = 0 | 1 | 2 | 3 | 4 | 5

export interface EmojiEntry {
  emoji: string
  name: string
  group: EmojiGroup
  /** Takes a skin tone (one base character). */
  toned: boolean
}

export const EMOJI_RECENT_MAX = 27
const TONE_MODIFIERS = ['', '\u{1F3FB}', '\u{1F3FC}', '\u{1F3FD}', '\u{1F3FE}', '\u{1F3FF}'] as const

/** The shortcodes people type from Slack and Mattermost, for the emoji they reach for most. */
const SHORTCODES: Record<string, string> = {
  '+1': 'thumbs up', thumbsup: 'thumbs up', '-1': 'thumbs down', thumbsdown: 'thumbs down', smile: 'grinning face with smiling eyes',
  joy: 'face with tears of joy', heart: 'red heart', tada: 'party popper', pray: 'folded hands', fire: 'fire', eyes: 'eyes',
  rocket: 'rocket', white_check_mark: 'check mark button', heavy_check_mark: 'check mark', x: 'cross mark', ok_hand: 'OK hand',
  clap: 'clapping hands', wave: 'waving hand', raised_hands: 'raising hands', muscle: 'flexed biceps', thinking: 'thinking face',
  sob: 'loudly crying face', cry: 'crying face', laughing: 'grinning squinting face', sweat_smile: 'grinning face with sweat',
  slightly_smiling_face: 'slightly smiling face', wink: 'winking face', star: 'star', '100': 'hundred points', warning: 'warning',
  eyes_rolling: 'face with rolling eyes', sunglasses: 'smiling face with sunglasses', bulb: 'light bulb', memo: 'memo', coffee: 'hot beverage'
}

let loaded: Promise<EmojiEntry[]> | undefined

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
}

/** Every emoji, in Unicode's keyboard order, loaded once. */
export function loadEmoji(): Promise<EmojiEntry[]> {
  loaded ??= import('./emoji-data').then(({ EMOJI_GROUPS }) => EMOJI_GROUPS.flatMap(([group, entries]) =>
    entries.split(';').map(entry => {
      const [emoji = '', name = '', flag] = entry.split('|')

      return { emoji, name, group: group as EmojiGroup, toned: flag === 't' }
    })))

  return loaded
}

/** The emoji with this person's skin tone, when it takes one (the base character keeps its place). */
export function withSkinTone(entry: Pick<EmojiEntry, 'emoji' | 'toned'>, tone: EmojiSkinTone): string {
  if (!entry.toned || tone === 0) {return entry.emoji}

  return [...entry.emoji.replace(/️/gu, '')][0]! + TONE_MODIFIERS[tone]
}

/**
 * Mattermost's emoji search: a name that starts with the words typed comes first, then one that
 * contains them; `thumbsup` finds "thumbs up" as `:+1:` does, and spaces, colons and underscores
 * are read alike.
 */
export function searchEmoji(entries: readonly EmojiEntry[], query: string, limit = 120): EmojiEntry[] {
  const typed = fold(query.trim().replace(/^:|:$/gu, ''))

  if (!typed) {return []}

  const compact = typed.replace(/[\s_:-]+/gu, '')
  const alias = SHORTCODES[typed]
  const scored: { entry: EmojiEntry; score: number }[] = []

  for (const entry of entries) {
    const name = fold(entry.name)
    const tight = name.replace(/[\s_:-]+/gu, '')
    const score = alias && name === fold(alias) ? 0
      : name.startsWith(typed) || tight.startsWith(compact) ? 1
        : name.split(/\s+/u).some(word => word.startsWith(typed)) ? 2
          : name.includes(typed) || tight.includes(compact) ? 3
            : -1

    if (score >= 0) {scored.push({ entry, score })}
  }

  return scored.sort((left, right) => left.score - right.score).slice(0, limit).map(item => item.entry)
}

// The person's recent emoji and skin tone are conveniences kept on this device.
const RECENT_KEY = 'atum.emoji.recent'
const TONE_KEY = 'atum.emoji.skin-tone'

export function readRecentEmoji(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]')

    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.length <= 32).slice(0, EMOJI_RECENT_MAX) : []
  } catch {
    return []
  }
}

/** The emoji just used goes first; recent emoji are the base form, so a tone change applies to them too. */
export function rememberEmoji(base: string): string[] {
  const next = [base, ...readRecentEmoji().filter(item => item !== base)].slice(0, EMOJI_RECENT_MAX)

  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // The picker still works without its memory.
  }

  return next
}

export function readSkinTone(): EmojiSkinTone {
  try {
    const value = Number(window.localStorage.getItem(TONE_KEY))

    return Number.isInteger(value) && value >= 0 && value <= 5 ? value as EmojiSkinTone : 0
  } catch {
    return 0
  }
}

export function saveSkinTone(tone: EmojiSkinTone): void {
  try {
    window.localStorage.setItem(TONE_KEY, String(tone))
  } catch {
    // As above.
  }
}
