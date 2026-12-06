import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetWorkAccountConsent, syncWorkAccountConsentRecord } from '@/app/connections/store'
import { TooltipProvider } from '@/components/ui/tooltip'
import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixUiBridge } from '../../shared/matrix'
import type { MatrixSubscriptionFallback } from '../../shared/matrix-subscription-fallback'

import { GoogleSwitchLine, SubscriptionFallbackLine } from './subscription-fallback-line'

afterEach(cleanup)

function draw(fallback: MatrixSubscriptionFallback, locale: Locale) {
  const { container } = render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <TooltipProvider>
        <SubscriptionFallbackLine fallback={fallback} />
      </TooltipProvider>
    </I18nProvider>
  )

  return container.querySelector<HTMLElement>('[data-matrix-subscription-fallback]')!
}

const offline: MatrixSubscriptionFallback = { plan: 'chatgpt', reason: 'offline', servedBy: 'gpt-6-luna' }

describe('the line under an answer a fallback gave', () => {
  it.each([
    ['en', 'Answered with a fallback', 'ChatGPT was offline'],
    ['vi', 'Đã trả lời bằng mô hình dự phòng', 'Lúc đó ChatGPT không kết nối được'],
    ['ja', '代替モデルで回答しました', 'ChatGPT がオフラインでした'],
    ['zh', '由备用模型回答', 'ChatGPT 当时离线'],
    ['zh-hant', '由備用模型回答', 'ChatGPT 當時離線']
  ] as const)('says only that, in %s, and names the plan in its tip', async (locale, line, why) => {
    const shown = draw(offline, locale)

    expect(shown.textContent).toBe(line)
    fireEvent.pointerMove(shown, { pointerType: 'mouse' })
    expect((await screen.findByRole('tooltip')).textContent).toContain(why)
  })

  it.each([
    [{ plan: 'opencode_go', reason: 'rate_limited', servedBy: 'gpt-6-luna' }, 'OpenCode Go reached its limit'],
    [{ plan: 'chatgpt', reason: 'timeout', servedBy: 'gpt-6-luna' }, 'ChatGPT didn’t answer in time'],
    [{ plan: 'chatgpt', reason: 'grant_invalid', servedBy: 'gpt-6-luna' }, 'ChatGPT was unavailable']
  ] as const)('gives one short reason, never a cost (%o)', async (fallback, why) => {
    const shown = draw(fallback, 'en')

    fireEvent.pointerMove(shown, { pointerType: 'mouse' })
    const tip = (await screen.findByRole('tooltip')).textContent ?? ''

    expect(tip).toContain(why)
    expect(`${shown.textContent} ${tip}`).not.toMatch(/Proton|cost|price|\d/iu)
  })
})

describe('the Google switch line (S2)', () => {
  function line(servedBy: string, locale: Locale) {
    const { container } = render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <GoogleSwitchLine switched={{ servedBy }} timestamp={0} />
      </I18nProvider>
    )

    return container.querySelector<HTMLElement>('[data-matrix-google-switch]')!
  }

  it.each([
    ['en', 'Switched to GPT-6 Luna for this conversation because it now includes Google data'],
    ['vi', 'Đã chuyển sang GPT-6 Luna cho cuộc trò chuyện này vì giờ có dữ liệu Google'],
    ['ja', 'Google のデータが含まれるようになったため、この会話は GPT-6 Luna に切り替えました'],
    ['zh', '此对话现已包含 Google 数据，已切换为 GPT-6 Luna'],
    ['zh-hant', '此對話現已包含 Google 資料，已切換為 GPT-6 Luna']
  ] as const)('is one quiet centred line in %s, naming the Atum model', (locale, words) => {
    const shown = line('nguyet-thuc', locale)

    expect(shown.textContent).toBe(words)
    expect(shown.tagName).toBe('P')
    expect(shown.className).toContain('text-center')
    expect(shown.className).toContain('text-xs')
    expect(shown.className).toContain('--atum-ink-faint')
    expect(shown.querySelector('button, a')).toBeNull()
    // Never a cost: no Protons and no price (the model's own name may carry its version).
    expect(shown.textContent).not.toMatch(/Proton|[$₫]|\d+[.,]\d{2}\b/u)
  })

  it('names the protected Google route GPT-6 Luna', () => {
    const shown = line('google-protected', 'en')

    expect(shown.textContent).toBe('Switched to GPT-6 Luna for this conversation because it now includes Google data')
    expect(shown.dataset.matrixGoogleSwitch).toBe('nguyet-thuc')
  })
})

describe('Allow once beside a fallback the account’s consent caused (REQ-WORK-CONSENT-UX-01)', () => {
  const consentOff: MatrixSubscriptionFallback = { plan: 'claude', reason: 'consent_off', servedBy: 'gpt-6-luna' }
  const ON = { state: 'on' as const, alsoWhenScheduled: true, revision: 4, grantedAt: 9, pausedPlans: [] }

  beforeEach(() => resetWorkAccountConsent())

  afterEach(() => {
    resetWorkAccountConsent()
    Reflect.deleteProperty(window, 'atumMatrix')
  })

  function drawAllow(
    fallback: MatrixSubscriptionFallback,
    setAccountConsent: (...args: never[]) => Promise<unknown> = vi.fn(async () => ON),
    allowConsent = true,
    locale: Locale = 'en'
  ) {
    window.atumMatrix = { work: { setAccountConsent } } as unknown as MatrixUiBridge
    const view = render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <TooltipProvider>
          <SubscriptionFallbackLine allowConsent={allowConsent} fallback={fallback} />
        </TooltipProvider>
      </I18nProvider>
    )

    return { ...view, setAccountConsent }
  }

  it('keeps consent_off its own reason in the tip, never “unavailable”', async () => {
    const shown = draw(consentOff, 'en')

    fireEvent.pointerMove(shown, { pointerType: 'mouse' })
    const tip = (await screen.findByRole('tooltip')).textContent ?? ''
    expect(tip).toContain('Claude wasn’t allowed for your assistants yet')
    expect(tip).not.toContain('was unavailable')
  })

  it('offers Allow once in the owner’s own chat; one click allows the account’s AI plans (said in its tip)', async () => {
    const { setAccountConsent } = drawAllow(consentOff)

    expect(screen.getByText('Answered with a fallback')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Allow once' })
    expect(button.dataset.matrixFallbackAllowOnce).toBe('account')
    fireEvent.pointerMove(button, { pointerType: 'mouse' })
    expect((await screen.findByRole('tooltip')).textContent).toContain(
      'Lets your assistants use your AI plans on all your Macs, including scheduled routines.'
    )

    await act(async () => fireEvent.click(button))

    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })
    expect(screen.getByRole('status').textContent).toBe('Allowed')
    expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull()
  })

  it('reads Allowed from the live consent: a later revoke in Settings brings Allow once back', async () => {
    drawAllow(consentOff)

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow once' })))
    expect(screen.getByRole('status').textContent).toBe('Allowed')

    act(() => {
      syncWorkAccountConsentRecord({ state: 'off', alsoWhenScheduled: false, revision: 5, grantedAt: 9, revokedAt: 10, pausedPlans: [] })
    })
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('button', { name: 'Allow once' })).toBeTruthy()
  })

  it('a receipt that does not cover the plan is a failure, never “Allowed”', async () => {
    drawAllow(consentOff, vi.fn(async () => ({ ...ON, pausedPlans: ['claude'] })))

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow once' })))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t reach Atum — try again.')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says Allowing… while it saves', async () => {
    let resolve: (value: unknown) => void = () => {}
    drawAllow({ ...consentOff, plan: 'opencode_go' }, vi.fn(() => new Promise(done => { resolve = done })) as never)

    fireEvent.click(screen.getByRole('button', { name: 'Allow once' }))
    const saving = screen.getByRole('button', { name: 'Allowing…' }) as HTMLButtonElement
    expect(saving.disabled).toBe(true)
    await act(async () => resolve(ON))
    expect(screen.getByRole('status').textContent).toBe('Allowed')
  })

  it('a failure says so in place and the button stays to try again', async () => {
    const setAccountConsent = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(ON)
    drawAllow(consentOff, setAccountConsent)

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow once' })))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t reach Atum — try again.')

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow once' })))
    expect(setAccountConsent).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('is said in Vietnamese', () => {
    drawAllow(consentOff, undefined, true, 'vi')

    expect(screen.getByRole('button', { name: 'Cho phép một lần' })).toBeTruthy()
  })

  it.each([
    ['another reason', { ...consentOff, reason: 'offline' as const }, true],
    ['outside the owner’s own chat', consentOff, false]
  ])('offers nothing for %s', (_name, fallback, allowConsent) => {
    drawAllow(fallback, undefined, allowConsent)

    expect(screen.queryByRole('button')).toBeNull()
  })

  it('offers nothing on an old line once the plan is allowed (a confirmed read)', () => {
    syncWorkAccountConsentRecord(ON)
    drawAllow(consentOff)

    expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull()
  })

  it('turns just that plan back on when it alone is paused, keeping a chats-only account chats-only', async () => {
    syncWorkAccountConsentRecord({ ...ON, alsoWhenScheduled: false, pausedPlans: ['claude'] })
    const { setAccountConsent } = drawAllow(
      consentOff,
      vi.fn(async () => ({ ...ON, revision: 5, alsoWhenScheduled: false, pausedPlans: [] }))
    )

    const button = screen.getByRole('button', { name: 'Turn Claude back on' })
    expect(button.dataset.matrixFallbackAllowOnce).toBe('resume')
    await act(async () => fireEvent.click(button))

    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: false, resumePlan: 'claude' })
    expect(screen.getByRole('status').textContent).toBe('Allowed')
  })
})
