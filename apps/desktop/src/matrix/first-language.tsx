import { useState } from 'react'

import { AuthFrame } from '@/app/atum/auth-frame'
import { BrandMark } from '@/components/brand-mark'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { Check } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { DEFAULT_DESKTOP_LOCALE, type DesktopLocale, desktopLocaleFor, isDesktopLocale } from '../../shared/desktop-locale'

/** The two languages the first screen offers, each in its own words (never translated). */
export const FIRST_LANGUAGES = [
  { id: 'en', name: 'English' },
  { id: 'vi', name: 'Tiếng Việt' }
] as const satisfies ReadonlyArray<{ id: DesktopLocale; name: string }>

export type FirstLanguage = (typeof FIRST_LANGUAGES)[number]['id']

/** The choice made on the first screen, until it is written to the account the person then
 * signs in to (language.tsx). Separate from the signed-out window language
 * (`io.atum.desktop.language`), which never seeds an account. */
const PENDING_KEY = 'io.atum.desktop.language.first'

/** Words for the screen itself, in whichever of the two is selected right now. */
const COPY: Record<FirstLanguage, { title: string; line: string; next: string }> = {
  en: { title: 'Choose your language', line: 'For Atum and your assistants.', next: 'Continue' },
  vi: { title: 'Chọn ngôn ngữ', line: 'Cho Atum và các trợ lý của bạn.', next: 'Tiếp tục' }
}

/** The Mac's language when it is one of the two; Atum's default otherwise (Vietnamese, or
 * English for a Mac in another language Atum speaks). */
export function firstLanguageFor(languages: readonly string[] | undefined): FirstLanguage {
  const system = desktopLocaleFor(languages)

  if (system === 'en' || system === 'vi') {
    return system
  }

  return system ? 'en' : DEFAULT_DESKTOP_LOCALE === 'en' ? 'en' : 'vi'
}

/** Whether this install still asks: nobody has chosen a window language here yet. Unreadable
 * storage counts as chosen, so the screen never blocks a window that can't remember it. */
export function firstLanguageNeeded(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage) {
  try {
    return storage?.getItem('io.atum.desktop.language') === null && storage.getItem(PENDING_KEY) === null
  } catch {
    return false
  }
}

export function pendingFirstLanguage(
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage
): DesktopLocale | undefined {
  try {
    const value = storage?.getItem(PENDING_KEY)

    return isDesktopLocale(value) ? value : undefined
  } catch {
    return undefined
  }
}

export function rememberFirstLanguage(
  language: DesktopLocale,
  storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage
) {
  try {
    storage?.setItem(PENDING_KEY, language)
  } catch {
    // The window still speaks it; only the account write after sign-in is lost.
  }
}

export function forgetFirstLanguage(storage: Pick<Storage, 'removeItem'> | undefined = globalThis.localStorage) {
  try {
    storage?.removeItem(PENDING_KEY)
  } catch {
    // Writing it once more is harmless.
  }
}

/**
 * The very first screen of a new install, before the story and sign-in: English or Tiếng
 * Việt, the Mac's language already selected, one Continue. Picking one switches the window at
 * once; Continue remembers it for the window, then for the account and its assistants once
 * the person signs in (the owner language at provisioning, and the account's language).
 */
export function MatrixFirstLanguage({
  languages = globalThis.navigator?.languages,
  onDone
}: {
  languages?: readonly string[]
  onDone(language: FirstLanguage): void
}) {
  const { applyLocale, setLocale } = useI18n()
  const [selected, setSelected] = useState<FirstLanguage>(() => firstLanguageFor(languages))
  const [saving, setSaving] = useState(false)
  const copy = COPY[selected]

  const pick = (language: FirstLanguage) => {
    setSelected(language)
    // Presentation only until Continue, which stores it: quitting here asks again next time.
    applyLocale(language)
  }

  const done = async () => {
    setSaving(true)
    rememberFirstLanguage(selected)
    await setLocale(selected).catch(() => {})
    onDone(selected)
  }

  return (
    <AuthFrame
      brand={
        <span className="atum-auth-mark-plate" data-matrix-auth-mark-plate>
          <BrandMark className="size-12 rounded-full" />
        </span>
      }
      centred
      description={copy.line}
      title={copy.title}
    >
      <div aria-label={copy.title} className="mt-8 flex w-full flex-col gap-2.5" data-matrix-first-language role="radiogroup">
        {FIRST_LANGUAGES.map(language => {
          const on = language.id === selected

          return (
            <Button
              aria-checked={on}
              className={cn(
                'h-14 w-full justify-between rounded-[var(--atum-r-card)] px-5 text-[0.9375rem] font-medium',
                on ? 'text-(--atum-ink)' : 'text-(--atum-ink-soft)'
              )}
              data-language={language.id}
              data-selected={on || undefined}
              key={language.id}
              lang={language.id}
              onClick={() => pick(language.id)}
              role="radio"
              type="button"
              variant={on ? 'secondary' : 'outline'}
            >
              {language.name}
              {on && <Check aria-hidden className="size-[18px] text-(--atum-accent)" />}
            </Button>
          )
        })}
      </div>
      <Button
        className="mt-7 h-10 w-full rounded-full text-[0.875rem]"
        data-matrix-first-language-continue
        disabled={saving}
        onClick={() => void done()}
        type="button"
      >
        {copy.next}
      </Button>
    </AuthFrame>
  )
}
