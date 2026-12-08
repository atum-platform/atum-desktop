import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $workAccountConsent, resetWorkAccountConsent, syncWorkAccountConsentRecord } from '@/app/connections/store'
import { WORK_CONSENT_COPY } from '@/app/connections/work-consent-copy'
import { I18nProvider, type Locale } from '@/i18n'

import type { WorkAccountConsentRecord } from '../../shared/matrix-work'
import {
  WORK_CONSENT_PRESENTATION_PLANS,
  WORK_CONSENT_REQUIRED_SCOPES,
  WORK_CONSENT_REQUIRED_TRIGGERS,
  type WorkConsentAskRoomContext,
  type WorkConsentRequiredAsk
} from '../../shared/matrix-work-consent-ask'

import { useWorkConsentAsk, type WorkConsentAskMessage, type WorkConsentAskPhase } from './work-consent-ask'
import { WorkConsentCard, workConsentPlanName } from './work-consent-card'

const OWNER = '@an:atum.chat'
const AGENT = '@nova:atum.chat'
const ROOM: WorkConsentAskRoomContext = {
  id: '!dm:atum.chat',
  assistant: true,
  roomType: 'io.atum.assistant',
  encrypted: true,
  membership: 'join',
  participants: [
    { userId: OWNER, membership: 'join' },
    { userId: AGENT, membership: 'join' }
  ] as WorkConsentAskRoomContext['participants']
}
const ON: WorkAccountConsentRecord = { state: 'on', alsoWhenScheduled: true, revision: 2, grantedAt: 5, pausedPlans: [] }

beforeEach(() => resetWorkAccountConsent())

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  resetWorkAccountConsent()
})

function card(ask: WorkConsentRequiredAsk, phase: WorkConsentAskPhase, locale: Locale = 'en') {
  const onAllow = vi.fn()
  const onDismiss = vi.fn()
  const view = render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <WorkConsentCard ask={ask} onAllow={onAllow} onDismiss={onDismiss} phase={phase} />
    </I18nProvider>
  )

  return { ...view, onAllow, onDismiss }
}

describe('WorkConsentCard: the words', () => {
  it('names each plan by its maker’s product name', () => {
    expect(WORK_CONSENT_PRESENTATION_PLANS.map(workConsentPlanName)).toEqual(['ChatGPT', 'Claude', 'Antigravity', 'OpenCode Go'])
  })

  it.each([
    ['all', 'chat', 'Allow your AI plans?', 'Another model answered because Claude isn’t allowed yet.'],
    ['all', 'routine', 'Allow your AI plans?', 'A scheduled routine tried to use Claude.'],
    ['scheduled', 'chat', 'Let routines use your AI plans too?', 'Your chats already use Claude.'],
    ['scheduled', 'routine', 'Let routines use your AI plans too?', 'so your routines can use your AI plans too, until you turn it off.'],
    ['plan_paused', 'chat', 'Use Claude with your assistants again?', 'You paused Claude, so another model answered.'],
    ['plan_paused', 'routine', 'Use Claude with your assistants again?', 'You paused Claude, so a scheduled routine couldn’t use it.']
  ] as const)('%s / %s: a plain title and one sentence, one click, no checkbox', (scope, trigger, title, body) => {
    const { container } = card({ plan: 'claude', scope, trigger }, 'asking')

    const section = screen.getByRole('region', { name: title })
    expect(section.textContent).toContain(body)
    expect(screen.getByRole('button', { name: 'Allow & Continue' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy()
    expect(container.querySelector('[role="checkbox"], input[type="checkbox"]')).toBeNull()
    expect(container.textContent).not.toMatch(/consent|provider|relay|subscription|Proton|\$/iu)
  })

  it('writes every scope and trigger in all five languages, Vietnamese never left in English', () => {
    for (const locale of ['vi', 'ja', 'zh', 'zh-hant'] as const) {
      const words = WORK_CONSENT_COPY[locale].card

      for (const scope of WORK_CONSENT_REQUIRED_SCOPES) {
        expect(words.title[scope]('Claude')).not.toBe(WORK_CONSENT_COPY.en.card.title[scope]('Claude'))
        expect(words.allowed[scope]('Claude')).not.toBe(WORK_CONSENT_COPY.en.card.allowed[scope]('Claude'))

        for (const trigger of WORK_CONSENT_REQUIRED_TRIGGERS) {
          const said = words.body[scope][trigger]('Claude')

          expect(said).toContain('Claude')
          expect(said).not.toBe(WORK_CONSENT_COPY.en.card.body[scope][trigger]('Claude'))
        }
      }
    }

    card({ plan: 'chatgpt', scope: 'all', trigger: 'routine' }, 'asking', 'vi')
    expect(screen.getByRole('region', { name: 'Cho phép dùng các gói AI của bạn?' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cho phép và tiếp tục' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Để sau' })).toBeTruthy()
  })
})

describe('WorkConsentCard: the states', () => {
  const ask: WorkConsentRequiredAsk = { plan: 'chatgpt', scope: 'all', trigger: 'chat' }

  it('asking: Allow & Continue and Not now each answer once', () => {
    const { onAllow, onDismiss } = card(ask, 'asking')

    fireEvent.click(screen.getByRole('button', { name: 'Allow & Continue' }))
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(onAllow).toHaveBeenCalledOnce()
    expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('submitting: both buttons wait, the primary says Allowing…', () => {
    const { container } = card(ask, 'submitting')

    const allow = screen.getByRole('button', { name: 'Allowing…' }) as HTMLButtonElement
    expect(allow.disabled).toBe(true)
    expect(allow.getAttribute('aria-busy')).toBe('true')
    expect((screen.getByRole('button', { name: 'Not now' }) as HTMLButtonElement).disabled).toBe(true)
    expect(container.querySelector('[data-matrix-work-consent="submitting"]')).not.toBeNull()
  })

  it('confirmed: one calm settled line, no buttons', () => {
    card(ask, 'confirmed')

    expect(screen.getByRole('status').textContent).toBe('Allowed. Your assistants can use your AI plans now.')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('confirmed for a paused plan says it is back on', () => {
    card({ plan: 'antigravity', scope: 'plan_paused', trigger: 'routine' }, 'confirmed')

    expect(screen.getByRole('status').textContent).toBe('Antigravity is back on.')
  })

  it('error: says it could not reach Atum, never silent, and the same button tries again', () => {
    const { onAllow } = card(ask, 'error')

    expect(screen.getByRole('alert').textContent).toBe('Couldn’t reach Atum — try again.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onAllow).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy()
  })

  it('idle draws nothing', () => {
    const { container } = card(ask, 'idle')

    expect(container.textContent).toBe('')
  })
})

describe('WorkConsentCard with useWorkConsentAsk: one click, end to end', () => {
  const notice = (ask: WorkConsentRequiredAsk, id = '$ask1'): WorkConsentAskMessage => ({
    id,
    sender: AGENT,
    own: false,
    workConsentRequired: ask
  })

  function Harness({
    messages,
    setAccountConsent,
    readAccountConsent,
    room = ROOM
  }: {
    messages: WorkConsentAskMessage[]
    setAccountConsent: (input: unknown) => Promise<unknown>
    readAccountConsent?: () => Promise<unknown>
    room?: WorkConsentAskRoomContext
  }) {
    const state = useWorkConsentAsk({
      room,
      ownerUserId: OWNER,
      assistantUserId: AGENT,
      messages,
      bridge: {
        setAccountConsent: setAccountConsent as never,
        ...(readAccountConsent ? { readAccountConsent: readAccountConsent as never } : {})
      },
      confirmedDismissMs: 1_000
    })

    return state.asking && state.ask ? (
      <WorkConsentCard
        ask={state.ask}
        error={state.error}
        onAllow={() => void state.allow()}
        onDismiss={state.dismiss}
        phase={state.phase}
      />
    ) : null
  }

  const draw = (props: Parameters<typeof Harness>[0]) =>
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <Harness {...props} />
      </I18nProvider>
    )

  it('allows in one click (resuming a paused plan), settles calmly and leaves on its own', async () => {
    vi.useFakeTimers()
    // The account is on everywhere with only Claude paused (a confirmed record).
    syncWorkAccountConsentRecord({ state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 1, pausedPlans: ['claude'] })
    let resolve: (value: unknown) => void = () => {}
    const setAccountConsent = vi.fn(() => new Promise(done => { resolve = done }))
    draw({ messages: [notice({ plan: 'claude', scope: 'plan_paused', trigger: 'chat' })], setAccountConsent })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & Continue' })))
    expect(setAccountConsent).toHaveBeenCalledWith({ alsoWhenScheduled: true, resumePlan: 'claude' })
    expect(screen.getByRole('button', { name: 'Allowing…' })).toBeTruthy()

    await act(async () => resolve(ON))
    expect(screen.getByRole('status').textContent).toBe('Claude is back on.')
    expect($workAccountConsent.get()).toEqual({ status: 'ready', record: ON, error: null })

    act(() => vi.advanceTimersByTime(1_000))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('resuming one paused plan keeps a chats-only account chats-only', async () => {
    syncWorkAccountConsentRecord({ state: 'on', alsoWhenScheduled: false, revision: 1, grantedAt: 1, pausedPlans: ['claude'] })
    const setAccountConsent = vi.fn(async () => ({ state: 'on', alsoWhenScheduled: false, revision: 2, grantedAt: 1, pausedPlans: [] }))
    draw({ messages: [notice({ plan: 'claude', scope: 'plan_paused', trigger: 'chat' })], setAccountConsent })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & Continue' })))
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: false, resumePlan: 'claude' })
    expect(screen.getByRole('status').textContent).toBe('Claude is back on.')
  })

  it('reads the account fresh before resuming one plan: a chats-only account stays chats-only', async () => {
    const readAccountConsent = vi.fn(async () => ({
      state: 'on', alsoWhenScheduled: false, revision: 4, grantedAt: 1, pausedPlans: ['antigravity']
    }))
    const setAccountConsent = vi.fn(async () => ({ state: 'on', alsoWhenScheduled: false, revision: 5, grantedAt: 1, pausedPlans: [] }))
    draw({ messages: [notice({ plan: 'antigravity', scope: 'plan_paused', trigger: 'routine' })], readAccountConsent, setAccountConsent })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & Continue' })))
    expect(readAccountConsent).toHaveBeenCalledOnce()
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: false, resumePlan: 'antigravity' })
    expect(screen.getByRole('status').textContent).toBe('Antigravity is back on.')
  })

  it.each([
    ['revoked', { state: 'off', alsoWhenScheduled: false, revision: 6, grantedAt: 1, revokedAt: 2, pausedPlans: [] }],
    ['never allowed', { state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] }]
  ])('refuses to resume one plan on an account that is %s: says the AI plans are off, writes nothing', async (_name, record) => {
    const readAccountConsent = vi.fn(async () => record)
    const setAccountConsent = vi.fn()
    draw({ messages: [notice({ plan: 'claude', scope: 'plan_paused', trigger: 'chat' })], readAccountConsent, setAccountConsent })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & Continue' })))
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Your AI plans are turned off. Turn them on in Settings › Connections first.')
  })

  it('refuses to resume one plan with no confirmed account record and no way to read one', async () => {
    const setAccountConsent = vi.fn()
    draw({ messages: [notice({ plan: 'claude', scope: 'plan_paused', trigger: 'chat' })], setAccountConsent })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & Continue' })))
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('a confirmed card asks again at once if the account is turned off before it leaves', async () => {
    const setAccountConsent = vi.fn(async () => ON)
    draw({ messages: [notice({ plan: 'chatgpt', scope: 'all', trigger: 'chat' })], setAccountConsent })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & Continue' })))
    expect(screen.getByRole('status')).toBeTruthy()

    act(() => {
      syncWorkAccountConsentRecord({ state: 'off', alsoWhenScheduled: false, revision: 3, grantedAt: 5, revokedAt: 6, pausedPlans: [] })
    })
    expect(screen.getByRole('button', { name: 'Allow & Continue' })).toBeTruthy()
  })

  it('a failed allow says so and retries from the same button', async () => {
    const setAccountConsent = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(ON)
    draw({ messages: [notice({ plan: 'chatgpt', scope: 'all', trigger: 'routine' })], setAccountConsent })

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Allow & Continue' })))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t reach Atum — try again.')

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })))
    expect(setAccountConsent).toHaveBeenCalledTimes(2)
    expect(setAccountConsent).toHaveBeenLastCalledWith({ alsoWhenScheduled: true })
    expect(screen.getByRole('status').textContent).toBe('Allowed. Your assistants can use your AI plans now.')
  })

  it('Not now puts it away and sends nothing', () => {
    const setAccountConsent = vi.fn()
    draw({ messages: [notice({ plan: 'opencode_go', scope: 'all', trigger: 'chat' })], setAccountConsent })

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('region')).toBeNull()
    expect(setAccountConsent).not.toHaveBeenCalled()
  })

  it('never shows in a room with a third person, and leaves at once when the notice is redacted', () => {
    const ask = notice({ plan: 'chatgpt', scope: 'all', trigger: 'chat' })
    const third = {
      ...ROOM,
      participants: [...(ROOM.participants ?? []), { userId: '@guest:atum.chat', membership: 'join' }]
    } as WorkConsentAskRoomContext
    const { container, rerender } = draw({ messages: [ask], room: third, setAccountConsent: vi.fn() })

    expect(container.textContent).toBe('')

    const view = (messages: WorkConsentAskMessage[]) => (
      <I18nProvider configClient={null} initialLocale="en">
        <Harness messages={messages} setAccountConsent={vi.fn()} />
      </I18nProvider>
    )

    rerender(view([ask]))
    expect(screen.getByRole('region')).toBeTruthy()
    rerender(view([{ ...ask, redacted: true }]))
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('never shows in a group or company room', () => {
    const { container } = draw({
      messages: [notice({ plan: 'chatgpt', scope: 'all', trigger: 'chat' })],
      room: { id: '!team:atum.chat', assistant: true, companyChannel: { channelId: 'c1' } },
      setAccountConsent: vi.fn()
    })

    expect(container.textContent).toBe('')
  })
})
