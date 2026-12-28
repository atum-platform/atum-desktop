import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useLayoutEffect, useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { HermesConfigRecord } from '@/types/hermes'

import { TRANSLATIONS } from './catalog'
import { type I18nConfigClient, I18nProvider, useI18n } from './context'
import * as loader from './loader'
import type { Locale, Translations } from './types'

function LanguageProbe({ target = 'zh' }: { target?: Locale }) {
  const { isLoadingConfig, isSavingLocale, locale, saveError, setLocale, t } = useI18n()

  return (
    <div>
      <p data-testid="locale">{locale}</p>
      <p data-testid="label">{t.language.label}</p>
      <p data-testid="save">{t.common.save}</p>
      <p data-testid="loading">{String(isLoadingConfig)}</p>
      <p data-testid="saving">{String(isSavingLocale)}</p>
      <p data-testid="save-error">{saveError?.message ?? ''}</p>
      <button onClick={() => void setLocale(target).catch(() => undefined)} type="button">
        switch
      </button>
    </div>
  )
}

function SwitchImmediatelyAfterConfigLoads() {
  const { isLoadingConfig, locale, setLocale } = useI18n()
  const requested = useRef(false)

  useLayoutEffect(() => {
    if (!isLoadingConfig && locale === 'en' && !requested.current) {
      requested.current = true
      void setLocale('zh').catch(() => undefined)
    }
  }, [isLoadingConfig, locale, setLocale])

  return <LanguageProbe />
}

describe('I18nProvider', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    loader.registerTranslationsForTest(TRANSLATIONS)
  })

  it('defaults a fresh profile to Vietnamese without a config client', () => {
    render(
      <I18nProvider configClient={null}>
        <LanguageProbe />
      </I18nProvider>
    )

    expect(screen.getByTestId('locale').textContent).toBe('vi')
    expect(screen.getByTestId('label').textContent).toBe('Ngôn ngữ')
    expect(document.documentElement.lang).toBe('vi')
  })

  it('normalizes an initial locale alias and switches translations', async () => {
    render(
      <I18nProvider configClient={null} initialLocale="zh-CN">
        <LanguageProbe target="en" />
      </I18nProvider>
    )

    expect(screen.getByTestId('locale').textContent).toBe('zh')
    expect(screen.getByTestId('label').textContent).toBe('语言')

    fireEvent.click(screen.getByRole('button', { name: 'switch' }))

    await waitFor(() => expect(screen.getByTestId('locale').textContent).toBe('en'))
    expect(screen.getByTestId('label').textContent).toBe('Language')
    expect(document.documentElement.lang).toBe('en')
  })

  it('loads the initial locale from display.language config', async () => {
    const configClient: I18nConfigClient = {
      getConfig: vi.fn().mockResolvedValue({ display: { language: 'zh-Hans' } }),
      saveConfig: vi.fn()
    }

    render(
      <I18nProvider configClient={configClient}>
        <LanguageProbe />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))

    expect(screen.getByTestId('locale').textContent).toBe('zh')
    expect(screen.getByTestId('label').textContent).toBe('语言')
    expect(configClient.saveConfig).not.toHaveBeenCalled()
  })

  it('keeps the Vietnamese fresh-profile default usable when config loading fails', async () => {
    const configClient: I18nConfigClient = {
      getConfig: vi.fn().mockRejectedValue(new Error('config unavailable')),
      saveConfig: vi.fn()
    }

    render(
      <I18nProvider configClient={configClient} initialLocale="zh">
        <LanguageProbe />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))

    expect(screen.getByTestId('locale').textContent).toBe('vi')
    expect(screen.getByTestId('label').textContent).toBe('Ngôn ngữ')
    expect(configClient.saveConfig).not.toHaveBeenCalled()
  })

  it('loads zh-hant from display.language config', async () => {
    const configClient: I18nConfigClient = {
      getConfig: vi.fn().mockResolvedValue({ display: { language: 'zh-TW' } }),
      saveConfig: vi.fn()
    }

    render(
      <I18nProvider configClient={configClient} initialLocale="zh">
        <LanguageProbe />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))

    expect(screen.getByTestId('locale').textContent).toBe('zh-hant')
    expect(screen.getByTestId('save').textContent).toBe('儲存')
    expect(configClient.saveConfig).not.toHaveBeenCalled()
  })

  it('loads ja from display.language config', async () => {
    const configClient: I18nConfigClient = {
      getConfig: vi.fn().mockResolvedValue({ display: { language: 'ja-JP' } }),
      saveConfig: vi.fn()
    }

    render(
      <I18nProvider configClient={configClient}>
        <LanguageProbe />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))

    expect(screen.getByTestId('locale').textContent).toBe('ja')
    expect(screen.getByTestId('save').textContent).toBe('保存')
    expect(configClient.saveConfig).not.toHaveBeenCalled()
  })

  it('does not overwrite unsupported configured languages', async () => {
    const configClient: I18nConfigClient = {
      getConfig: vi.fn().mockResolvedValue({ display: { language: 'de' } }),
      saveConfig: vi.fn()
    }

    render(
      <I18nProvider configClient={configClient} initialLocale="zh">
        <LanguageProbe />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))

    expect(screen.getByTestId('locale').textContent).toBe('vi')
    expect(screen.getByTestId('label').textContent).toBe('Ngôn ngữ')
    expect(configClient.saveConfig).not.toHaveBeenCalled()
  })

  it('reads latest config before saving language and preserves unrelated values', async () => {
    const saveConfig = vi.fn().mockResolvedValue({ ok: true })

    const latestConfig: HermesConfigRecord = {
      display: { language: 'en', skin: 'slate' },
      terminal: { cwd: '/new' }
    }

    const configClient: I18nConfigClient = {
      getConfig: vi
        .fn()
        .mockResolvedValueOnce({ display: { language: 'en', skin: 'mono' }, terminal: { cwd: '/old' } })
        .mockResolvedValueOnce(latestConfig),
      saveConfig
    }

    render(
      <I18nProvider configClient={configClient}>
        <LanguageProbe />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))
    fireEvent.click(screen.getByRole('button', { name: 'switch' }))

    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(1))
    expect(saveConfig).toHaveBeenCalledWith({
      display: { language: 'zh', skin: 'slate' },
      terminal: { cwd: '/new' }
    })
  })

  it('saves newly supported locales to display.language', async () => {
    const saveConfig = vi.fn().mockResolvedValue({ ok: true })

    const configClient: I18nConfigClient = {
      getConfig: vi
        .fn()
        .mockResolvedValueOnce({ display: { language: 'en' } })
        .mockResolvedValueOnce({ display: { language: 'en', skin: 'mono' } }),
      saveConfig
    }

    render(
      <I18nProvider configClient={configClient}>
        <LanguageProbe target="ja" />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))
    fireEvent.click(screen.getByRole('button', { name: 'switch' }))

    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(1))
    expect(saveConfig).toHaveBeenCalledWith({ display: { language: 'ja', skin: 'mono' } })
    expect(screen.getByTestId('locale').textContent).toBe('ja')
  })

  it('rolls back the visible locale when saving fails', async () => {
    const configClient: I18nConfigClient = {
      getConfig: vi.fn().mockResolvedValue({ display: { language: 'en' } }),
      saveConfig: vi.fn().mockRejectedValue(new Error('save failed'))
    }

    render(
      <I18nProvider configClient={configClient}>
        <LanguageProbe />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))
    fireEvent.click(screen.getByRole('button', { name: 'switch' }))

    await waitFor(() => expect(screen.getByTestId('save-error').textContent).toBe('save failed'))

    expect(screen.getByTestId('locale').textContent).toBe('en')
    expect(screen.getByTestId('label').textContent).toBe('Language')
  })

  it('rolls back to the rendered locale even before passive effects mirror it', async () => {
    const configClient: I18nConfigClient = {
      getConfig: vi.fn().mockResolvedValue({ display: { language: 'en' } }),
      saveConfig: vi.fn().mockRejectedValue(new Error('save failed'))
    }

    render(<I18nProvider configClient={configClient}><SwitchImmediatelyAfterConfigLoads /></I18nProvider>)

    await waitFor(() => expect(screen.getByTestId('save-error').textContent).toBe('save failed'))
    expect(screen.getByTestId('locale').textContent).toBe('en')
    expect(screen.getByTestId('label').textContent).toBe('Language')
  })

  it('ignores a slow lazy locale load when a newer setLocale finishes first', async () => {
    loader.resetLoadedTranslationsForTest(['ja', 'zh'])
    let resolveJa!: (catalog: Translations) => void
    const jaDeferred = new Promise<Translations>(resolve => {
      resolveJa = resolve
    })
    const realLoad = loader.loadLocaleTranslations
    vi.spyOn(loader, 'loadLocaleTranslations').mockImplementation(next =>
      next === 'ja' ? jaDeferred : realLoad(next)
    )

    let controls!: { setLocale: (next: Locale) => Promise<void>; applyLocale: (next: Locale) => void }
    function Controls() {
      const i18n = useI18n()
      controls = { setLocale: i18n.setLocale, applyLocale: i18n.applyLocale }

      return <LanguageProbe />
    }

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <Controls />
      </I18nProvider>
    )

    let slowJa!: Promise<void>
    act(() => {
      slowJa = controls.setLocale('ja')
    })

    await act(async () => {
      await controls.setLocale('zh')
    })
    expect(screen.getByTestId('locale').textContent).toBe('zh')
    expect(screen.getByTestId('label').textContent).toBe('语言')

    await act(async () => {
      loader.registerTranslationsForTest({ ja: TRANSLATIONS.ja })
      resolveJa(TRANSLATIONS.ja)
      await slowJa
    })

    expect(screen.getByTestId('locale').textContent).toBe('zh')
    expect(screen.getByTestId('label').textContent).toBe('语言')
  })

  it('invalidates an in-flight setLocale when applyLocale commits a newer authoritative locale', async () => {
    loader.resetLoadedTranslationsForTest(['ja'])
    let resolveJa!: (catalog: Translations) => void
    const jaDeferred = new Promise<Translations>(resolve => {
      resolveJa = resolve
    })
    vi.spyOn(loader, 'loadLocaleTranslations').mockImplementation(() => jaDeferred)

    let controls!: { setLocale: (next: Locale) => Promise<void>; applyLocale: (next: Locale) => void }
    function Controls() {
      const i18n = useI18n()
      controls = { setLocale: i18n.setLocale, applyLocale: i18n.applyLocale }

      return <LanguageProbe />
    }

    render(
      <I18nProvider configClient={null} initialLocale="vi">
        <Controls />
      </I18nProvider>
    )

    let slowJa!: Promise<void>
    act(() => {
      slowJa = controls.setLocale('ja')
    })

    act(() => {
      controls.applyLocale('en')
    })
    expect(screen.getByTestId('locale').textContent).toBe('en')

    await act(async () => {
      loader.registerTranslationsForTest({ ja: TRANSLATIONS.ja })
      resolveJa(TRANSLATIONS.ja)
      await slowJa
    })

    expect(screen.getByTestId('locale').textContent).toBe('en')
    expect(screen.getByTestId('label').textContent).toBe('Language')
  })

  it('retains fallback catalog during a cold lazy load of ja and vi, then applies the loaded catalog', async () => {
    loader.resetLoadedTranslationsForTest(['ja', 'vi'])
    expect(loader.getLoadedTranslations('vi')).toBeUndefined()
    expect(loader.getLoadedTranslations('ja')).toBeUndefined()

    render(
      <I18nProvider configClient={null} initialLocale="vi">
        <LanguageProbe target="ja" />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('label').textContent).toBe('Ngôn ngữ'))
    expect(loader.getLoadedTranslations('vi')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'switch' }))
    await waitFor(() => expect(screen.getByTestId('save').textContent).toBe('保存'))
    expect(loader.getLoadedTranslations('ja')).toBeDefined()
  })

  it('lazy-loads English on demand when en is not preloaded', async () => {
    loader.resetLoadedTranslationsForTest(['en', 'vi', 'ja', 'zh', 'zh-hant'])
    expect(loader.getLoadedTranslations('en')).toBeUndefined()

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <LanguageProbe target="vi" />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByTestId('label').textContent).toBe('Language'))
    expect(loader.getLoadedTranslations('en')).toBeDefined()
    expect(loader.getLoadedTranslations('vi')).toBeUndefined()
  })
})
