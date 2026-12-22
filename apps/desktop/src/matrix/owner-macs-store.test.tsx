import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixUiBridge } from '../../shared/matrix'

import { loadOwnerMacNames, OWNER_MACS_FRESH_MS, resetOwnerMacNamesForTests } from './owner-macs-store'
import { ServedOnMacLine } from './subscription-fallback-line'

const mac = '69000000-0000-4000-8000-00000000000a'
const list = (name: string) => ({ ok: true as const, macs: [{ id: mac, name, thisMac: true }] })
let readOwnerMacs: ReturnType<typeof vi.fn>

const line = (account: string, locale: 'en' | 'vi' = 'en') => (
  <I18nProvider configClient={null} initialLocale={locale}>
    <ServedOnMacLine account={account} deviceServiceId={mac} />
  </I18nProvider>
)

beforeEach(() => {
  resetOwnerMacNamesForTests()
  readOwnerMacs = vi.fn(async () => list('MacBook Air'))
  window.atumMatrix = { work: { readOwnerMacs } } as unknown as MatrixUiBridge
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  Reflect.deleteProperty(window, 'atumMatrix')
})

it('names the Mac in the reader’s language', async () => {
  render(line('a', 'vi'))
  await screen.findByText('Trả lời trên MacBook Air')
  expect(screen.getByText('Câu trả lời này được xử lý trên MacBook Air')).toBeTruthy()
})

it('never shows one account the list read for another, however late it answers', async () => {
  let answer!: (value: ReturnType<typeof list>) => void
  readOwnerMacs.mockReturnValueOnce(new Promise(resolve => {answer = resolve})).mockResolvedValueOnce({ ok: false })
  const view = render(line('a'))
  view.rerender(line('b'))
  await waitFor(() => expect(readOwnerMacs).toHaveBeenCalledTimes(2))
  answer(list('MacBook Air'))
  await Promise.resolve()
  expect(view.container.textContent).toBe('')
})

it('asks once for many answers, keeps the names through an outage and drops a removed Mac', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  await Promise.all([loadOwnerMacNames('a'), loadOwnerMacNames('a')])
  await loadOwnerMacNames('a')
  expect(readOwnerMacs).toHaveBeenCalledTimes(1)
  const view = render(line('a'))
  expect(view.container.textContent).toContain('MacBook Air')

  vi.setSystemTime(Date.now() + OWNER_MACS_FRESH_MS)
  readOwnerMacs.mockRejectedValueOnce(new Error('offline'))
  await loadOwnerMacNames('a')
  expect(view.container.textContent).toContain('MacBook Air')
  readOwnerMacs.mockResolvedValueOnce({ ok: true, macs: [] })
  window.dispatchEvent(new Event('focus'))
  await waitFor(() => expect(view.container.textContent).toBe(''))
})
