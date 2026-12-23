import { describe, expect, it } from 'vitest'

import { CONNECTIONS_COPY } from '@/app/connections/copy'
import type { Locale } from '@/i18n'

import { MODEL_PICKER_COPY } from './model-picker-copy'

const LOCALES = ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const satisfies readonly Locale[]
const GROUPS = ['providerState', 'effortState', 'railStatus', 'freeAuth'] as const

/** Every string of the picker's state copy as a person reads it, for one plan name. */
function said(locale: Locale): Array<[string, string]> {
  const words = MODEL_PICKER_COPY[locale]

  return [
    ...GROUPS.flatMap(group =>
      Object.entries(words[group]).map(([key, value]): [string, string] => [
        `${group}.${key}`,
        typeof value === 'function' ? (value as (p: string) => string)('Claude') : (value as string)
      ])
    ),
    ['reconnectTitle', CONNECTIONS_COPY[locale].sheet.reconnectTitle('claude')]
  ]
}

describe('the picker’s provider states in five languages', () => {
  it('says every key in every language, naming the provider wherever English does', () => {
    const english = said('en')

    for (const locale of LOCALES) {
      const words = said(locale)
      expect(words.map(([key]) => key)).toEqual(english.map(([key]) => key))
      expect(words.filter(([, text]) => !text.trim())).toEqual([])
      expect(words.filter(([, text]) => text.includes('Claude')).map(([key]) => key)).toEqual(
        english.filter(([, text]) => text.includes('Claude')).map(([key]) => key)
      )
    }
  })

  it.each(LOCALES)('stays calm and plain, and is normalized (%s)', locale => {
    const jargon = /[!！]|please|vui lòng|\b(?:IPC|sidecar|OAuth|DPoP|Matrix|Hermes|relay|bootstrap|token|RPC|CLI)\b/iu

    expect(said(locale).filter(([, text]) => jargon.test(text) || text.normalize('NFC') !== text)).toEqual([])
  })
})
