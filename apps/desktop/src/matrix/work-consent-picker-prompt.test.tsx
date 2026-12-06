import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetWorkAccountConsent, syncWorkAccountConsentRecord } from '@/app/connections/store'
import { I18nProvider, type Locale } from '@/i18n'

import type { WorkRelayPlan } from '../../shared/matrix-work-relay'

import { type WorkConsentPickerProblem, WorkConsentPickerPrompt, workConsentPickerResumes } from './work-consent-picker-prompt'

const MODEL = 'Claude Sonnet 5.5'

beforeEach(() => resetWorkAccountConsent())

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  resetWorkAccountConsent()
})

function draw(
  problem: WorkConsentPickerProblem,
  allow: (resume: boolean) => Promise<void> = vi.fn(async () => {}),
  plan: WorkRelayPlan = 'claude',
  locale: Locale = 'en'
) {
  const onDone = vi.fn()
  render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <WorkConsentPickerPrompt allow={allow} model={MODEL} onDone={onDone} plan={plan} problem={problem} settleMs={1_000} />
    </I18nProvider>
  )

  return { allow, onDone }
}

describe('the model picker’s one-click allow', () => {
  it('resumes only for a paused plan', () => {
    expect(workConsentPickerResumes('claude', 'plan_paused', null)).toBe(true)
    expect(workConsentPickerResumes('claude', 'unavailable', { state: 'on', pausedPlans: ['claude'] })).toBe(true)
    expect(workConsentPickerResumes('claude', 'revoked', { state: 'off', pausedPlans: [] })).toBe(false)
    expect(workConsentPickerResumes('claude', 'unavailable', { state: 'on', pausedPlans: ['codex'] })).toBe(false)
  })

  it.each([
    ['revoked', 'Your AI plans are turned off for your assistants.'],
    ['unavailable', 'Couldn’t confirm Claude is allowed yet.']
  ] as const)('%s: an account-level allow, said as one: every Mac and routine', async (problem, line) => {
    vi.useFakeTimers()
    const { allow, onDone } = draw(problem)

    expect(screen.getByText(line)).toBeTruthy()
    expect(screen.getByText('Turns on your AI plans for your assistants on all your Macs, including scheduled routines.')).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: `Allow & use ${MODEL}` })))

    expect(allow).toHaveBeenCalledExactlyOnceWith(false)
    expect(screen.getByRole('status').textContent).toBe(`Allowed. Your assistant uses ${MODEL} now.`)
    act(() => vi.advanceTimersByTime(1_000))
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('plan_paused: turns only that plan back on and says the rest stays the same', async () => {
    const { allow } = draw('plan_paused')

    expect(screen.getByText('Claude is paused for your assistants.')).toBeTruthy()
    expect(screen.getByText('Your other AI plan settings stay the same.')).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: `Turn Claude back on & use ${MODEL}` })))

    expect(allow).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('resumes when the account read already shows the plan paused', async () => {
    syncWorkAccountConsentRecord({ state: 'on', alsoWhenScheduled: false, revision: 2, grantedAt: 1, pausedPlans: ['codex'] })
    const { allow } = draw('unavailable', undefined, 'codex')

    await act(async () => fireEvent.click(screen.getByRole('button', { name: `Turn ChatGPT back on & use ${MODEL}` })))
    expect(allow).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('says Allowing… while it saves', () => {
    draw('revoked', vi.fn(() => new Promise<void>(() => {})))

    fireEvent.click(screen.getByRole('button', { name: `Allow & use ${MODEL}` }))
    expect((screen.getByRole('button', { name: 'Allowing…' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('a failure says so and the same button tries again; never closes silently', async () => {
    const allow = vi.fn().mockRejectedValueOnce(new Error('work_consent_not_confirmed')).mockResolvedValueOnce(undefined)
    const { onDone } = draw('revoked', allow)

    await act(async () => fireEvent.click(screen.getByRole('button', { name: `Allow & use ${MODEL}` })))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t reach Atum — try again.')
    expect(onDone).not.toHaveBeenCalled()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: `Allow & use ${MODEL}` })))
    expect(allow).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status')).toBeTruthy()
  })

  it('is said in Vietnamese', () => {
    draw('plan_paused', undefined, 'antigravity', 'vi')

    expect(screen.getByText('Antigravity đang tạm dừng với trợ lý của bạn.')).toBeTruthy()
    expect(screen.getByRole('button', { name: `Bật lại Antigravity và dùng ${MODEL}` })).toBeTruthy()
  })
})
