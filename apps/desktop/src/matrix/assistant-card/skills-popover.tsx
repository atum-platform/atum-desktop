import { useStore } from '@nanostores/react'
import { type ReactNode, useMemo } from 'react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useI18n } from '@/i18n'
import { ArrowUpRight, ChevronRight } from '@/lib/icons'
import { $betaFeatures } from '@/store/beta-features'

import { useAssistantCardCopy } from './copy'

/** A skill's name as people read it: "google-calendar" → "Google calendar". */
export function skillLabel(name: string): string {
  const words = name.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()

  return words ? words[0]!.toLocaleUpperCase() + words.slice(1) : name
}

/**
 * The skills as the list shows them: one row per name, in reading order for the person's language.
 * The card can carry 100+ skills, so the order is what makes the list scannable.
 */
export function skillsInReadingOrder(skills: readonly string[], locale?: string): string[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })

  return [...new Set(skills)]
    .map(name => ({ name, label: skillLabel(name) }))
    .sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.name, b.name))
    .map(({ name }) => name)
}

/** Card 2's "Skills · N": a short read-only list, and the way to find more. */
export function SkillsRow({
  glyph,
  onFindMore,
  skills
}: {
  /** The card's leading glyph for the row. */
  glyph?: ReactNode
  onFindMore?(): void
  skills: readonly string[]
}) {
  const copy = useAssistantCardCopy()
  const { locale, t } = useI18n()
  // Finding skills waits for beta accounts (store/beta-features.ts); the skills it has stay listed.
  const soon = !useStore($betaFeatures).granted
  const listed = useMemo(() => skillsInReadingOrder(skills, locale), [locale, skills])

  if (!listed.length) {
    return null
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          aria-label={copy.skillsLabel(listed.length)}
          className="atum-settings-row atum-settings-link"
          data-assistant-card-skills
          type="button"
        >
          {glyph}
          <span className="atum-settings-row-title min-w-0 flex-1">{copy.skills}</span>
          <span className="atum-card-row-value">{listed.length}</span>
          <ChevronRight aria-hidden className="atum-settings-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        // A column whose list is the only part that gives: in a short window the list scrolls in
        // less room, and "Find more skills" stays pinned below the divider.
        className="atum-card-popover z-[140] flex max-h-(--radix-popover-content-available-height) w-[17.5rem] flex-col p-1.5"
        data-assistant-card-skills-list
      >
        {/* A block list, never a flex column: a flex column shrinks every truncated row to fit the
            max height, which squashed a 122-skill list into unreadable slivers. Rows keep their
            height and the list scrolls, without chaining the scroll to the page behind. */}
        <ul
          aria-label={copy.skillsLabel(listed.length)}
          className="dt-portal-scrollbar max-h-64 min-h-0 overflow-y-auto overscroll-contain"
          data-assistant-card-skills-items
          tabIndex={0}
        >
          {listed.map(skill => {
            const label = skillLabel(skill)

            return (
              <li className="h-7 truncate px-2.5 leading-7 text-(length:--atum-t-ui)" key={skill} title={label}>
                {label}
              </li>
            )
          })}
        </ul>
        {onFindMore && (
          <>
            <div aria-hidden className="mx-2 my-1 h-px shrink-0 bg-(--atum-line)" />
            <button
              aria-label={soon ? `${copy.findSkills}: ${t.surfaces.comingSoon}` : undefined}
              className="atum-row flex h-8 w-full shrink-0 items-center gap-2 px-2.5 text-left text-(length:--atum-t-ui) disabled:pointer-events-none disabled:opacity-50"
              data-assistant-card-skills-coming-soon={soon ? true : undefined}
              disabled={soon}
              onClick={onFindMore}
              type="button"
            >
              <span className="min-w-0 flex-1 truncate">{copy.findSkills}</span>
              {soon ? (
                <span className="shrink-0">{t.surfaces.comingSoon}</span>
              ) : (
                <ArrowUpRight aria-hidden className="size-3.5 text-(--atum-ink-faint)" />
              )}
            </button>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
