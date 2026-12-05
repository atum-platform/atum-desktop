import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixUiBridge } from '../../shared/matrix'

import { type RichContentCopy, richContentCopy } from './rich-content-copy'
import { MatrixRichContentDialog } from './rich-content-dialog'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'atumMatrix')
})

const LOCALES: readonly Locale[] = ['en', 'vi', 'ja', 'zh', 'zh-hant']

/** Every string a copy object can say: its values, and what its functions say for samples. */
function said(copy: RichContentCopy): Array<[string, string]> {
  return Object.entries(copy).flatMap(([key, value]): Array<[string, string]> =>
    typeof value === 'function'
      ? [1, 2, 7].map(sample => [`${key}(${sample})`, (value as (n: number) => string)(sample)])
      : [[key, value as string]]
  )
}

function installCommand(command: MatrixUiBridge['command']) {
  window.atumMatrix = { command } as unknown as MatrixUiBridge
}

function renderDialog(kind: 'poll' | 'location', locale: Locale = 'en') {
  const close = vi.fn()
  const sent = vi.fn()
  render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <MatrixRichContentDialog close={close} kind={kind} roomId="!room:test" sent={sent} />
    </I18nProvider>
  )

  return { close, sent, copy: richContentCopy(locale) }
}

describe('the rich content copy', () => {
  it('has every line in all five languages', () => {
    for (const locale of LOCALES) {
      for (const [key, text] of said(richContentCopy(locale))) {
        expect(text.trim(), `${locale}.${key}`).not.toBe('')
      }
    }
  })

  it('never falls back to English outside English', () => {
    const english = new Map(said(richContentCopy('en')))

    const leaks = LOCALES.filter(locale => locale !== 'en').flatMap(locale =>
      said(richContentCopy(locale))
        .filter(([key, text]) => text === english.get(key) || /\b(poll|vote|votes|option|place|location|map|send|try again)\b/i.test(text))
        .map(([key, text]) => `${locale}.${key}: ${text}`)
    )

    expect(leaks).toEqual([])
  })
})

describe('the poll dialog', () => {
  it.each(LOCALES)('speaks %s, with the question, two options and the hidden-results choice', locale => {
    installCommand(vi.fn())
    const { copy } = renderDialog('poll', locale)

    expect(screen.getByRole('dialog', { name: copy.createPoll })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: copy.question })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: copy.option(1) })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: copy.option(2) })).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.addOption })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: copy.hideResults })).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.send })).toBeTruthy()
  })

  it('sends only a question with two different, filled options', async () => {
    const command = vi.fn(async () => undefined)
    installCommand(command)
    const { close, copy, sent } = renderDialog('poll', 'vi')
    const send = screen.getByRole('button', { name: copy.send }) as HTMLButtonElement

    expect(send.disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: copy.question }), { target: { value: 'Ăn gì?' } })
    fireEvent.change(screen.getByRole('textbox', { name: copy.option(1) }), { target: { value: 'Phở' } })
    expect(send.disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: copy.option(2) }), { target: { value: 'Phở' } })
    expect(send.disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: copy.option(2) }), { target: { value: 'Bún' } })
    expect(send.disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: copy.addOption }))
    expect(screen.getByRole('textbox', { name: copy.option(3) })).toBeTruthy()

    await act(async () => { fireEvent.click(send) })

    expect(command).toHaveBeenCalledExactlyOnceWith({
      kind: 'pollCreate', roomId: '!room:test', question: 'Ăn gì?', options: ['Phở', 'Bún'], undisclosed: false
    })
    expect(close).toHaveBeenCalledOnce()
    expect(sent).toHaveBeenCalledOnce()
  })

  it('locks while sending, then keeps what was typed and says it failed, in Vietnamese', async () => {
    let fail!: (error: Error) => void
    installCommand(vi.fn(() => new Promise((_, reject) => { fail = reject })))
    const { close, copy } = renderDialog('poll', 'vi')

    fireEvent.change(screen.getByRole('textbox', { name: copy.question }), { target: { value: 'Ăn gì?' } })
    fireEvent.change(screen.getByRole('textbox', { name: copy.option(1) }), { target: { value: 'Phở' } })
    fireEvent.change(screen.getByRole('textbox', { name: copy.option(2) }), { target: { value: 'Bún' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: copy.send })) })

    expect((screen.getByRole('textbox', { name: copy.question }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: copy.send }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: copy.addOption }) as HTMLButtonElement).disabled).toBe(true)

    await act(async () => { fail(new Error('offline')) })

    expect(screen.getByRole('status').textContent).toBe(copy.sendFailed)
    expect(copy.sendFailed).toBe('Chưa gửi được. Hãy thử lại.')
    const question = screen.getByRole('textbox', { name: copy.question }) as HTMLInputElement
    expect(question.disabled).toBe(false)
    expect(question.value).toBe('Ăn gì?')
    expect((screen.getByRole('button', { name: copy.send }) as HTMLButtonElement).disabled).toBe(false)
    expect(close).not.toHaveBeenCalled()
  })
})

describe('the place dialog', () => {
  it.each(LOCALES)('speaks %s', locale => {
    installCommand(vi.fn())
    const { copy } = renderDialog('location', locale)

    expect(screen.getByRole('dialog', { name: copy.shareLocation })).toBeTruthy()
    expect(screen.getByText(copy.locationDescription)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: copy.coordinates })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: copy.question })).toBeNull()
  })

  it('sends only a real point, and says a failure in English', async () => {
    const command = vi.fn(async () => { throw new Error('offline') })
    installCommand(command)
    const { close, copy } = renderDialog('location', 'en')
    const field = screen.getByRole('textbox', { name: 'Latitude, longitude' })
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement

    fireEvent.change(field, { target: { value: '200, 10' } })
    expect(send.disabled).toBe(true)
    fireEvent.change(field, { target: { value: '10.5, 106.4' } })
    expect(send.disabled).toBe(false)

    await act(async () => { fireEvent.click(send) })

    expect(command).toHaveBeenCalledExactlyOnceWith({ kind: 'locationSend', roomId: '!room:test', geoUri: 'geo:10.5,106.4' })
    expect(screen.getByRole('status').textContent).toBe('Could not send. Try again.')
    expect(copy.sendFailed).toBe('Could not send. Try again.')
    expect((field as HTMLInputElement).value).toBe('10.5, 106.4')
    expect(close).not.toHaveBeenCalled()
  })
})
