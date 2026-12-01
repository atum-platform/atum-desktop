import { useEffect, useMemo, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

import {
  type EmojiEntry,
  type EmojiGroup,
  type EmojiSkinTone,
  loadEmoji,
  readRecentEmoji,
  readSkinTone,
  rememberEmoji,
  saveSkinTone,
  searchEmoji,
  withSkinTone
} from './emoji'
import { useEmojiPickerCopy } from './emoji-picker-copy'

const GROUPS: EmojiGroup[] = ['smileys', 'people', 'nature', 'food', 'travel', 'activities', 'objects', 'symbols', 'flags']
const GROUP_ICON: Record<EmojiGroup | 'recent', string> = {
  recent: '🕘', smileys: '😀', people: '👋', nature: '🐻', food: '🍔', travel: '🚗', activities: '⚽', objects: '💡', symbols: '❤️', flags: '🏁'
}
const TONE_SWATCH = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'] as const

/**
 * Mattermost's and Slack's full emoji picker: search by name or shortcode, recently used first, the
 * standard groups with a jump bar, a skin tone that applies everywhere, and the name of what the
 * pointer is on. Arrow keys move through search results and Enter picks.
 */
export function MatrixEmojiPicker({ chosen, onPick }: {
  /** Keys this person already reacted with: shown pressed (picking one again takes it back). */
  chosen?: ReadonlySet<string>
  onPick(emoji: string): void
}) {
  const copy = useEmojiPickerCopy()
  const [entries, setEntries] = useState<EmojiEntry[]>()
  const [query, setQuery] = useState('')
  const [tone, setTone] = useState<EmojiSkinTone>(readSkinTone)
  const [toneOpen, setToneOpen] = useState(false)
  const [recent, setRecent] = useState(readRecentEmoji)
  const [active, setActive] = useState(0)
  const [hovered, setHovered] = useState<EmojiEntry>()
  const body = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true

    void loadEmoji().then(value => live && setEntries(value))

    return () => {live = false}
  }, [])

  const byEmoji = useMemo(() => new Map((entries ?? []).map(entry => [entry.emoji, entry])), [entries])
  const results = useMemo(() => entries && query.trim() ? searchEmoji(entries, query) : undefined, [entries, query])
  const recentEntries = recent.map(emoji => byEmoji.get(emoji)).filter((entry): entry is EmojiEntry => Boolean(entry))

  const pick = (entry: EmojiEntry) => {
    setRecent(rememberEmoji(entry.emoji))
    onPick(withSkinTone(entry, tone))
  }

  const cell = (entry: EmojiEntry, index?: number) => {
    const shown = withSkinTone(entry, tone)

    return (
      <button aria-label={entry.name} aria-pressed={chosen?.has(shown) || undefined}
        className={cn('grid size-8 place-items-center rounded-(--atum-r-control) text-xl leading-none hover:bg-(--atum-hover) aria-pressed:bg-(--atum-pressed)',
          index !== undefined && index === active && 'bg-(--atum-hover) outline-2 outline-(--ak-focus)')}
        data-emoji={entry.emoji} key={entry.emoji} onClick={() => pick(entry)} onFocus={() => setHovered(entry)}
        onPointerEnter={() => setHovered(entry)} title={`:${entry.name.replace(/\s+/gu, '_')}:`} type="button">
        <span aria-hidden>{shown}</span>
      </button>
    )
  }

  const section = (key: EmojiGroup | 'recent', label: string, list: EmojiEntry[]) => list.length > 0 && (
    <section aria-label={label} data-emoji-group={key} key={key}>
      <h3 className="sticky top-0 z-10 bg-(--ak-surface) px-1 py-1 [font:var(--ak-t-caption)] text-(--ak-ink-3)">{label}</h3>
      <div className="grid grid-cols-9 gap-0.5">{list.map(entry => cell(entry))}</div>
    </section>
  )

  return (
    <div className="flex h-[22rem] w-[19.5rem] flex-col gap-(--ak-s2)" data-matrix-emoji-picker>
      <div className="flex items-center gap-(--ak-s1)">
        <label className="ak-field ak-field--search min-w-0 flex-1">
          <input aria-label={copy.search} autoFocus className="min-w-0" onChange={event => {
            setQuery(event.target.value)
            setActive(0)
          }} onKeyDown={event => {
            if (!results?.length) {return}

            const columns = 9
            const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key]

            if (step !== undefined) {
              event.preventDefault()
              setActive(current => Math.min(results.length - 1, Math.max(0, current + step)))
            } else if (event.key === 'Enter') {
              event.preventDefault()
              pick(results[active] ?? results[0]!)
            }
          }} placeholder={copy.search} value={query} />
        </label>
        <div className="relative">
          <button aria-expanded={toneOpen} aria-label={`${copy.skinTone}: ${copy.tones[tone]}`} className="ak-iconbtn ak-iconbtn--sm text-base"
            onClick={() => setToneOpen(open => !open)} type="button">
            <span aria-hidden>{TONE_SWATCH[tone]}</span>
          </button>
          {toneOpen && (
            <div aria-label={copy.skinTone} className="ak-menu absolute end-0 top-full z-20 mt-1 flex gap-0.5 p-1" role="radiogroup">
              {TONE_SWATCH.map((swatch, index) => (
                <button aria-checked={tone === index} aria-label={copy.tones[index]} className="grid size-7 place-items-center rounded-(--atum-r-control) aria-checked:bg-(--atum-pressed)"
                  key={swatch} onClick={() => {
                    setTone(index as EmojiSkinTone)
                    saveSkinTone(index as EmojiSkinTone)
                    setToneOpen(false)
                  }} role="radio" type="button"><span aria-hidden>{swatch}</span></button>
              ))}
            </div>
          )}
        </div>
      </div>
      {!results && (
        <nav aria-label={copy.search} className="flex justify-between">
          {(['recent', ...GROUPS] as const).filter(key => key !== 'recent' || recentEntries.length > 0).map(key => (
            <button aria-label={key === 'recent' ? copy.recent : copy.groups[key]} className="grid size-7 place-items-center rounded-(--atum-r-control) text-base hover:bg-(--atum-hover)"
              key={key} onClick={() => body.current?.querySelector(`[data-emoji-group="${key}"]`)?.scrollIntoView?.({ block: 'start' })}
              type="button"><span aria-hidden>{GROUP_ICON[key]}</span></button>
          ))}
        </nav>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto" ref={body}>
        {!entries && <p className="p-2 text-sm text-(--atum-ink-muted)" role="status">{copy.loading}</p>}
        {results && (results.length === 0
          ? <p className="p-2 text-sm text-(--atum-ink-muted)" role="status">{copy.none}</p>
          : <div aria-label={copy.search} className="grid grid-cols-9 gap-0.5" role="group">{results.map((entry, index) => cell(entry, index))}</div>)}
        {entries && !results && (
          <>
            {section('recent', copy.recent, recentEntries)}
            {GROUPS.map(group => section(group, copy.groups[group], entries.filter(entry => entry.group === group)))}
          </>
        )}
      </div>
      <p aria-live="polite" className="flex h-7 items-center gap-(--ak-s2) border-t border-(--ak-line) pt-1 [font:var(--ak-t-caption)] text-(--ak-ink-3)">
        {(results?.[active] ?? hovered) && (
          <>
            <span aria-hidden className="text-lg">{withSkinTone((results?.[active] ?? hovered)!, tone)}</span>
            <span>:{(results?.[active] ?? hovered)!.name.replace(/\s+/gu, '_')}:</span>
          </>
        )}
      </p>
    </div>
  )
}
