import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetWorkAccountConsent, syncWorkAccountConsentRecord } from '@/app/connections/store'
import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixUiBridge } from '../../shared/matrix'
import type { WorkAccountConsentRecord } from '../../shared/matrix-work'
import type { WorkRelayPlan } from '../../shared/matrix-work-relay'

import { type WorkConsentPickerProblem, WorkConsentPickerPrompt } from './work-consent-picker-prompt'

const ON: WorkAccountConsentRecord = { state: 'on', alsoWhenScheduled: true, revision: 2, grantedAt: 1, pausedPlans: [] }

beforeEach(() => resetWorkAccountConsent())

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  resetWorkAccountConsent()
  Reflect.deleteProperty(window, 'atumMatrix')
})

function draw(
  problem: WorkConsentPickerProblem,
  setAccountConsent: (input: unknown) => Promise<unknown> = vi.fn(async () => ON),
  plan: WorkRelayPlan = 'claude',
  locale: Locale = 'en'
) {
  window.atumMatrix = { work: { setAccountConsent } } as unknown as MatrixUiBridge
  const onDone = vi.fn()
  render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <WorkConsentPickerPrompt model="Claude Sonnet 5.5" onDone={onDone} plan={plan} problem={problem} settleMs={1_000} />
    </I18nProvider>
  )

  return { onDone, setAccountConsent }
}

describe('the model picker’s one-click allow', () => {
  it.each([
    ['revoked', 'Your AI plans are turned off for your assistants.', { alsoWhenScheduled: true }],
    ['plan_paused', 'Claude is paused for your assistants.', { alsoWhenScheduled: true, resumePlan: 'claude' }],
    ['unavailable', 'Couldn’t confirm Claude is allowed yet.', { alsoWhenScheduled: true }]
  ] as const)('%s: says why in one line and allows in one click', async (problem, line, input) => {
    vi.useFakeTimers()
    const { onDone, setAccountConsent } = draw(problem)

    expect(screen.getByText(line)).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & use Claude Sonnet 5.5' })))

    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith(input)
    expect(screen.getByRole('status').textContent).toBe('Allowed. Your assistant uses Claude Sonnet 5.5 now.')
    act(() => vi.advanceTimersByTime(1_000))
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('resumes the plan when the account read already shows it paused', async () => {
    syncWorkAccountConsentRecord({ ...ON, pausedPlans: ['codex'] })
    const { setAccountConsent } = draw('unavailable', undefined, 'codex')

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & use Claude Sonnet 5.5' })))
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true, resumePlan: 'codex' })
  })

  it('says Allowing… while it saves', () => {
    draw('revoked', vi.fn(() => new Promise(() => {})))

    fireEvent.click(screen.getByRole('button', { name: 'Allow & use Claude Sonnet 5.5' }))
    expect((screen.getByRole('button', { name: 'Allowing…' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('a failure says so and the same button tries again; never closes silently', async () => {
    const setAccountConsent = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(ON)
    const { onDone } = draw('revoked', setAccountConsent)

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & use Claude Sonnet 5.5' })))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t reach Atum — try again.')
    expect(onDone).not.toHaveBeenCalled()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & use Claude Sonnet 5.5' })))
    expect(setAccountConsent).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status')).toBeTruthy()
  })

  it('a reply that still shows the plan paused is a failure, not “allowed”', async () => {
    draw('plan_paused', vi.fn(async () => ({ ...ON, pausedPlans: ['claude'] })))

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & use Claude Sonnet 5.5' })))
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('is said in Vietnamese', () => {
    draw('plan_paused', undefined, 'antigravity', 'vi')

    expect(screen.getByText('Antigravity đang tạm dừng với trợ lý của bạn.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cho phép và dùng Claude Sonnet 5.5' })).toBeTruthy()
  })
})
