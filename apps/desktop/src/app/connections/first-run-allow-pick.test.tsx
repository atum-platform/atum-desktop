import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $work, $workBootstrapRevision, resetWorkStoreForTests } from '@/app/work/store'
import { I18nProvider } from '@/i18n'
import { resetAgentPlansForTests } from '@/matrix/agent-plans-store'

import type { MatrixSnapshot } from '../../../shared/matrix'
import {
  type MatrixWorkProjection,
  WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED,
  type WorkAccountConsentRecord,
  type WorkAgentPlans
} from '../../../shared/matrix-work'
import type { WorkRelayPlan, WorkRelaySelection } from '../../../shared/matrix-work-relay'

import { FirstRunConnections } from './first-run-connections'
import { resetFirstRunAsk } from './first-run-controller'
import { bindFirstRunAccount, noteManualModelPick, resetFirstRunForTests, setFirstRunAutoEnabled } from './first-run-store'
import { resetAccountConnections } from './store'
import { useFirstRunAutoPick } from './use-first-run-auto-pick'

const OWNER = '@owner:test'
const PRIMARY = 'agent-primary'
const MODELS = [{ id: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5' }]

const untouched: WorkAccountConsentRecord = { state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] }
const allowed: WorkAccountConsentRecord = { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 3, pausedPlans: [] }
const revoked: WorkAccountConsentRecord = { ...untouched, revision: 2, grantedAt: 3, revokedAt: 4 }

const ready = (planStatusRevision: number): MatrixWorkProjection => ({ view: 'ready', plansReady: true, protons: 'ok', planStatusRevision })

const snapshot = (userId: string) => ({
  identity: { userId, deviceId: 'MAC' },
  agents: [{ principal: PRIMARY, userId: '@assistant:test', isDefault: true, ready: true, answering: 'cloud' }]
}) as unknown as MatrixSnapshot

/** Work as native answers it: an account consent write pushes only the `consent` invalidation, never a new projection. */
function native() {
  const state = {
    consent: untouched,
    connected: true,
    selection: null as WorkRelaySelection | null
  }

  const work = {
    readPlanLabels: vi.fn(async () => (state.connected ? { claude: { state: 'ready' as const, label: 'Claude Pro' } } : {})),
    readAgentPlans: vi.fn(async (): Promise<WorkAgentPlans> => ({
      published: true,
      plans: { claude: state.connected ? { state: 'connected', models: MODELS } : { state: 'disconnected' } } as WorkAgentPlans['plans'],
      selectionRevision: state.selection?.revision ?? 0,
      selection: state.selection
    })),
    selectRelay: vi.fn(async (_agent: string, model: string, plan: WorkRelayPlan = 'codex') =>
      (state.selection = { provider: 'atum-work', plan, model, revision: (state.selection?.revision ?? 0) + 1 })),
    readAccountConsent: vi.fn(async () => state.consent),
    setAccountConsent: vi.fn(async () => {
      state.consent = allowed
      $workBootstrapRevision.set($workBootstrapRevision.get() + 1)

      return allowed
    })
  }

  return { state, work }
}

function FirstChat({ place, userId }: { place: string; userId: string }) {
  useFirstRunAutoPick(snapshot(userId))

  return <FirstRunConnections key={place} learningOffered presentation="ask" />
}

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 30)) })

/** The first chat as it opens: the automatic pick has already looked, found no consent and written nothing. */
async function open({ work }: ReturnType<typeof native>) {
  window.atumMatrix = { work } as unknown as typeof window.atumMatrix

  const chat = (userId: string, place = 'card') => (
    <I18nProvider configClient={null} initialLocale="en"><FirstChat place={place} userId={userId} /></I18nProvider>
  )

  const view = render(chat(OWNER))
  const allow = await screen.findByRole('button', { name: 'Allow' })
  await settle()
  expect(work.selectRelay).not.toHaveBeenCalled()
  expect(work.setAccountConsent).not.toHaveBeenCalled()
  work.readAgentPlans.mockClear()

  return {
    allow,
    /** The block leaves the welcome card and is drawn again under the welcome message. */
    moveToTranscript: () => view.rerender(chat(OWNER, 'transcript')),
    switchTo: (userId: string) => view.rerender(chat(userId))
  }
}

beforeEach(() => {
  resetWorkStoreForTests()
  resetFirstRunForTests()
  resetAccountConnections()
  resetAgentPlansForTests()
  resetFirstRunAsk()
  window.localStorage.clear()
  bindFirstRunAccount(OWNER)
  $work.set(ready(1))
})

afterEach(() => {
  cleanup()
  resetWorkStoreForTests()
  Reflect.deleteProperty(window, 'atumMatrix')
})

describe('Allow in the first chat runs the automatic pick', () => {
  it('selects the plan once, and a later pass does not select it again', async () => {
    const host = native()
    const { allow } = await open(host)

    fireEvent.click(allow)
    await waitFor(() => expect(host.work.selectRelay).toHaveBeenCalledExactlyOnceWith(PRIMARY, 'claude-sonnet-5-5', 'claude', undefined, 0))
    expect(host.work.setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true, onlyIfUntouched: true })

    await settle()
    const passes = host.work.readAgentPlans.mock.calls.length
    act(() => $work.set(ready(2)))
    await waitFor(() => expect(host.work.readAgentPlans.mock.calls.length).toBeGreaterThan(passes))
    await settle()
    expect(host.work.selectRelay).toHaveBeenCalledOnce()
  })

  it.each([
    ['a model picked by hand here', () => noteManualModelPick(PRIMARY)],
    ['a selection made on another device', (host: ReturnType<typeof native>) => {
      host.state.selection = { provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-sol', revision: 7 }
    }]
  ])('keeps %s', async (_name, choose) => {
    const host = native()
    const { allow } = await open(host)
    choose(host)

    fireEvent.click(allow)
    await waitFor(() => expect(host.work.readAgentPlans).toHaveBeenCalled())
    await settle()
    expect(host.work.selectRelay).not.toHaveBeenCalled()
  })

  it('selects nothing while the plan is disconnected, then once when it is back', async () => {
    const host = native()
    const { allow } = await open(host)
    host.state.connected = false

    fireEvent.click(allow)
    await waitFor(() => expect(host.work.readAgentPlans).toHaveBeenCalled())
    await settle()
    expect(host.work.selectRelay).not.toHaveBeenCalled()

    host.state.connected = true
    act(() => $work.set(ready(2)))
    await waitFor(() => expect(host.work.selectRelay).toHaveBeenCalledOnce())
  })

  it('selects nothing when consent is revoked before the pick reads it', async () => {
    const host = native()
    const { allow } = await open(host)
    host.work.setAccountConsent.mockImplementationOnce(async () => {
      host.state.consent = revoked

      return allowed
    })

    fireEvent.click(allow)
    await waitFor(() => expect(host.work.readAgentPlans).toHaveBeenCalled())
    await settle()
    expect(host.work.selectRelay).not.toHaveBeenCalled()
    expect(host.work.setAccountConsent).toHaveBeenCalledOnce()
  })

  it('selects nothing when the plan status cannot be read, after its one retry', async () => {
    const host = native()
    const { allow } = await open(host)
    host.work.readAgentPlans.mockRejectedValue(new Error('offline'))

    fireEvent.click(allow)
    await waitFor(() => expect(host.work.readAgentPlans).toHaveBeenCalledTimes(2), { timeout: 3_000 })
    await settle()
    expect(host.work.selectRelay).not.toHaveBeenCalled()
  })

  it('does not look again with automatic selection off', async () => {
    const host = native()
    const { allow } = await open(host)
    act(() => setFirstRunAutoEnabled(false))
    await settle()

    fireEvent.click(allow)
    await waitFor(() => expect(host.work.setAccountConsent).toHaveBeenCalledOnce())
    await settle()
    expect(host.work.readAgentPlans).not.toHaveBeenCalled()
    expect(host.work.selectRelay).not.toHaveBeenCalled()
  })
})

describe('without a confirmed Allow the pick does not run again', () => {
  it.each([
    ['failed', 'device_services_503'],
    ['refused, the account already decided', WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED]
  ])('when the write %s', async (_name, code) => {
    const host = native()
    const { allow } = await open(host)
    host.work.setAccountConsent.mockRejectedValueOnce(new Error(code))

    fireEvent.click(allow)
    await waitFor(() => expect(host.work.setAccountConsent).toHaveBeenCalledOnce())
    await settle()
    expect(host.work.readAgentPlans).not.toHaveBeenCalled()
    expect(host.work.selectRelay).not.toHaveBeenCalled()
  })

  it('after Not now', async () => {
    const host = native()
    await open(host)

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    await settle()
    expect(host.work.setAccountConsent).not.toHaveBeenCalled()
    expect(host.work.readAgentPlans).not.toHaveBeenCalled()
    expect(host.work.selectRelay).not.toHaveBeenCalled()
  })

  it('after Not now and the move from the welcome card to the transcript, which does not ask again', async () => {
    const host = native()
    const { moveToTranscript } = await open(host)

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    moveToTranscript()
    await settle()
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull()
    expect(host.work.setAccountConsent).not.toHaveBeenCalled()
    expect(host.work.selectRelay).not.toHaveBeenCalled()
  })

  it('after Not now, which answers for that account only', async () => {
    const host = native()
    const { switchTo } = await open(host)

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull()
    switchTo('@next:test')
    expect(await screen.findByRole('button', { name: 'Allow' })).toBeTruthy()
    expect(host.work.setAccountConsent).not.toHaveBeenCalled()
  })

  it('when the account changed while the write was out', async () => {
    const host = native()
    const { allow, switchTo } = await open(host)
    let answer!: () => void
    host.work.setAccountConsent.mockImplementationOnce(() => new Promise(resolve => { answer = () => resolve(allowed) }))

    fireEvent.click(allow)
    switchTo('@next:test')
    await settle()
    host.work.readAgentPlans.mockClear()
    await act(async () => answer())
    await settle()
    expect(host.work.readAgentPlans).not.toHaveBeenCalled()
    expect(host.work.selectRelay).not.toHaveBeenCalled()
  })
})
