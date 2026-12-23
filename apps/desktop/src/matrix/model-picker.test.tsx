import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $accountConnect, $accountConnections, resetAccountConnections, resetWorkAccountConsent } from '@/app/connections/store'
import { $work, $workActive, $workBootstrapRevision, resetWorkStoreForTests, WORK_PLAN_AVAILABILITY_WAIT_MS } from '@/app/work/store'
import { I18nProvider } from '@/i18n'

import ownerSnapshotFixture from '../../contracts/atum-agent-home-v2.5/fixtures/owner.placement.snapshot.json'
import { ownerHomeViewFor } from '../../electron/matrix/agent-home-placement/view'
import { createOwnerRelay } from '../../electron/work/surface/relay'
import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../shared/account-connections'
import type {
  MatrixAgentHomeBridge,
  MatrixAgentHomeModelOption,
  MatrixAgentHomeView,
  MatrixRoom,
  MatrixSubscriptionsBridge,
  MatrixUiBridge
} from '../../shared/matrix'
import {
  forgetMatrixModelNames,
  type MatrixCloudModelChoiceView,
  type MatrixConnectedModel,
  matrixModelRouteId,
  rememberMatrixModelNames
} from '../../shared/matrix-models'
import type { MatrixSubscriptionFallback } from '../../shared/matrix-subscription-fallback'
import type { MatrixChatGptTrainingStatus } from '../../shared/matrix-subscriptions'
import type { WorkAgentPlans } from '../../shared/matrix-work'
import type { WorkRelaySelection as WorkRelaySelectionForTest } from '../../shared/matrix-work-relay'

import {
  AGENT_PLANS_CACHE_KEY,
  agentPlansKey,
  bindAgentPlansAccount,
  invalidateAgentPlansFreshness,
  resetAgentPlansForTests
} from './agent-plans-store'
import { bindModelNamesAccount, keepAgentModelFace, learnAgentModelNames, resetModelNamesForTests } from './model-names'
import { MatrixModelPicker, type MatrixModelPickerRelay } from './model-picker'
import { readMatrixModelPickerPreferences, writeMatrixModelPickerPreferences } from './model-picker-preferences'

beforeEach(() => {
  resetAccountConnections()
  resetWorkStoreForTests()
  resetAgentPlansForTests()
  resetModelNamesForTests()
  window.localStorage.clear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'atumMatrix')
})

const ROOM: MatrixRoom = {
  id: '!assistant:test',
  name: 'Atum',
  membership: 'join',
  encrypted: true,
  assistant: true
}

const CHATGPT: MatrixConnectedModel = { provider: 'openai-codex', model: 'gpt-5.6-luna' }
const CHATGPT_ROUTE = matrixModelRouteId('openai-codex', 'gpt-5.6-luna')
const GPT6_ROUTE = matrixModelRouteId('openai-codex', 'gpt-6-luna')
const SOL_ROUTE = matrixModelRouteId('openai-codex', 'gpt-6-sol')
const KIMI_ROUTE = matrixModelRouteId('opencode-go', 'kimi-k3')
const GLM_ROUTE = matrixModelRouteId('opencode-go', 'glm-5.3')
const MINIMAX_ROUTE = matrixModelRouteId('opencode-go', 'minimax-m3')
const GLM_CLOUD_ROUTE = matrixModelRouteId('opencode-go', 'glm-5.2')
const KIMI_CLOUD_ROUTE = matrixModelRouteId('opencode-go', 'kimi-k3')
const OPENROUTER_ROUTE = matrixModelRouteId('openrouter', 'other/model')
const NGUYET_THUC_ROUTE = matrixModelRouteId('atum', 'nguyet-thuc')
const NHAT_THUC_ROUTE = matrixModelRouteId('atum', 'nhat-thuc')
const THAI_CUC_ROUTE = matrixModelRouteId('atum', 'thai-cuc')

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void

  const promise = new Promise<T>((next, fail) => {
    resolve = next
    reject = fail
  })

  return { promise, resolve, reject }
}

const CLOUD_NGUYET: MatrixAgentHomeModelOption = {
  connectionRef: 'conn_atummanaged000001',
  source: 'atum',
  providerLabel: 'Atum',
  model: 'nguyet-thuc',
  modelLabel: 'GPT-6 Luna',
  effort: 'medium',
  efforts: ['medium'],
  available: true
}

const CLOUD_NHAT: MatrixAgentHomeModelOption = {
  ...CLOUD_NGUYET,
  model: 'nhat-thuc',
  modelLabel: 'GPT-6.1 Sol'
}

const HOME_GPT: MatrixAgentHomeModelOption = {
  connectionRef: 'conn-chatgpt',
  source: 'chatgpt_plan',
  providerLabel: 'ChatGPT',
  model: 'gpt-5.6-luna',
  modelLabel: 'gpt-5.6-luna',
  effort: 'medium',
  efforts: ['low', 'medium', 'high'],
  available: true
}

const HOME_GPT6: MatrixAgentHomeModelOption = {
  ...HOME_GPT,
  model: 'gpt-6-luna',
  modelLabel: 'gpt-6-luna'
}

const HOME_SOL: MatrixAgentHomeModelOption = {
  ...HOME_GPT,
  model: 'gpt-6-sol',
  modelLabel: 'gpt-6-sol'
}

const HOME_OPENROUTER: MatrixAgentHomeModelOption = {
  connectionRef: 'conn-openrouter',
  source: 'own_key:openrouter',
  providerLabel: 'OpenRouter',
  model: 'other/model',
  modelLabel: 'other/model',
  effort: 'high',
  efforts: ['low', 'high'],
  available: true
}

function cloudHome(current: MatrixAgentHomeModelOption = CLOUD_NGUYET): MatrixAgentHomeView {
  return {
    lives: { kind: 'cloud' },
    move: null,
    targets: [],
    issue: null,
    placement: {
      profile: 'atum.agent-home/2.5',
      moveAvailable: true,
      current: 'cloud',
      reachability: 'reachable',
      currentModel: current,
      modelStatus: 'applied',
      destinations: [
        {
          id: 'cloud',
          kind: 'cloud',
          name: '',
          thisMac: false,
          eligibility: 'ready',
          catalogRevision: 0,
          models: [CLOUD_NGUYET, CLOUD_NHAT]
        }
      ]
    }
  }
}

function macHome(
  current: MatrixAgentHomeModelOption = HOME_GPT,
  models: MatrixAgentHomeModelOption[] = [CLOUD_NGUYET, CLOUD_NHAT, HOME_GPT, HOME_OPENROUTER]
): MatrixAgentHomeView {
  return {
    lives: { kind: 'mac', name: 'Mac mini', thisMac: true },
    move: null,
    targets: [],
    issue: null,
    placement: {
      profile: 'atum.agent-home/2.5',
      moveAvailable: true,
      current: 'mac-mini',
      reachability: 'reachable',
      currentModel: current,
      modelStatus: 'applied',
      destinations: [
        {
          id: 'cloud',
          kind: 'cloud',
          name: '',
          thisMac: false,
          eligibility: 'ready',
          catalogRevision: 0,
          models: [CLOUD_NGUYET, CLOUD_NHAT]
        },
        {
          id: 'mac-mini',
          kind: 'mac',
          name: 'Mac mini',
          thisMac: true,
          eligibility: 'ready',
          catalogRevision: 7,
          models
        }
      ]
    }
  }
}

function macHome3(current: MatrixAgentHomeModelOption = HOME_GPT): MatrixAgentHomeView {
  const models = [CLOUD_NGUYET, CLOUD_NHAT, HOME_GPT, HOME_GPT6, HOME_SOL, HOME_OPENROUTER].map(each =>
    each.connectionRef === current.connectionRef && each.model === current.model ? current : each
  )

  return macHome(current, models)
}

function homeBridge(
  model: MatrixAgentHomeBridge['model'] = vi.fn(async () => ({ status: 'saved' as const }))
): MatrixAgentHomeBridge {
  return {
    read: vi.fn(async () => undefined),
    preflight: vi.fn(async () => ({ ok: false as const, reason: 'unused' })),
    move: vi.fn(async () => ({ ok: false as const, reason: 'unused' })),
    cancel: vi.fn(async () => ({ ok: false })),
    model
  }
}

interface PickerOptions {
  locale?: 'en' | 'vi'
  bridge?: Partial<MatrixUiBridge>
  preferenceScope?: string
  onAdvanced?: (() => void) | null
  onSubscriptions?: (() => void) | null
  managed?: boolean
  cloud?: boolean
  cloudChoice?: MatrixCloudModelChoiceView
  cloudChoicePending?: boolean
  cloudChoiceFailed?: boolean
  destinationDefault?: 'nguyet-thuc' | 'nhat-thuc'
  destinationDefaultConfirmed?: boolean
  connected?: MatrixConnectedModel
  capability?: unknown
  local?: boolean
  here?: 'cloud' | 'this_mac'
  onBackToAtum?: () => void
  agentPrincipal?: string
  home?: MatrixAgentHomeView
  cloudOnly?: boolean
  lastFallback?: MatrixSubscriptionFallback
  workRelay?: readonly MatrixModelPickerRelay[]
}

function picker(room: MatrixRoom, options: PickerOptions = {}) {
  const fail = vi.fn()
  const command = options.bridge?.command ?? vi.fn(async () => null)
  const onAdvanced = options.onAdvanced === undefined ? vi.fn() : options.onAdvanced
  const onSubscriptions = options.onSubscriptions === undefined ? vi.fn() : options.onSubscriptions
  let current = options

  const view = (nextRoom: MatrixRoom) => (
    <I18nProvider configClient={null} initialLocale={current.locale ?? 'en'}>
      <MatrixModelPicker
        agentPrincipal={current.agentPrincipal}
        capability={current.capability}
        cloud={current.cloud ?? false}
        cloudChoice={current.cloudChoice}
        cloudChoiceFailed={current.cloudChoiceFailed}
        cloudChoicePending={current.cloudChoicePending}
        cloudOnly={current.cloudOnly}
        connected={current.connected}
        destinationDefault={current.destinationDefault}
        destinationDefaultConfirmed={current.destinationDefaultConfirmed}
        disabled={false}
        fail={fail}
        here={current.here}
        home={current.home}
        lastFallback={current.lastFallback}
        local={current.local ?? !(current.managed ?? true)}
        managed={current.managed ?? true}
        onAdvanced={onAdvanced ?? undefined}
        onBackToAtum={current.onBackToAtum}
        onSubscriptions={onSubscriptions ?? undefined}
        preferenceScope={current.preferenceScope}
        room={nextRoom}
        workRelay={current.workRelay}
      />
    </I18nProvider>
  )

  window.atumMatrix = { ...options.bridge, command } as unknown as MatrixUiBridge
  const rendered = render(view(room))

  return {
    command,
    fail,
    onAdvanced,
    onSubscriptions,
    rerender(nextRoom = room, overrides: Partial<PickerOptions> = {}) {
      current = { ...current, ...overrides }
      window.atumMatrix = { ...current.bridge, command } as unknown as MatrixUiBridge
      rendered.rerender(view(nextRoom))
    }
  }
}

const open = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))

  return screen.findByRole('dialog', { name: /^(Model|Mô hình)$/ })
}

const rows = (card: HTMLElement) => Array.from(card.querySelectorAll<HTMLElement>('[data-matrix-model-route]'))
const rowIds = (card: HTMLElement) => rows(card).map(each => each.dataset.matrixModelRoute)
const row = (card: HTMLElement, id: string) => {
  const found = rows(card).find(each => each.dataset.matrixModelRoute === id)?.querySelector<HTMLElement>('[role="option"]')

  if (!found) {
    throw new Error('row not found: ' + id)
  }

  return found
}

const favorite = (card: HTMLElement, id: string) =>
  row(card, id).querySelector<HTMLButtonElement>('button[aria-label*="favorites"]')!

const rail = (card: HTMLElement, id: string) =>
  card.querySelector<HTMLButtonElement>('[data-model-picker-provider="' + id + '"] button')!

const selected = (card: HTMLElement) => card.querySelectorAll('[data-matrix-model-route][aria-current="true"]')

const search = (card: HTMLElement, name = 'Search models…') => within(card).getByPlaceholderText(name)
const disabledRow = (option: HTMLElement) => option.getAttribute('aria-disabled') === 'true'
const signedOut = (button: HTMLButtonElement) => !/^(Atum|ChatGPT|Claude|Antigravity|OpenCode Go)$/u.test(button.getAttribute('aria-label') ?? '')

const star = (...ids: string[]) =>
  writeMatrixModelPickerPreferences(window.localStorage, ROOM.id, { favorites: ids, recent: [] })

const favorites = () => readMatrixModelPickerPreferences(window.localStorage, ROOM.id).favorites

describe('no default model before the real one is known (owner 2026-11-28)', () => {
  const cloudAgent = { managed: true, cloud: true, here: 'cloud' as const, agentPrincipal: 'agent-blip' }

  // The chip's last confirmed label is kept per signed-in account.
  beforeEach(() => bindModelNamesAccount('@owner:atum.test'))

  it('r2 P1: a placement that arrives before the offer read does not name the fallback model', async () => {
    const view = picker(ROOM, {
      ...cloudAgent,
      home: cloudHome(),
      cloudChoicePending: true,
      bridge: { agentHome: homeBridge() }
    })

    expect(screen.getByRole('button', { name: 'Model: Loading model…' }).textContent).toBe('Loading model…')
    expect(screen.queryByRole('button', { name: /GPT-6 Luna/ })).toBeNull()

    view.rerender(ROOM, {
      cloudChoicePending: false,
      cloudChoice: { offered: ['default', 'nhat-thuc'], current: 'nhat-thuc' },
      home: cloudHome(CLOUD_NHAT)
    })
    expect(await screen.findByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
  })

  it('r2 P1: a placement does not end the wait for the agent’s Mac-plan selection either', async () => {
    let answer: (value: null) => void = () => undefined
    const readAgentPlans = vi.fn(() => new Promise<null>(resolve => (answer = resolve)))

    picker(ROOM, {
      ...cloudAgent,
      home: cloudHome(),
      cloudChoice: { offered: ['default', 'nhat-thuc'], current: 'default' },
      bridge: { agentHome: homeBridge(), work: { readAgentPlans, selectRelay: vi.fn() } } as unknown as Partial<MatrixUiBridge>
    })

    // The plan read is pending: main's pulse names nothing, the placement's fallback included.
    const chip = screen.getByRole('button', { name: 'Model' })
    expect(chip.querySelector('[data-matrix-model-loading]')).toBeTruthy()
    expect(chip.textContent).not.toMatch(/GPT-6 Luna/u)
    await act(async () => answer(null))
    expect(await screen.findByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
  })

  it('r2 P2: a failed first read with no name known ends in the neutral word, never an endless load', () => {
    forgetMatrixModelNames()
    const view = picker(ROOM, { ...cloudAgent, cloudChoicePending: true })
    expect(screen.getByRole('button', { name: 'Model: Loading model…' })).toBeTruthy()

    view.rerender(ROOM, { cloudChoicePending: false, cloudChoiceFailed: true })
    expect(screen.getByRole('button', { name: 'Model: Atum' }).textContent).toBe('Atum')
    expect(screen.queryByRole('button', { name: /Loading/ })).toBeNull()
  })

  it('r2 P2: a failed read with a warm name cache never guesses the everyday model', () => {
    // The seeded cache knows "GPT-6 Luna" for the everyday alias; nothing confirms this agent runs it.
    picker(ROOM, { ...cloudAgent, cloudChoiceFailed: true })

    expect(screen.getByRole('button', { name: 'Model: Atum' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /GPT-6 Luna|Loading/ })).toBeNull()
  })

  it('r2 P2: a failed read keeps the last confirmed name', async () => {
    picker(ROOM, { ...cloudAgent, cloudChoice: { offered: ['default', 'nhat-thuc'], current: 'nhat-thuc' } })
    expect(await screen.findByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    cleanup()

    picker(ROOM, { ...cloudAgent, cloudChoiceFailed: true })
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /GPT-6 Luna|Atum|Loading/ })).toBeNull()
  })

  it('r2 P2: the neutral word and a placeholder are never kept as a confirmed name', async () => {
    forgetMatrixModelNames()
    picker(ROOM, { ...cloudAgent, cloudChoiceFailed: true })
    expect(screen.getByRole('button', { name: 'Model: Atum' })).toBeTruthy()
    cleanup()

    picker(ROOM, { ...cloudAgent, cloudChoicePending: true })
    expect(screen.getByRole('button', { name: 'Model: Loading model…' })).toBeTruthy()
  })

  it('r3 P2: a synthesized destination default with no offer held never names the chip nor overwrites the last label', async () => {
    // Confirmed once: the agent ran GPT-6.1 Sol.
    picker(ROOM, { ...cloudAgent, cloudChoice: { offered: ['default', 'nhat-thuc'], current: 'nhat-thuc' } })
    expect(await screen.findByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    cleanup()

    // The offer read failed and the snapshot has no saved choice (`choices: []`): its `here` is the
    // recommendation. The warm account cache knows "GPT-6 Luna", but nothing confirms it runs.
    picker(ROOM, { ...cloudAgent, destinationDefault: 'nguyet-thuc' })
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /GPT-6 Luna/ })).toBeNull()
    cleanup()

    // The last confirmed label survived: the default was never kept over it.
    picker(ROOM, { ...cloudAgent, cloudChoicePending: true })
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    cleanup()

    // A SAVED destination choice is confirmed and names the chip.
    picker(ROOM, { ...cloudAgent, destinationDefault: 'nguyet-thuc', destinationDefaultConfirmed: true })
    expect(await screen.findByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
  })

  it('r3 P2: with nothing confirmed and no last label, an unsaved default reads neutral', () => {
    forgetMatrixModelNames()
    rememberMatrixModelNames([{ alias: 'nguyet-thuc', name: 'GPT-6 Luna' }])
    picker(ROOM, { ...cloudAgent, agentPrincipal: 'agent-fresh', destinationDefault: 'nguyet-thuc' })
    expect(screen.getByRole('button', { name: 'Model: Atum' })).toBeTruthy()
  })

  it('r2 P5: this agent’s own offer names the chip, not another agent’s older one', async () => {
    learnAgentModelNames('agent-blip', [{ alias: 'nguyet-thuc', name: 'GPT-6.2 Luna' }])
    learnAgentModelNames('agent-older', [{ alias: 'nguyet-thuc', name: 'GPT-6 Luna' }])

    picker(ROOM, { ...cloudAgent, cloudChoice: { offered: ['default'], current: 'default' } })
    expect(await screen.findByRole('button', { name: 'Model: GPT-6.2 Luna' })).toBeTruthy()
  })

  it('shows a loading word, never the everyday model, until the cloud offer answers', async () => {
    const view = picker(ROOM, { ...cloudAgent, cloudChoicePending: true })

    const chip = screen.getByRole('button', { name: 'Model: Loading model…' })
    expect(chip.textContent).toBe('Loading model…')
    expect(screen.queryByRole('button', { name: /GPT-6 Luna/ })).toBeNull()

    view.rerender(ROOM, { cloudChoicePending: false, cloudChoice: { offered: ['default', 'nhat-thuc'], current: 'nhat-thuc' } })
    expect(await screen.findByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
  })

  it('names the model the agent last showed while its offer is read again after a restart', async () => {
    picker(ROOM, { ...cloudAgent, cloudChoice: { offered: ['default', 'nhat-thuc'], current: 'nhat-thuc' } })
    expect(await screen.findByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    cleanup()

    picker(ROOM, { ...cloudAgent, cloudChoicePending: true })
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /GPT-6 Luna|Loading/ })).toBeNull()
  })

  it('loads while the agent’s Mac plan selection is still being read, then names what answers', async () => {
    let answer: (value: null) => void = () => undefined
    const readAgentPlans = vi.fn(() => new Promise<null>(resolve => (answer = resolve)))

    picker(ROOM, {
      ...cloudAgent,
      cloudChoice: { offered: ['default', 'nhat-thuc'], current: 'default' },
      bridge: { work: { readAgentPlans, selectRelay: vi.fn() } } as unknown as Partial<MatrixUiBridge>
    })

    // Until the plan read lands the chip names nothing (main's pulse, owner 2026-11-29).
    const chip = screen.getByRole('button', { name: 'Model' })
    expect(chip.querySelector('[data-matrix-model-loading]')).toBeTruthy()
    expect(chip.textContent).not.toMatch(/GPT-6 Luna/u)
    await act(async () => answer(null))
    expect(await screen.findByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
  })
})

describe('the T3-layout conversation model picker', () => {
  it('shows Atum’s line-up in the one provider card when nothing else is connected', async () => {
    picker(ROOM)
    const card = await open('Model: GPT-6 Luna')

    // Preserve user-visible identity, state and recovery behavior across connection changes.
    expect(card.querySelector('[data-matrix-model-menu]')).toBeNull()
    expect(card.querySelector('[data-matrix-model-panel]')).toBeTruthy()
    expect(rail(card, 'favorites')).toBeTruthy()
    expect(rail(card, 'atum')).toBeTruthy()
    expect(search(card)).toBeTruthy()
    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    expect(row(card, NGUYET_THUC_ROUTE).textContent).toMatch(/GPT-6 Luna.*Suggested · Good for everyday tasks/)
    expect(row(card, NHAT_THUC_ROUTE).textContent).toMatch(/GPT-6\.1 Sol.*Good for hard tasks/)
    expect(row(card, NHAT_THUC_ROUTE).textContent).not.toMatch(/20×/)
    // The retired flagship moniker has no row: the line-up lists only what the server serves.
    expect(rowIds(card)).not.toContain(THAI_CUC_ROUTE)
    expect(selected(card)).toHaveLength(1)
    expect(row(card, NGUYET_THUC_ROUTE).getAttribute('aria-selected')).toBe('true')
    // The chip says the model's name; the version lives in the card.
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' }).textContent).toBe('GPT-6 Luna')
  })

  it('says the provider card in Vietnamese', async () => {
    picker(ROOM, { locale: 'vi' })
    const card = await open('Mô hình: GPT-6 Luna')

    expect(search(card, 'Tìm mô hình…')).toBeTruthy()
    expect(row(card, NGUYET_THUC_ROUTE).textContent).toMatch(/Đề xuất · Phù hợp tác vụ hàng ngày/)
    expect(row(card, NHAT_THUC_ROUTE).textContent).toMatch(/Phù hợp với tác vụ khó khăn/)
    expect(row(card, NHAT_THUC_ROUTE).textContent).not.toMatch(/20×/)
    expect(card.textContent).not.toMatch(/Mô hình quyền năng nhất|Sắp có/)
  })

  it('keeps the rail and search, and shows each row’s shortcut beside it, once more than Atum is connected', async () => {
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() }
    })
    const card = await open('Model: GPT-5.6 Luna')

    await waitFor(() => expect(rows(card)).toHaveLength(3))
    expect(card.querySelector('[data-matrix-model-menu]')).toBeNull()
    expect(card.querySelector('[data-matrix-model-rail]')).toBeTruthy()
    expect(card.querySelector('[data-matrix-model-connect]')).toBeTruthy()
    expect(search(card)).toBeTruthy()
    expect(rows(card).map(each => each.querySelector('kbd')?.textContent)).toEqual(['⌘1', '⌘2', '⌘3'])
    // As in T3 Code, the shortcut sits on the row itself.

    const searchRegion = card.querySelector('[data-matrix-model-search]')!
    const list = card.querySelector('[data-matrix-model-list]')!
    expect(searchRegion.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps the composer picker open when async home data changes its model projection', async () => {
    const chooseHome = vi.fn(async () => ({ status: 'saved' as const }))
    const bridge = { agentHome: homeBridge(chooseHome) }

    const rendered = picker(ROOM, {
      agentPrincipal: '00000000-0000-4000-8000-bd7662a5eeb4',
      bridge,
      connected: CHATGPT,
      managed: false
    })

    const card = await open('Model: ChatGPT · GPT-5.6 Luna')

    rendered.rerender(ROOM, { home: macHome() })
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Model' })).toBe(card))
    await waitFor(() => expect(rowIds(card)).toContain(CHATGPT_ROUTE))

    fireEvent.click(rail(card, 'atum'))
    fireEvent.click(row(card, NHAT_THUC_ROUTE))
    await waitFor(() =>
      expect(chooseHome).toHaveBeenCalledWith(
        '00000000-0000-4000-8000-bd7662a5eeb4',
        expect.objectContaining({ model: 'nhat-thuc' })
      )
    )
    expect(screen.getByRole('dialog', { name: 'Model' })).toBe(card)
  })

  it('keeps Atum’s model description in the Work row subtitle', async () => {
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: true,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() },
      local: true
    })
    const card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rail(card, 'atum')).toBeTruthy())
    // It answers with its ChatGPT connection, so the card opens there, as the chip says.
    expect(rail(card, 'openai-codex').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(rail(card, 'atum'))
    expect(selected(card)).toHaveLength(0)
    const nhat = row(card, NHAT_THUC_ROUTE)
    const meta = nhat.querySelector<HTMLElement>('[data-model-row-subtitle]')!

    expect(nhat.textContent).toContain('GPT-6.1 Sol')
    expect(meta.textContent).toBe('Good for hard tasks')
    expect(meta.textContent).not.toMatch(/Atum|Cloud|Default/u)
  })

  it('filters the flat list from one provider rail item to another', async () => {
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() }
    })
    const card = await open('Model: GPT-5.6 Luna')

    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    expect(rail(card, 'openai-codex').getAttribute('aria-pressed')).toBe('true')
    expect(rowIds(card)).toEqual([CHATGPT_ROUTE, GPT6_ROUTE, SOL_ROUTE])

    fireEvent.click(rail(card, 'openrouter'))
    expect(rail(card, 'openrouter').getAttribute('aria-pressed')).toBe('true')
    expect(rowIds(card)).toEqual([OPENROUTER_ROUTE])
    expect(card.querySelector('[data-matrix-model-section-header]')).toBeNull()
  })

  it('persists favorites and shows them from the star rail', async () => {
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() }
    })
    let card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rows(card)).toHaveLength(3))

    fireEvent.click(favorite(card, GPT6_ROUTE))
    expect(favorites()).toEqual([GPT6_ROUTE])
    fireEvent.click(rail(card, 'favorites'))
    expect(rowIds(card)).toEqual([GPT6_ROUTE])
    expect(favorite(card, GPT6_ROUTE).getAttribute('aria-label')).toBe('Remove from favorites')

    cleanup()
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() }
    })
    card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rail(card, 'favorites')).toBeTruthy())
    fireEvent.click(rail(card, 'favorites'))
    expect(rowIds(card)).toEqual([GPT6_ROUTE])
  })

  it('names Atum’s models by the neutral word until an offer names them, never by a retired moniker', async () => {
    // A Mac agent has no offer read to wait for: an unknown name is "Atum", never an endless load.
    forgetMatrixModelNames()
    picker(ROOM)
    const card = await open('Model: Atum')

    expect(row(card, NGUYET_THUC_ROUTE).textContent).toMatch(/Atum.*Suggested · Good for everyday tasks/)
    expect(card.textContent).not.toMatch(/Nguy|Nhật|Thái|Thuc/)
  })

  it('searches across eligible families live', async () => {
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() }
    })
    const card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rows(card)).toHaveLength(3))

    fireEvent.change(search(card), { target: { value: 'sol' } })
    expect(rowIds(card)).toEqual([NHAT_THUC_ROUTE, SOL_ROUTE])
    fireEvent.change(search(card), { target: { value: 'khong co' } })
    expect(rows(card)).toHaveLength(0)
    expect(within(card).getByText('No matching models')).toBeTruthy()
    fireEvent.click(within(card).getByRole('button', { name: 'Clear search' }))
    expect(rows(card)).toHaveLength(3)
  })

  it('uses Command+1…9 to choose the corresponding visible row', async () => {
    const model = vi.fn(async () => ({ status: 'saved' as const }))
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge(model) }
    })
    const card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rows(card)).toHaveLength(3))

    fireEvent.keyDown(card, { key: '2', metaKey: true })
    expect(model).toHaveBeenCalledWith('agent-mac', expect.objectContaining({ model: 'gpt-6-luna' }))
    expect(await screen.findByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
    expect(selected(card)).toHaveLength(1)
    expect(row(card, GPT6_ROUTE).getAttribute('aria-selected')).toBe('true')
  })

  it('keeps a coming-soon shortcut inert', async () => {
    const command = vi.fn(async () => null)
    picker(ROOM, { bridge: { command } })
    const card = await open('Model: GPT-6 Luna')

    fireEvent.keyDown(card, { key: '3', metaKey: true })
    expect(command).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
  })

  it('puts Connect at the end of the rail and opens account subscriptions', async () => {
    const onAdvanced = vi.fn()
    const onSubscriptions = vi.fn()
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() },
      onAdvanced,
      onSubscriptions
    })
    const card = await open('Model: GPT-5.6 Luna')
    const connect = await waitFor(() => card.querySelector<HTMLButtonElement>('[data-matrix-model-connect]')!)

    expect(connect).toBeTruthy()
    fireEvent.click(connect)
    expect(onSubscriptions).toHaveBeenCalledOnce()
    expect(onAdvanced).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('lists Atum’s models for a Mac assistant on its own connection; one click switches back AND picks the model', async () => {
    const order: string[] = []

    const command = vi.fn(async (input: unknown) => {
      order.push(`setModel:${(input as { model?: string }).model}`)

      return { status: 'applied' as const }
    })

    let view: ReturnType<typeof picker> | undefined

    const useAtumModel = vi.fn(async () => {
      order.push('useAtumModel')
      // As main does: the assistant is back on Atum's AI, so its projection changes under the card.
      view!.rerender(ROOM, { managed: true, connected: undefined })

      return { state: 'ready' as const }
    })

    const onBackToAtum = vi.fn()

    view = picker(ROOM, { managed: false, connected: CHATGPT, bridge: { command, useAtumModel }, onBackToAtum })
    const card = await open('Model: ChatGPT · GPT-5.6 Luna')

    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    expect(within(card).queryByRole('button', { name: 'Switch back to Atum’s AI' })).toBeNull()
    expect(card.querySelector('[data-matrix-model-back-to-atum]')).toBeNull()
    expect(selected(card)).toHaveLength(0)

    fireEvent.click(row(card, NHAT_THUC_ROUTE))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'setModel', roomId: ROOM.id, model: 'nhat-thuc' }))
    // Both writes, in order: the provider switch, then the model.
    expect(order).toEqual(['useAtumModel', 'setModel:nhat-thuc'])
    expect(onBackToAtum).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    expect([...selected(card)].map(each => each.getAttribute('data-matrix-model-route'))).toEqual([NHAT_THUC_ROUTE])
  })

  it('says in place when another Mac assistant on its own connection cannot take an Atum model', async () => {
    const command = vi.fn(async () => {
      throw new Error('matrix_model_choice_unavailable')
    })

    const { fail } = picker(ROOM, { managed: false, connected: CHATGPT, bridge: { command } })
    const card = await open('Model: ChatGPT · GPT-5.6 Luna')
    await waitFor(() => expect(rail(card, 'atum')).toBeTruthy())
    fireEvent.click(rail(card, 'atum'))
    fireEvent.click(row(card, NGUYET_THUC_ROUTE))

    await waitFor(() =>
      expect(card.querySelector('[data-matrix-model-problem]')?.textContent).toBe(
        'Couldn’t choose this model for this assistant right now.'
      )
    )
    expect(fail).not.toHaveBeenCalled()
    // Nothing changed: the chip still names the connection.
    expect(screen.getByRole('button', { name: 'Model: ChatGPT · GPT-5.6 Luna' })).toBeTruthy()
  })

  it('puts a check on the saved row only, in every provider’s list', async () => {
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() }
    })
    const card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rows(card)).toHaveLength(3))

    const checked = () =>
      [...selected(card)].map(each => each.getAttribute('data-matrix-model-route'))

    expect(checked()).toEqual([CHATGPT_ROUTE])
    fireEvent.click(rail(card, 'atum'))
    expect(checked()).toEqual([])
    fireEvent.click(rail(card, 'favorites'))
    expect(checked()).toEqual([])
  })

  it('does not expose this Mac’s private providers while a legacy cloud agent answers in the cloud', async () => {
    const command = vi.fn(async () => ({ status: 'applied' as const }))
    picker(ROOM, {
      managed: true,
      cloud: true,
      local: true,
      here: 'cloud',
      cloudChoice: { offered: ['default', 'nhat-thuc'], current: 'default' },
      connected: CHATGPT,
      bridge: { command }
    })
    const card = await open('Model: GPT-6 Luna')

    // A plan this account never linked has no rail entry (the rail's Connect adds one), and nothing of this Mac is listed.
    expect(rail(card, 'openai-codex')).toBeNull()
    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    expect(selected(card)).toHaveLength(1)
    fireEvent.click(row(card, NHAT_THUC_ROUTE))
    expect(command).toHaveBeenCalledWith({ kind: 'setModel', roomId: ROOM.id, model: 'nhat-thuc' })
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
  })

  it('changes a cloud agent’s current-home model through agentHome, with one selection and a matching chip', async () => {
    const model = vi.fn(async () => ({ status: 'saved' as const }))
    const bridge = homeBridge(model)

    const view = picker(ROOM, {
      agentPrincipal: 'agent-luna',
      home: cloudHome(),
      managed: true,
      cloud: true,
      local: true,
      here: 'cloud',
      connected: CHATGPT,
      bridge: { agentHome: bridge }
    })

    const card = await open('Model: GPT-6 Luna')

    expect(rail(card, 'openai-codex')).toBeNull()
    expect(selected(card)).toHaveLength(1)
    fireEvent.click(row(card, NHAT_THUC_ROUTE))
    expect(model).toHaveBeenCalledWith('agent-luna', expect.objectContaining({ model: 'nhat-thuc' }))
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    expect(selected(card)).toHaveLength(1)
    expect(row(card, NHAT_THUC_ROUTE).getAttribute('aria-selected')).toBe('true')

    view.rerender(ROOM, { home: cloudHome(CLOUD_NHAT) })
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    expect(selected(card)).toHaveLength(1)
  })

  it('uses the same current-home contract for a Mac and never shows the cloud’s second selection', async () => {
    const model = vi.fn(async () => ({ status: 'saved' as const }))
    picker(ROOM, {
      agentPrincipal: 'agent-luna',
      home: macHome(),
      managed: true,
      cloud: true,
      local: true,
      here: 'this_mac',
      connected: CHATGPT,
      bridge: { agentHome: homeBridge(model) }
    })
    const card = await open('Model: GPT-5.6 Luna')

    expect(rail(card, 'atum')).toBeTruthy()
    expect(rail(card, 'openai-codex').getAttribute('aria-pressed')).toBe('true')
    expect(selected(card)).toHaveLength(1)
    fireEvent.click(rail(card, 'openrouter'))
    fireEvent.click(row(card, OPENROUTER_ROUTE))
    expect(model).toHaveBeenCalledWith('agent-luna', expect.objectContaining({ model: 'other/model' }))
    expect(screen.getByRole('button', { name: /^Model: Other Model( · .+)?$/u })).toBeTruthy()
    expect(selected(card)).toHaveLength(1)
  })

  it('rolls a refused current-home write back and offers one short retry line', async () => {
    const model = vi
      .fn<MatrixAgentHomeBridge['model']>()
      .mockResolvedValueOnce({ status: 'refused', reason: 'stale' })
      .mockResolvedValueOnce({ status: 'saved' })

    picker(ROOM, {
      agentPrincipal: 'agent-luna',
      home: cloudHome(),
      managed: true,
      cloud: true,
      here: 'cloud',
      bridge: { agentHome: homeBridge(model) }
    })
    const card = await open('Model: GPT-6 Luna')

    fireEvent.click(row(card, NHAT_THUC_ROUTE))
    expect((await within(card).findByRole('alert')).textContent).toContain('Couldn’t change the model. Try again')
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
    expect(selected(card)).toHaveLength(1)

    fireEvent.click(within(card).getByRole('button', { name: 'Try again' }))
    expect(model).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
  })

  it('keeps providers with the same model identity distinct in the rail', async () => {
    const same = 'same-model'
    const first = matrixModelRouteId('openai-codex', same)
    const second = matrixModelRouteId('openrouter', same)
    const firstOpt: MatrixAgentHomeModelOption = { ...HOME_GPT, model: same, modelLabel: 'Same Model' }
    const secondOpt: MatrixAgentHomeModelOption = { ...HOME_OPENROUTER, model: same, modelLabel: 'Same Model' }
    const model = vi.fn(async () => ({ status: 'saved' as const }))

    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome(firstOpt, [firstOpt, secondOpt]),
      managed: false,
      connected: { provider: 'openai-codex', model: same },
      bridge: { agentHome: homeBridge(model) }
    })
    const card = await open('Model: Same Model')
    await waitFor(() => expect(rail(card, 'openrouter')).toBeTruthy())

    expect(rowIds(card)).toEqual([first])
    fireEvent.click(rail(card, 'openrouter'))
    expect(rowIds(card)).toEqual([second])
    fireEvent.click(row(card, second))
    expect(model).toHaveBeenCalledWith('agent-mac', expect.objectContaining({ connectionRef: secondOpt.connectionRef, model: same }))
  })

  it('shows the current model’s thinking levels in a column beside the list and saves a new one', async () => {
    const { command } = picker(
      { ...ROOM, effort: 'high' },
      {
        managed: false,
        connected: CHATGPT
      }
    )

    const card = await open('Model: ChatGPT · GPT-5.6 Luna · High')

    const levels = await waitFor(() => within(card).getByRole('radiogroup', { name: /^Thinking: / }))
    const radios = within(levels).getAllByRole('radio')
    expect(radios.map(each => each.getAttribute('data-effort-level'))).toEqual(['Low', 'Medium', 'High'])
    expect(within(levels).getByRole('radio', { checked: true }).textContent).toContain('High')
    // The model's default carries its word when it is not the saved one.
    expect(within(levels).getByRole('radio', { name: /Medium/ }).textContent).toContain('Default')
    expect(card.querySelector('[data-matrix-model-search]')).toBeTruthy()

    fireEvent.click(within(levels).getByRole('radio', { name: /Low/ }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'setModel', roomId: ROOM.id, effort: 'low' }))
  })

  it('names the levels by the provider’s own words, as Work does, in every language', async () => {
    picker({ ...ROOM, effort: 'high' }, { managed: false, connected: CHATGPT, locale: 'vi' })
    const card = await open('Mô hình: ChatGPT · GPT-5.6 Luna · High')

    const levels = await waitFor(() => within(card).getByRole('radiogroup', { name: /^Mức suy nghĩ: / }))
    expect(
      within(levels)
        .getAllByRole('radio')
        .map(each => each.textContent?.replace(/Mặc định$/u, ''))
    ).toEqual(['Low', 'Medium', 'High'])
    expect(card.textContent ?? '').not.toMatch(/Nhanh|Cân bằng|Quick|Balanced|Thorough/u)
  })

  it('moves between the list and the thinking column with the arrow keys', async () => {
    picker(
      { ...ROOM, effort: 'high' },
      {
        agentPrincipal: 'agent-mac',
        home: macHome3({ ...HOME_GPT, effort: 'high' }),
        managed: false,
        connected: CHATGPT,
        bridge: { agentHome: homeBridge() }
      }
    )
    const card = await open('Model: GPT-5.6 Luna · High')
    await waitFor(() => expect(rows(card)).toHaveLength(3))

    // On the selected row, right goes straight to its levels: nothing is picked or written.
    row(card, CHATGPT_ROUTE).focus()
    fireEvent.keyDown(row(card, CHATGPT_ROUTE), { key: 'ArrowRight' })
    const high = card.querySelector<HTMLElement>('[data-effort-level="High"]')!
    expect(window.document.activeElement).toBe(high)

    fireEvent.keyDown(high, { key: 'ArrowUp' })
    expect(window.document.activeElement?.getAttribute('data-effort-level')).toBe('Medium')

    // Left returns to the Work combobox, which owns list navigation.
    fireEvent.keyDown(window.document.activeElement!, { key: 'ArrowLeft' })
    expect(window.document.activeElement).toBe(search(card))
  })

  it('right on another row picks it first, then moves to that model’s levels (T3’s right arrow)', async () => {
    const model = vi.fn(async () => ({ status: 'saved' as const }))
    const view = picker(
      { ...ROOM, effort: 'high' },
      {
        agentPrincipal: 'agent-mac',
        home: macHome3({ ...HOME_GPT, effort: 'high' }),
        managed: false,
        connected: CHATGPT,
        bridge: { agentHome: homeBridge(model) }
      }
    )
    const card = await open('Model: GPT-5.6 Luna · High')
    await waitFor(() => expect(rows(card)).toHaveLength(3))

    // Arrowing onto a row only highlights it: nothing is picked and the column keeps the selected model's levels.
    fireEvent.keyDown(search(card), { key: 'ArrowDown' })
    fireEvent.keyDown(search(card), { key: 'ArrowDown' })
    expect(model).not.toHaveBeenCalled()

    row(card, GPT6_ROUTE).focus()
    fireEvent.keyDown(row(card, GPT6_ROUTE), { key: 'ArrowRight' })
    await waitFor(() => expect(model).toHaveBeenCalledWith('agent-mac', expect.objectContaining({ model: 'gpt-6-luna' })))
    expect(model).toHaveBeenCalledTimes(1)
    // The column shows the picked model's levels at once, before sync confirms the pick.
    await waitFor(() =>
      expect(card.querySelector('[data-matrix-model-effort-model]')?.textContent).toBe('6 Luna')
    )
    // Sync confirms the pick; its levels unlock and take focus.
    view.rerender(undefined, { home: macHome3(HOME_GPT6) })
    await waitFor(() =>
      expect(window.document.activeElement?.closest('[data-matrix-model-effort-column]')).toBeTruthy()
    )
  })

  it('starts a search when the person types on the opened card', async () => {
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() }
    })
    const card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rows(card)).toHaveLength(3))

    card.focus()
    fireEvent.keyDown(card, { key: 's' })
    expect((search(card) as HTMLInputElement).value).toBe('s')
    expect(window.document.activeElement).toBe(search(card))
    expect(rowIds(card)).toEqual([NHAT_THUC_ROUTE, SOL_ROUTE])
  })

  it('keeps the current name and Connect affordance on an older build without a native catalog', async () => {
    picker(ROOM, { managed: false, connected: CHATGPT })
    const card = await open('Model: ChatGPT · GPT-5.6 Luna')

    // No native catalog: the chip keeps the connection's name, Atum's line-up stays choosable,
    // and Connect stays in the rail.
    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    expect(selected(card)).toHaveLength(0)
    expect(card.querySelector('[data-matrix-model-connect]')).toBeTruthy()
  })

  it('keeps naming an in-flight local pick after the card closes, never the previous model', async () => {
    // Owner 2026-11-27: closing the card retired the pick, so the chip flashed the previous model
    // until the projection caught up, although the write went through.
    const saved = deferred<{ status: 'saved' }>()
    const model = vi.fn(() => saved.promise)
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge(model) }
    })
    const card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rows(card)).toHaveLength(3))
    fireEvent.click(row(card, GPT6_ROUTE))
    fireEvent.keyDown(window.document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('button', { name: 'Model: GPT-5.6 Luna' })).toBeNull()

    await act(async () => saved.resolve({ status: 'saved' }))
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
    expect(readMatrixModelPickerPreferences(window.localStorage, ROOM.id).recent).toEqual([GPT6_ROUTE])
  })

  it('goes back to the running model when an in-flight local pick fails after the card closed', async () => {
    const saved = deferred<{ status: 'saved' }>()
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge(vi.fn(() => saved.promise)) }
    })
    const card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rows(card)).toHaveLength(3))
    fireEvent.click(row(card, GPT6_ROUTE))
    fireEvent.keyDown(window.document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await act(async () => saved.reject(new Error('matrix_model_route_failed')))
    expect(screen.getByRole('button', { name: 'Model: GPT-5.6 Luna' })).toBeTruthy()
  })

  it('starts each open on the current model’s rail and clears the old search', async () => {
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      bridge: { agentHome: homeBridge() }
    })
    let card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rows(card)).toHaveLength(3))
    fireEvent.click(rail(card, 'openrouter'))
    fireEvent.change(search(card), { target: { value: 'other' } })
    fireEvent.keyDown(window.document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    expect(rail(card, 'openai-codex').getAttribute('aria-pressed')).toBe('true')
    expect((search(card) as HTMLInputElement).value).toBe('')
    expect(rowIds(card)).toEqual([CHATGPT_ROUTE, GPT6_ROUTE, SOL_ROUTE])
  })

  it('reads favorites from the requested account scope instead of leaking another account', async () => {
    star(SOL_ROUTE)
    writeMatrixModelPickerPreferences(window.localStorage, 'account:b', {
      favorites: [GPT6_ROUTE],
      recent: []
    })
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome3(),
      managed: false,
      connected: CHATGPT,
      preferenceScope: 'account:b',
      bridge: { agentHome: homeBridge() }
    })
    const card = await open('Model: GPT-5.6 Luna')
    await waitFor(() => expect(rail(card, 'favorites')).toBeTruthy())
    fireEvent.click(rail(card, 'favorites'))
    expect(rowIds(card)).toEqual([GPT6_ROUTE])
  })
})

describe('the thinking column only where a level can be chosen', () => {
  it('saves the Atum conversation’s selected effort without a speed toggle', async () => {
    const { command } = picker(ROOM, { managed: true })
    const card = await open('Model: GPT-6 Luna')

    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    const column = within(card).getByRole('radiogroup', { name: 'Thinking: GPT-6 Luna' })
    fireEvent.click(within(column).getByRole('radio', { name: 'High' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'setModel', roomId: ROOM.id, effort: 'high' }))
    // No backend accepts a speed (fast/standard) choice yet, so there is no control for one.
    expect(within(card).queryByText(/^(Fast|Standard)$/u)).toBeNull()
  })

  it('keeps the managed card compact while the home advertises one level', async () => {
    picker(ROOM, {
      agentPrincipal: 'agent-luna',
      home: cloudHome(),
      managed: true,
      cloud: true,
      local: true,
      here: 'cloud',
      bridge: { agentHome: homeBridge() }
    })
    const card = await open('Model: GPT-6 Luna')

    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    expect(card.querySelector('[data-matrix-model-effort-column]')).toBeNull()
    expect(card.className).not.toContain('--mp-effort-w')
  })

  it('offers a placed home’s advertised levels and saves the new one through the placement path', async () => {
    const multi = { ...CLOUD_NGUYET, efforts: ['low', 'medium', 'high'] as const }
    const home = cloudHome(multi)
    home.placement!.destinations = home.placement!.destinations.map(destination => ({
      ...destination,
      models: destination.models.map(model => (model.model === 'nguyet-thuc' ? multi : model))
    }))
    const model = vi.fn(async () => ({ status: 'saved' as const }))
    picker(ROOM, {
      agentPrincipal: 'agent-luna',
      home,
      managed: true,
      cloud: true,
      local: true,
      here: 'cloud',
      bridge: { agentHome: homeBridge(model) }
    })
    const card = await open('Model: GPT-6 Luna')

    const column = card.querySelector('[data-matrix-model-effort-column]')!
    expect(
      [...column.querySelectorAll('[data-effort-level]')].map(each =>
        each.getAttribute('data-effort-level')
      )
    ).toEqual(['Low', 'Medium', 'High'])
    expect(card.className).toContain('--mp-effort-w')

    fireEvent.click(column.querySelector<HTMLElement>('[data-effort-level="High"]')!)
    await waitFor(() =>
      expect(model).toHaveBeenCalledWith(
        'agent-luna',
        expect.objectContaining({ model: 'nguyet-thuc', effort: 'high' })
      )
    )
  })
  it('r3 P4: the thinking column names the placed model by the agent’s own resolved name, never the raw placement label', async () => {
    // This agent's own last offer named GPT-6.2 Luna; main's placement label came from an older
    // account-wide name another agent's offer gave.
    learnAgentModelNames('agent-luna', [{ alias: 'nguyet-thuc', name: 'GPT-6.2 Luna' }])
    const multi = { ...CLOUD_NGUYET, modelLabel: 'GPT-6 Luna', efforts: ['low', 'medium', 'high'] as const }
    const home = cloudHome(multi)
    home.placement!.destinations = home.placement!.destinations.map(destination => ({
      ...destination,
      models: destination.models.map(model => (model.model === 'nguyet-thuc' ? multi : model))
    }))
    picker(ROOM, {
      agentPrincipal: 'agent-luna',
      home,
      managed: true,
      cloud: true,
      local: true,
      here: 'cloud',
      bridge: { agentHome: homeBridge(vi.fn(async () => ({ status: 'saved' as const }))) }
    })
    const card = await open('Model: GPT-6.2 Luna')

    expect(card.querySelector('[data-matrix-model-effort-model]')?.textContent).toBe('GPT-6.2 Luna')
    expect(card.textContent).not.toContain('GPT-6 Luna')
  })

  it('r3 P4: an older Mac’s moniker placement label never reaches the thinking column', async () => {
    forgetMatrixModelNames()
    const plan = { ...HOME_GPT, modelLabel: 'Nhật Thực 1.1', efforts: ['low', 'medium', 'high'] as const }
    const home = macHome(plan)
    home.placement!.destinations = home.placement!.destinations.map(destination => ({
      ...destination,
      models: destination.models.map(model => (model.connectionRef === plan.connectionRef ? plan : model))
    }))
    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home,
      managed: true,
      local: true,
      here: 'this_mac',
      bridge: { agentHome: homeBridge(vi.fn(async () => ({ status: 'saved' as const }))) }
    })
    const chip = await screen.findByRole('button', { name: /^Model/ })
    fireEvent.click(chip)
    const card = await screen.findByRole('dialog')

    expect(card.querySelector('[data-matrix-model-effort-model]')?.textContent).toBe('5.6 Luna')
    expect(screen.queryByText(/Nhật Thực/u)).toBeNull()
  })

  it('clears a refused home effort and waits for the saved effort projection independently of conversation effort', async () => {
    const multi = { ...CLOUD_NGUYET, efforts: ['low', 'medium', 'high'] as const }
    const home = cloudHome(multi)
    home.placement!.destinations = home.placement!.destinations.map(destination => ({
      ...destination, models: destination.models.map(option => option.model === multi.model ? multi : option)
    }))

    const model = vi.fn().mockResolvedValueOnce({ status: 'refused', reason: 'connection_unavailable' })
      .mockResolvedValue({ status: 'saved' })

    const view = picker(ROOM, {
      agentPrincipal: 'agent-luna', home, managed: true, cloud: true, local: true, here: 'cloud',
      cloudChoice: { offered: ['nguyet-thuc'], current: 'nguyet-thuc', effort: 'low',
        models: [{ alias: 'nguyet-thuc', efforts: ['low', 'high'] }] },
      bridge: { agentHome: homeBridge(model) }
    })

    const card = await open('Model: GPT-6 Luna')
    const high = () => card.querySelector<HTMLButtonElement>('[data-effort-level="High"]')!
    fireEvent.click(high())
    await waitFor(() => expect(view.fail).toHaveBeenCalledOnce())
    expect(high().disabled).toBe(false)
    fireEvent.click(high())
    await waitFor(() => expect(model).toHaveBeenCalledTimes(2))
    expect(high().disabled).toBe(true)
    expect(view.command).not.toHaveBeenCalled()

    const refreshedHome = ownerHomeViewFor(cloudHome(multi), {
      snapshot: ownerSnapshotFixture as Parameters<typeof ownerHomeViewFor>[1]['snapshot'], catalogs: {}
    }, null, null, { source: 'atum', model: multi.model, effort: 'high' }, [
      { alias: multi.model, efforts: multi.efforts, defaultEffort: 'medium', eligible: true }
    ])

    view.rerender(ROOM, { home: refreshedHome })
    await waitFor(() => expect(high().disabled).toBe(false))
    expect(high().getAttribute('aria-checked')).toBe('true')
  })

})

describe('account subscriptions in the model picker', () => {
  interface SubscriptionState {
    chatgpt?: string[] | false
    opencode?: string[] | false
    /** A saved ChatGPT sign-in that stopped working. */
    chatgptSignedOut?: boolean
  }

  const subscriptionsBridge = ({ chatgpt = false, opencode = false, chatgptSignedOut = false }: SubscriptionState) => {
    const providers = [
      chatgptSignedOut
        ? { id: 'openai-codex' as const, connected: false, needsSignIn: true }
        : chatgpt
        ? {
            id: 'openai-codex' as const,
            connected: true,
            models: chatgpt,
            ...(chatgpt.length === 1 && chatgpt[0] === 'gpt-6-sol' ? { modelDetails: [
              { id: 'gpt-6-sol', displayName: 'GPT-6 Sol', efforts: ['low', 'medium', 'high'] as const, defaultEffort: 'medium' as const }
            ] } : {}),
            relay: { state: 'enabled' as const, thisMac: true, revision: 1 }
          }
        : { id: 'openai-codex' as const, connected: false },
      opencode
        ? { id: 'opencode-go' as const, connected: true, models: opencode }
        : { id: 'opencode-go' as const, connected: false }
    ]

    return {
      catalog: vi.fn(async () => ({ destination: 'this_mac' as const, providers })),
      status: vi.fn(async () => ({
        scope: 'account' as const,
        providers
      })),
      startChatGpt: vi.fn(async () => ({
        status: 'pending' as const,
        session: 'opaque-session',
        provider: 'openai-codex' as const,
        userCode: 'CODE-123',
        url: 'https://auth.openai.com/codex/device',
        expiresIn: 900,
        pollInterval: 3600
      })),
      pollChatGpt: vi.fn(async () => ({ status: 'pending' as const })),
      cancelChatGpt: vi.fn(async () => undefined),
      disconnectChatGpt: vi.fn(async () => undefined),
      connectOpenCode: vi.fn(async () => ({ status: 'applied' as const })),
      disconnectOpenCode: vi.fn(async () => undefined)
    }
  }

  it('separates providers: Atum’s models first, each plan under its own rail icon, ⌘ numbers per list', async () => {
    const subscriptions = subscriptionsBridge({
      chatgpt: ['gpt-5.6-luna', 'gpt-6-sol'],
      opencode: ['kimi-k3', 'glm-5.3', 'minimax-m3']
    })

    const model = vi.fn(async () => ({ status: 'saved' as const }))
    const openCodeOption = (id: string, label: string): MatrixAgentHomeModelOption => ({
      connectionRef: `opencode_go:${id}`,
      source: 'opencode_go',
      providerLabel: 'OpenCode Go',
      model: id,
      modelLabel: label,
      effort: 'medium',
      efforts: ['medium'],
      available: true
    })

    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome(CLOUD_NGUYET, [
        CLOUD_NGUYET,
        CLOUD_NHAT,
        HOME_GPT,
        HOME_SOL,
        openCodeOption('kimi-k3', 'Kimi K3'),
        openCodeOption('glm-5.3', 'GLM-5.3'),
        openCodeOption('minimax-m3', 'MiniMax M3')
      ]),
      bridge: { agentHome: homeBridge(model), subscriptions },
      local: true,
      managed: true
    })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'opencode-go')).toBeTruthy())

    // The card opens on the provider of the model that answers now, and shows only its models.
    expect(rail(card, 'atum').getAttribute('aria-pressed')).toBe('true')
    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    expect(card.querySelector('[data-matrix-model-group]')).toBeNull()

    const chatGptRail = rail(card, 'openai-codex')
    const openCodeRail = rail(card, 'opencode-go')
    expect(chatGptRail.getAttribute('aria-label')).toBe('ChatGPT')
    expect(openCodeRail.getAttribute('aria-label')).toBe('OpenCode Go')
    expect(signedOut(chatGptRail)).toBe(false)

    fireEvent.click(chatGptRail)
    expect(rowIds(card)).toEqual([CHATGPT_ROUTE, SOL_ROUTE])
    expect(rows(card).map(each => each.querySelector('kbd')?.textContent)).toEqual(['⌘1', '⌘2'])
    expect(row(card, CHATGPT_ROUTE).textContent).toMatch(/^5\.6 Luna/u)
    expect(row(card, SOL_ROUTE).textContent).toMatch(/^6 Sol/u)
    expect(within(card).queryByText('Plan')).toBeNull()

    fireEvent.click(openCodeRail)
    expect(rowIds(card)).toEqual([KIMI_ROUTE, GLM_ROUTE, MINIMAX_ROUTE])
    expect(row(card, KIMI_ROUTE).textContent).toContain('Kimi K3')
    expect(row(card, MINIMAX_ROUTE).textContent).toContain('MiniMax M3')

    fireEvent.click(chatGptRail)
    fireEvent.keyDown(card, { key: '1', metaKey: true })
    await waitFor(() => expect(model).toHaveBeenCalledWith('agent-mac', expect.objectContaining({ model: 'gpt-5.6-luna' })))
  })

  it('lists a connected ChatGPT plan under its own rail icon, with no rows at the foot of any list', async () => {
    const subscriptions = subscriptionsBridge({ chatgpt: ['gpt-5.6-luna'], opencode: false })
    const onSubscriptions = vi.fn()

    picker(ROOM, { bridge: { subscriptions }, local: true, managed: true, onSubscriptions })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())

    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    // OpenCode Go was never linked: no rail entry; connecting goes through the rail's Connect.
    expect(rail(card, 'opencode-go')).toBeFalsy()
    fireEvent.click(rail(card, 'openai-codex'))
    expect(rowIds(card)).toEqual([CHATGPT_ROUTE])
    expect(card.querySelector('[data-matrix-model-list] [data-matrix-model-connect]')).toBeNull()
    expect(within(card).queryByText(/Use your ChatGPT|Connect OpenCode|Open ChatGPT in Settings|Reconnect/)).toBeNull()
  })

  it('stars models across providers, keeps each row’s provider mark in Favorites, and searches across providers', async () => {
    const subscriptions = subscriptionsBridge({ chatgpt: ['gpt-5.6-luna', 'gpt-6-sol'] })
    const model = vi.fn(async () => ({ status: 'saved' as const }))

    picker(ROOM, {
      agentPrincipal: 'agent-mac',
      home: macHome(CLOUD_NGUYET, [CLOUD_NGUYET, CLOUD_NHAT, HOME_GPT, HOME_SOL]),
      bridge: { agentHome: homeBridge(model), subscriptions },
      local: true,
      managed: true,
      onSubscriptions: vi.fn()
    })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())

    fireEvent.click(favorite(card, NHAT_THUC_ROUTE))
    fireEvent.click(rail(card, 'openai-codex'))
    fireEvent.click(favorite(card, SOL_ROUTE))
    expect(favorites()).toEqual([SOL_ROUTE, NHAT_THUC_ROUTE])

    fireEvent.click(rail(card, 'favorites'))
    // Atum's own stars lead, as in every list; each row keeps its provider's mark.
    expect(rowIds(card)).toEqual([NHAT_THUC_ROUTE, SOL_ROUTE])
    expect(row(card, SOL_ROUTE).querySelector('svg')).toBeTruthy()
    expect(row(card, NHAT_THUC_ROUTE).querySelector('[data-model-row-subtitle]')).toBeTruthy()

    // Search reaches all eligible models from Favorites or another provider.
    fireEvent.change(search(card), { target: { value: 'gpt-5.6-luna' } })
    expect(rowIds(card)).toEqual([CHATGPT_ROUTE])
    fireEvent.change(search(card), { target: { value: '' } })
    fireEvent.click(rail(card, 'openai-codex'))
    fireEvent.change(search(card), { target: { value: 'sol' } })
    expect(rowIds(card)).toEqual([NHAT_THUC_ROUTE, SOL_ROUTE])
    fireEvent.change(search(card), { target: { value: 'Nhật' } })
    expect(rowIds(card)).toEqual([NHAT_THUC_ROUTE])

    fireEvent.change(search(card), { target: { value: '' } })
    fireEvent.click(row(card, SOL_ROUTE))
    await waitFor(() => expect(model).toHaveBeenCalledWith('agent-mac', expect.objectContaining({ model: 'gpt-6-sol' })))
  })

  it('says in ChatGPT’s own tab that it needs a new sign-in, with the one click that does it', async () => {
    const subscriptions = subscriptionsBridge({ chatgptSignedOut: true })
    const onSubscriptions = vi.fn()

    picker(ROOM, { bridge: { subscriptions }, local: true, managed: true, onSubscriptions })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())

    // Atum's own models stay choosable, and Atum's list carries no ChatGPT note.
    expect(disabledRow(row(card, NHAT_THUC_ROUTE))).toBe(false)
    expect(card.querySelector('[data-matrix-model-note]')).toBeNull()
    expect(signedOut(rail(card, 'openai-codex'))).toBe(true)

    fireEvent.click(rail(card, 'openai-codex'))
    const state = card.querySelector<HTMLElement>('[data-matrix-model-provider-state="needs_sign_in"]')!
    expect(state.textContent).toContain('ChatGPT needs you to sign in again')
    fireEvent.click(within(state).getByRole('button', { name: 'Sign in again with ChatGPT' }))
    expect($accountConnect.get()).toEqual({
      plan: 'codex', mode: 'connect', reconnect: true, origin: { returnTo: { pane: null }, workBefore: false }
    })
    $accountConnect.set(null)
    await open('Model: GPT-6 Luna')

    // The rail's Connect still opens the service chooser in place; ChatGPT there opens the one account connect sheet, never a device code.
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-matrix-model-rail] [data-matrix-model-connect]')!)
    const chooser = await screen.findByRole('dialog', { name: 'Subscriptions' })
    fireEvent.click(chooser.querySelector<HTMLButtonElement>('[data-matrix-subscription-choice="codex"]')!)
    // A screen, not a Settings section: the opener's origin says Back returns to it (S3).
    expect($accountConnect.get()).toEqual({ plan: 'codex', mode: 'connect', origin: { returnTo: { pane: null }, workBefore: false } })
    expect(subscriptions.startChatGpt).not.toHaveBeenCalled()
    expect(onSubscriptions).not.toHaveBeenCalled()
  })

  it('shows no rail entry or row for a plan never linked; the rail’s Connect opens the chooser for every service', async () => {
    const subscriptions = subscriptionsBridge({})
    const onSubscriptions = vi.fn()

    picker(ROOM, { bridge: { subscriptions }, local: true, managed: true, onSubscriptions })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(subscriptions.catalog).toHaveBeenCalled())

    expect(rail(card, 'openai-codex')).toBeFalsy()
    expect(rail(card, 'opencode-go')).toBeFalsy()
    expect(card.querySelector('[data-matrix-model-list] [data-matrix-model-connect]')).toBeNull()
    expect(within(card).queryByText(/Use your ChatGPT|Connect OpenCode|Use your ChatGPT or OpenCode plan/)).toBeNull()

    fireEvent.click(card.querySelector<HTMLButtonElement>('[data-matrix-model-rail] [data-matrix-model-connect]')!)
    const chooser = within(await screen.findByRole('dialog', { name: 'Subscriptions' }))

    for (const name of [/ChatGPT/, /Claude/, /Antigravity/, /OpenCode Go/]) {
      expect(chooser.getByRole('button', { name })).toBeTruthy()
    }

    fireEvent.click(chooser.getByRole('button', { name: /OpenCode Go/ }))
    expect(await screen.findByLabelText('OpenCode Go key')).toBeTruthy()
    expect(subscriptions.startChatGpt).not.toHaveBeenCalled()
    expect(onSubscriptions).not.toHaveBeenCalled()
  })

  it('enables the selected relay Mac’s ChatGPT models for a cloud-hosted agent', async () => {
    const subscriptions = subscriptionsBridge({ chatgpt: ['gpt-5.6-luna'], opencode: false })
    picker(ROOM, { bridge: { subscriptions }, cloud: true, local: true, managed: true })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    fireEvent.click(rail(card, 'openai-codex'))

    expect(card.querySelector('[data-matrix-model-reason]')).toBeNull()
    expect(card.querySelector('[data-matrix-model-connect-kind="settings"]')).toBeNull()
    expect(card.querySelector('[data-matrix-model-list] [data-matrix-model-connect]')).toBeNull()

    const chatgpt = row(card, CHATGPT_ROUTE)
    expect(disabledRow(chatgpt)).toBe(false)
    // The logo names the provider, so the row is the model's name alone (the provider stays in its
    // accessible name).
    expect(chatgpt.textContent).toMatch(/^5\.6 Luna/u)
    expect(chatgpt.querySelector('.sr-only')?.textContent).toContain('ChatGPT')
    expect(rows(card).some(each => each.textContent?.includes('OpenCode Go'))).toBe(false)
  })

  it.each([true, false])('offers the Free cloud pick only when the agent is eligible (%s)', async eligible => {
    const agentPrincipal = '00000000-0000-4000-8000-bd7662a5eeb4'
    const model = 'nvidia/nemotron-3-ultra-550b-a55b:free'
    const connectAtumFree = vi.fn(async () => true)
    const writeSubscription = vi.fn(async () => ({ status: 'saved' as const }))

    const subscriptions = {
      ...subscriptionsBridge({}),
      connectAtumFree,
      status: vi.fn(async () => ({
        scope: 'account' as const,
        providers: [],
        atumFree: {
          state: 'disconnected' as const,
          eligibleAgents: eligible ? [agentPrincipal] : [],
          models: [{ id: model, displayName: 'Nemotron Ultra', efforts: [], defaultEffort: 'medium' as const }]
        }
      }))
    }

    picker(ROOM, { agentPrincipal, cloud: true, managed: true, bridge: {
      subscriptions,
      modelDestinations: {
        read: vi.fn(async () => undefined),
        write: vi.fn(async () => ({ status: 'saved' as const })),
        writeSubscription,
        cap: vi.fn(async () => ({ status: 'saved' as const }))
      }
    } })
    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'atum-free')).toBeTruthy())
    fireEvent.click(rail(card, 'atum-free'))
    const option = row(card, matrixModelRouteId('atum-free', model))
    expect(disabledRow(option)).toBe(!eligible)

    if (eligible) {
      fireEvent.click(option)
      fireEvent.click(within(card).getByRole('button', { name: 'Connect OpenRouter' }))
      await waitFor(() => expect(writeSubscription).toHaveBeenCalledWith(agentPrincipal, 'openrouter_free', model, 'medium'))
    } else {
      expect(option.textContent).toContain('Atum Free works only on accounts without Google connected.')
      expect(connectAtumFree).not.toHaveBeenCalled()
    }
  })

  it('writes a cloud agent’s ChatGPT pick from ChatGPT’s own list', async () => {
    const subscriptions = subscriptionsBridge({ chatgpt: ['gpt-5.6-luna'] })
    const writeSubscription = vi.fn(async () => ({ status: 'saved' as const }))
    const agentPrincipal = '00000000-0000-4000-8000-bd7662a5eeb4'

    picker(ROOM, {
      agentPrincipal,
      bridge: {
        subscriptions,
        modelDestinations: {
          read: vi.fn(async () => undefined),
          write: vi.fn(async () => ({ status: 'saved' as const })),
          writeSubscription,
          cap: vi.fn(async () => ({ status: 'saved' as const }))
        }
      },
      cloud: true,
      local: true,
      managed: true
    })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    fireEvent.click(rail(card, 'openai-codex'))

    fireEvent.click(row(card, CHATGPT_ROUTE))
    await waitFor(() =>
      expect(writeSubscription).toHaveBeenCalledWith(agentPrincipal, 'chatgpt_plan', 'gpt-5.6-luna', 'medium')
    )
  })

  it('keeps ChatGPT’s rail and models after a ChatGPT pick, checks it, then writes and shows an Atum pick (owner 11-08)', async () => {
    const subscriptions = subscriptionsBridge({ chatgpt: ['gpt-5.6-luna', 'gpt-6-sol'] })
    const writeSubscription = vi.fn(async () => ({ status: 'saved' as const }))
    const command = vi.fn(async () => ({ status: 'applied' as const }))
    const agentPrincipal = '00000000-0000-4000-8000-bd7662a5eeb4'

    const bridge = {
      command,
      subscriptions,
      modelDestinations: {
        read: vi.fn(async () => undefined),
        write: vi.fn(async () => ({ status: 'saved' as const })),
        writeSubscription,
        cap: vi.fn(async () => ({ status: 'saved' as const }))
      }
    }

    const atumOnly: MatrixCloudModelChoiceView = { offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nguyet-thuc' }

    const view = picker(ROOM, { agentPrincipal, bridge, cloud: true, cloudChoice: atumOnly, local: true, managed: true })

    let card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    fireEvent.click(rail(card, 'openai-codex'))
    fireEvent.click(row(card, SOL_ROUTE))
    await waitFor(() => expect(writeSubscription).toHaveBeenCalledWith(agentPrincipal, 'chatgpt_plan', 'gpt-6-sol', 'medium'))

    // The snapshot now says ChatGPT · GPT-6 Sol is the saved cloud choice; the 1.1 row still
    // carries Atum's alias underneath, which is NOT a saved Atum choice.
    const chatgptSaved: MatrixCloudModelChoiceView = {
      ...atumOnly,
      subscription: { source: 'chatgpt_plan', model: 'gpt-6-sol', effort: 'medium', displayName: 'GPT-6 Sol' },
      subscriptionState: 'connected'
    }

    view.rerender(ROOM, { cloudChoice: chatgptSaved })

    // Rail and list stay; the chosen model is checked; nothing says "no models".
    await waitFor(() => expect(rowIds(card)).toEqual([CHATGPT_ROUTE, SOL_ROUTE]))
    expect(rail(card, 'openai-codex').getAttribute('aria-pressed')).toBe('true')
    expect(row(card, SOL_ROUTE).getAttribute('aria-selected')).toBe('true')
    expect(within(card).queryByText(/No models are available/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Sol' })).toBeTruthy()

    // Back to GPT-6 Luna: the click writes even though the 1.1 alias already says nguyet-thuc.
    fireEvent.click(rail(card, 'atum'))
    expect(row(card, NGUYET_THUC_ROUTE).getAttribute('aria-selected')).not.toBe('true')
    fireEvent.click(row(card, NGUYET_THUC_ROUTE))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'setModel', roomId: ROOM.id, model: 'nguyet-thuc' }))

    // The label and the check flip at once and agree.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy())
    expect(row(card, NGUYET_THUC_ROUTE).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(rail(card, 'openai-codex'))
    expect(row(card, SOL_ROUTE).getAttribute('aria-selected')).not.toBe('true')

    // The snapshot catches up (plan choice gone): still GPT-6 Luna, still one check.
    view.rerender(ROOM, { cloudChoice: atumOnly })
    card = screen.getByRole('dialog', { name: 'Model' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy())
    expect(selected(card).length).toBeLessThanOrEqual(1)
  })

  it('takes an assistant on this Mac from its ChatGPT connection back to an Atum model in one click', async () => {
    const order: string[] = []

    const command = vi.fn(async (input: unknown) => {
      order.push(`command:${(input as { model?: string }).model}`)

      return { status: 'applied' as const }
    })

    const useAtumModel = vi.fn(async () => {
      order.push('useAtumModel')

      return { state: 'ready' as const }
    })

    picker(ROOM, {
      bridge: { command, useAtumModel },
      connected: CHATGPT,
      local: true,
      managed: true,
      onBackToAtum: vi.fn()
    })

    const card = await open('Model: ChatGPT · GPT-5.6 Luna')
    await waitFor(() => expect(rail(card, 'atum')).toBeTruthy())
    fireEvent.click(rail(card, 'atum'))
    // The chip says ChatGPT, so no Atum row is checked.
    expect(selected(card)).toHaveLength(0)

    fireEvent.click(row(card, NHAT_THUC_ROUTE))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'setModel', roomId: ROOM.id, model: 'nhat-thuc' }))
    expect(order).toEqual(['useAtumModel', 'command:nhat-thuc'])

    // Label and check agree at once.
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    expect(row(card, NHAT_THUC_ROUTE).getAttribute('aria-selected')).toBe('true')
  })

  it('is a no-op only when the clicked Atum model is the SAVED cloud choice', async () => {
    const command = vi.fn(async () => ({ status: 'applied' as const }))

    picker(ROOM, {
      bridge: { command },
      cloud: true,
      cloudChoice: { offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nguyet-thuc' },
      managed: true
    })

    const card = await open('Model: GPT-6 Luna')
    fireEvent.click(row(card, NGUYET_THUC_ROUTE))
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'setModel' }))

    fireEvent.click(row(card, NHAT_THUC_ROUTE))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'setModel', roomId: ROOM.id, model: 'nhat-thuc' }))
  })

  it('shows a cloud agent the this-Mac ChatGPT models greyed with one line (D6), and nothing else in that list', async () => {
    const subscriptions = {
      ...subscriptionsBridge({}),
      status: vi.fn(async () => ({
        scope: 'account' as const,
        providers: [
          {
            id: 'openai-codex' as const,
            connected: true,
            localConnected: true,
            models: ['gpt-5.6-luna', 'gpt-6-sol'],
            relay: { state: 'disabled' as const, thisMac: false, revision: 2 }
          },
          { id: 'opencode-go' as const, connected: false }
        ]
      }))
    }

    const onSubscriptions = vi.fn()

    picker(ROOM, { bridge: { subscriptions }, cloud: true, local: true, managed: true, onSubscriptions })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())

    // Opens on Atum, the provider that answers now; ChatGPT's entry is quiet until it is ready.
    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    expect(signedOut(rail(card, 'openai-codex'))).toBe(true)

    fireEvent.click(rail(card, 'openai-codex'))
    expect(rowIds(card)).toEqual([CHATGPT_ROUTE, SOL_ROUTE])

    for (const id of [CHATGPT_ROUTE, SOL_ROUTE]) {
      expect(disabledRow(row(card, id))).toBe(true)
      expect(favorite(card, id).disabled).toBe(true)
    }

    // One line for the list, not one per row; no Work on this Mac, so no action beside it.
    expect(within(card).getAllByText('Your plan works in Work on your Mac')).toHaveLength(1)
    expect(card.querySelector('[data-matrix-model-note-action]')).toBeNull()

    expect(card.querySelector('[data-matrix-model-list] [data-matrix-model-connect]')).toBeNull()
    expect(within(card).queryByText(/Open ChatGPT in Settings|Use your ChatGPT/)).toBeNull()
    expect(subscriptions.startChatGpt).not.toHaveBeenCalled()
  })

  it('hides API-key rows for a cloud assistant while the dormant picker still lists them with the switch off', async () => {
    const options: PickerOptions = {
      agentPrincipal: '00000000-0000-4000-8000-bd7662a5eeb4',
      bridge: { agentHome: homeBridge() },
      cloud: true,
      home: cloudHome(HOME_OPENROUTER),
      managed: true
    }

    picker(ROOM, options)
    let card = await open(/Model:/)
    expect(card.querySelector(`[data-matrix-model-route="${OPENROUTER_ROUTE}"]`)).toBeNull()
    expect(card.querySelector('[data-model-picker-provider="openrouter"]')).toBeNull()

    cleanup()
    picker(ROOM, { ...options, cloudOnly: false })
    card = await open(/Model:/)
    expect(row(card, OPENROUTER_ROUTE)).toBeTruthy()
  })

  it('lists unavailable account plans without a loading suffix when no relay can read them', async () => {
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    picker(ROOM, { cloud: true, here: 'cloud', local: true, managed: true, cloudChoice: { offered: ['default'], current: 'default' } })
    const card = await open('Model: GPT-6 Luna')

    // Favorites, then Atum, then the connected plans; a plan never linked (Antigravity) has no rail entry.
    const items = [...card.querySelectorAll('[data-model-picker-provider]')].map(item => item.getAttribute('data-model-picker-provider'))
    expect(items.slice(0, 2)).toEqual(['favorites', 'atum'])
    expect(items).toContain('claude-plan')
    expect(items).not.toContain('antigravity')

    fireEvent.click(rail(card, 'claude-plan'))
    const claude = row(card, 'claude-plan:claude-sonnet-5-5')
    expect(disabledRow(claude)).toBe(true)
    expect(card.textContent).toContain('Couldn’t reach this assistant’s connections.')
    expect(card.textContent).not.toContain('Loading models…')
    expect(card.textContent).not.toContain('Works in Work for now')

    // No price, limit, relay or Mac text in the picker.
    expect(card.textContent ?? '').not.toMatch(/relay|offline|Protons|% used/iu)
  })

  it('keeps a linked plan that needs a new sign-in in the rail, hollow, and Atum’s entry carries no badge', async () => {
    $accountConnections.set({
      ...ACCOUNT_CONNECTIONS_FIXTURE,
      connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(each =>
        each.id === 'antigravity' ? { ...each, status: 'needs_attention' as const } : each
      )
    })
    picker(ROOM, {
      cloud: true,
      here: 'cloud',
      local: true,
      managed: true,
      cloudChoice: { offered: ['default'], current: 'default' }
    })
    const card = await open('Model: GPT-6 Luna')

    expect(signedOut(rail(card, 'antigravity'))).toBe(true)
    // Atum draws its own mark: no initials beside it, as Work's rail after T3's badge fix.
    expect(rail(card, 'atum').textContent).toBe('')
  })

  it('keeps the plan this assistant is set to in the rail after the account unlinks it', async () => {
    const unlinked = {
      ...ACCOUNT_CONNECTIONS_FIXTURE,
      connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(each =>
        each.id === 'codex' ? { ...each, status: 'not_connected' as const, devices: [] } : each
      )
    }

    $accountConnections.set(unlinked)
    picker(ROOM, {
      cloud: true,
      here: 'cloud',
      local: true,
      managed: true,
      cloudChoice: {
        offered: ['default'],
        current: 'default',
        subscription: { source: 'chatgpt_plan', model: 'gpt-6', effort: 'medium', displayName: 'GPT-6' }
      }
    })
    const card = await open(/Model:/)

    expect(rail(card, 'openai-codex')).toBeTruthy()
    expect(rail(card, 'antigravity')).toBeNull()
  })

  const nativePlanAgent = '00000000-0000-4000-8000-bd7662a5eeb4'

  it('refreshes a closed picker on focus after another Mac saves a plan model', async () => {
    let revision = 5
    let selection = { provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-astra' }

    const deviceServices = vi.fn<typeof fetch>(async (_url, init) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
        return new Response(null, { status: 404 })
      }

      const request = JSON.parse(String(init?.body))

      if (request.operation === 'work_selection_read' && request.agentPrincipal === nativePlanAgent) {
        return Response.json({ revision, selection })
      }

      if (request.operation === 'work_selection_set' && request.agentPrincipal === nativePlanAgent) {
        if (request.expectedRevision !== revision) {return new Response(null, { status: 409 })}

        selection = request.selection
        revision += 1

        return Response.json({ ...selection, revision })
      }

      return new Response(null, { status: 404 })
    })

    const mac = () => createOwnerRelay(async () => ({
      published: true,
      plans: {
        codex: { state: 'connected', models: [
          { id: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra' },
          { id: 'gpt-6.2-sol', displayName: 'GPT-6.2 Sol' }
        ] }
      }
    }), () => ({ endpoint: 'https://example.test/device-services', bearer: async () => 'fixture', fetch: deviceServices }))

    const macA = mac()
    const macB = mac()
    picker(ROOM, {
      cloud: true, here: 'cloud', agentPrincipal: nativePlanAgent, preferenceScope: 'device-b',
      cloudChoice: { offered: ['default'], current: 'default' },
      bridge: { work: { readAgentPlans: macB.readPlans, selectRelay: macB.select } as NonNullable<MatrixUiBridge['work']> }
    })

    await screen.findByRole('button', { name: 'Model: GPT-6.2 Astra' })
    await expect(macA.select(nativePlanAgent, 'gpt-6.2-sol')).resolves.toMatchObject({ model: 'gpt-6.2-sol', revision: 6 })
    expect(screen.getByRole('button', { name: 'Model: GPT-6.2 Astra' })).toBeTruthy()

    // While cache is fresh, focus does not spam redundant re-fetches; once invalidated/stale, focus catches the remote save.
    invalidateAgentPlansFreshness()
    fireEvent.focus(window)

    expect(await screen.findByRole('button', { name: 'Model: GPT-6.2 Sol' })).toBeTruthy()
  })

  it.each([
    [false, 'connected', 'Plan unavailable. Connect this Mac to Atum Work.'],
    [true, 'disconnected', 'Not connected on any of your Macs']
  ] as const)('disables a plan when publication is %s and Codex is %s', async (published, state, note) => {
    const selectRelay = vi.fn()
    picker(ROOM, {
      cloud: true, here: 'cloud', agentPrincipal: nativePlanAgent,
      cloudChoice: { offered: ['default'], current: 'default', revision: 7 },
      bridge: { work: {
        readAgentPlans: async () => ({
          published, plans: { codex: { state, models: [{ id: 'gpt-6-sol', displayName: 'GPT-6 Sol' }] } }, selection: null
        }),
        selectRelay
      } as unknown as NonNullable<MatrixUiBridge['work']> }
    })
    // The chip names nothing until the plan read lands (owner 2026-11-29).
    await screen.findByRole('button', { name: /Model:/ })
    const card = await open(/Model:/)
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    fireEvent.click(rail(card, 'openai-codex'))

    expect(disabledRow(row(card, SOL_ROUTE))).toBe(true)
    expect(card.textContent).toContain(note)
    fireEvent.click(row(card, SOL_ROUTE))
    expect(selectRelay).not.toHaveBeenCalled()
  })

  it.each([
    [{ deviceServiceId: 'mac-b' }, 'This assistant is pinned to Mac Studio and ignores this priority order until you switch it back to Automatic.'],
    [{ deviceServiceId: 'mac-c' }, 'This assistant is pinned to one Mac and ignores this priority order until you switch it back to Automatic.'],
    [{}, undefined]
  ])('says that a pinned assistant ignores the Mac order (%j)', async (pin, notice) => {
    const readAgentPlans = vi.fn(async () => ({
      published: true,
      plans: { codex: { state: 'connected', models: [{ id: 'gpt-6-sol', displayName: 'GPT-6 Sol' }] } },
      machines: { codex: [{ id: 'mac-b', name: "Owner's Mac Studio", kind: 'desktop', online: true }] },
      selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', revision: 2, ...pin }
    }) as unknown as WorkAgentPlans)

    picker(ROOM, {
      cloud: true, here: 'cloud', agentPrincipal: nativePlanAgent,
      cloudChoice: { offered: ['default'], current: 'default', revision: 7 },
      bridge: { work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']> }
    })
    await screen.findByRole('button', { name: /^Model: GPT-6 Sol/ })
    const card = await open(/Model:/)

    expect(card.querySelector('[data-mac-priority-pin]')?.textContent).toBe(notice)
  })

  it('names no model and warns of nothing while Work is still starting, then names the plan (owner 2026-11-29)', async () => {
    // Work's view is up but its providers have not answered: a read now says every plan is off.
    $work.set({ view: 'starting', plansReady: false, protons: 'ok' })
    const readAgentPlans = vi.fn(async () => ({
      published: false, plans: {}, selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', revision: 2 }
    }) as WorkAgentPlans)
    picker(ROOM, {
      cloud: true, here: 'cloud', agentPrincipal: nativePlanAgent,
      cloudChoice: { offered: ['default'], current: 'default', revision: 7 },
      bridge: { work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']> }
    })

    await waitFor(() => expect(readAgentPlans).toHaveBeenCalled())
    const chip = screen.getByRole('button', { name: 'Model' })

    expect(chip.querySelector('[data-matrix-model-loading]')).toBeTruthy()
    expect(chip.hasAttribute('data-matrix-model-unavailable')).toBe(false)
    expect(chip.querySelector('[data-matrix-model-warning]')).toBeNull()
    expect(chip.textContent).not.toMatch(/GPT-6 Luna|Nguy/u)

    // Work's providers answer: the plan facts arrive and the chip names the selected plan model.
    readAgentPlans.mockResolvedValue({
      published: true,
      plans: { codex: { state: 'connected', models: [{ id: 'gpt-6-sol', displayName: 'GPT-6 Sol' }] } },
      selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', revision: 2 }
    } as WorkAgentPlans)
    act(() => { $work.set({ view: 'ready', plansReady: true, planStatusRevision: 1, protons: 'ok' }) })

    const named = await screen.findByRole('button', { name: /^Model: GPT-6 Sol/ })

    expect(named.querySelector('[data-matrix-model-loading]')).toBeNull()
    expect(named.hasAttribute('data-matrix-model-unavailable')).toBe(false)
  })

  it.each([ROOM.id, 'assistant-card:agent:cloud'])('restores the saved Claude model and switches to native ChatGPT (%s)', async id => {
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    const read = deferred<WorkAgentPlans>()
    const refresh = deferred<WorkAgentPlans>()
    const readAgentPlans = vi.fn(() => refresh.promise).mockReturnValueOnce(read.promise)
    const selectRelay = vi.fn(async () => ({ provider: 'atum-work' as const, plan: 'codex' as const, model: 'gpt-6.2-astra', revision: 3 }))
    const writeSubscription = vi.fn()
    picker({ ...ROOM, id }, {
      cloud: true, here: 'cloud', agentPrincipal: nativePlanAgent, preferenceScope: 'account:test',
      cloudChoice: { offered: ['default'], current: 'default', revision: 1 },
      bridge: {
        modelDestinations: { writeSubscription } as unknown as NonNullable<MatrixUiBridge['modelDestinations']>,
        work: { readAgentPlans, selectRelay } as unknown as NonNullable<MatrixUiBridge['work']>
      }
    })

    const snapshot: WorkAgentPlans = {
      published: true,
      plans: {
        codex: { state: 'connected', models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra' }] },
        claude: { state: 'connected', models: [{ id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }] }
      },
      selection: { provider: 'atum-work', plan: 'claude', model: 'claude-opus-5-5', revision: 2 }
    }

    await act(async () => read.resolve(snapshot))
    expect(screen.getByRole('button', { name: /Model: Claude Opus 5\.5/ })).toBeTruthy()
    const card = await open(/Model: Claude Opus 5\.5/)
    fireEvent.click(rail(card, 'openai-codex'))

    const astra = 'openai-codex:gpt-6.2-astra'
    const model = row(card, astra)
    expect(rowIds(card)).toEqual([astra])
    expect(disabledRow(model)).toBe(false)

    fireEvent.click(model)
    await waitFor(() => expect(selectRelay).toHaveBeenCalledWith(nativePlanAgent, 'gpt-6.2-astra', 'codex'))
    expect(writeSubscription).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: /Model: GPT-6\.2-Astra/ })).toBeTruthy())
    await act(async () => refresh.resolve(snapshot))
    expect(screen.getByRole('button', { name: /Model: GPT-6\.2-Astra/ })).toBeTruthy()
  })

  it('names the Mac plan on a placed cloud home, checks its row, and switches back to Atum through the home', async () => {
    // Owner 2026-11-26 (Raymond): the server held Claude Opus 5.5, the chip said GPT-6 Luna and clicks did nothing.
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    const model = vi.fn(async () => ({ status: 'saved' as const }))
    const selectRelay = vi.fn()

    const plans: WorkAgentPlans = {
      published: true,
      plans: {
        codex: { state: 'connected', models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra' }] },
        claude: { state: 'connected', models: [{ id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }] }
      },
      selection: { provider: 'atum-work', plan: 'claude', model: 'claude-opus-5-5', revision: 2 }
    }

    picker(ROOM, {
      cloud: true, here: 'cloud', local: true, managed: true, agentPrincipal: nativePlanAgent, preferenceScope: 'account:test',
      home: cloudHome(),
      bridge: {
        agentHome: homeBridge(model),
        work: { readAgentPlans: async () => plans, selectRelay } as unknown as NonNullable<MatrixUiBridge['work']>
      }
    })

    await waitFor(() => expect(screen.getByRole('button', { name: /Model: Claude Opus 5\.5/ })).toBeTruthy())
    const card = await open(/Model: Claude Opus 5\.5/)
    expect(selected(card)).toHaveLength(1)
    expect(row(card, 'claude-plan:claude-opus-5-5').getAttribute('aria-selected')).toBe('true')

    // GPT-6 Luna is the home's stored model, but the plan answers: picking it is a real switch.
    fireEvent.click(rail(card, 'atum'))
    expect(row(card, NGUYET_THUC_ROUTE).getAttribute('aria-selected')).not.toBe('true')
    fireEvent.click(row(card, NGUYET_THUC_ROUTE))
    await waitFor(() => expect(model).toHaveBeenCalledWith(nativePlanAgent, expect.objectContaining({ model: 'nguyet-thuc' })))
    expect(selectRelay).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy())
    expect(row(card, NGUYET_THUC_ROUTE).getAttribute('aria-selected')).toBe('true')
    expect(selected(card)).toHaveLength(1)
  })

  it('clears the plan in both pickers when an Atum switch is acknowledged after its picker closed', async () => {
    // Re-check 2026-11-26: closing re-read Opus before the save landed, and the save's acknowledgement
    // was skipped because closing retired the picker's own selection, so both kept naming Opus.
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)

    let server: WorkAgentPlans = {
      published: true,
      plans: {
        codex: { state: 'connected', models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra' }] },
        claude: { state: 'connected', models: [{ id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }] }
      },
      selection: { provider: 'atum-work', plan: 'claude', model: 'claude-opus-5-5', revision: 2 }
    }

    const readAgentPlans = vi.fn(async () => server)
    const save = deferred<null>()

    const command = vi.fn(async (value: Parameters<MatrixUiBridge['command']>[0]) =>
      value.kind === 'setModel' ? save.promise : null
    )

    window.atumMatrix = {
      command,
      work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']>
    } as unknown as MatrixUiBridge

    const shared = {
      agentPrincipal: nativePlanAgent,
      cloud: true,
      cloudChoice: { offered: ['default' as const], current: 'default' as const, revision: 1 },
      disabled: false,
      fail: vi.fn(),
      here: 'cloud' as const,
      preferenceScope: 'account:test'
    }

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <div data-surface="composer"><MatrixModelPicker {...shared} room={ROOM} /></div>
        <div data-surface="panel"><MatrixModelPicker {...shared} room={{ ...ROOM, id: 'assistant-card:agent:cloud' }} /></div>
      </I18nProvider>
    )

    const chip = (surface: 'composer' | 'panel') =>
      within(window.document.querySelector<HTMLElement>(`[data-surface="${surface}"]`)!).getByRole('button', { name: /^Model:/ })

    await waitFor(() => expect(chip('panel').getAttribute('aria-label')).toMatch(/Claude Opus 5\.5/))

    fireEvent.click(chip('composer'))
    const card = await screen.findByRole('dialog', { name: 'Model' })
    fireEvent.click(rail(card, 'atum'))
    fireEvent.click(row(card, NGUYET_THUC_ROUTE))
    await waitFor(() => expect(command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'setModel', model: 'nguyet-thuc' })))

    // Close while the save is pending after invalidation: the re-read it triggers still answers Opus.
    const readsBefore = readAgentPlans.mock.calls.length
    invalidateAgentPlansFreshness()
    fireEvent.keyDown(card, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Model' })).toBeNull())
    await waitFor(() => expect(readAgentPlans.mock.calls.length).toBeGreaterThan(readsBefore))
    await act(async () => { await Promise.resolve() })

    // The save lands; the server's trigger cleared the plan.
    server = { ...server, selection: null }
    await act(async () => save.resolve(null))

    await waitFor(() => expect(chip('panel').getAttribute('aria-label')).not.toMatch(/Claude Opus/))
    expect(chip('composer').getAttribute('aria-label')).not.toMatch(/Claude Opus/)
  })

  it('keeps the composer and panel pickers on one Mac-plan selection, and retires reads begun before a write', async () => {
    // Review P1-1 (2026-11-26): each picker held its own copy, so a switch in one left the other stale.
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)

    const models = {
      codex: { state: 'connected' as const, models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra' }] },
      claude: { state: 'connected' as const, models: [{ id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }] }
    }

    const opus = { provider: 'atum-work' as const, plan: 'claude' as const, model: 'claude-opus-5-5', revision: 2 }
    let server: WorkAgentPlans = { published: true, plans: models, selection: opus }
    const stale = deferred<WorkAgentPlans>()
    let reads = 0

    const readAgentPlans = vi.fn(async () => {
      reads += 1

      // The third read (the composer opening) is in flight across the write and answers with the old selection.
      return reads === 3 ? stale.promise : server
    })

    const selectRelay = vi.fn(async (_agent: string, model: string, plan: 'codex' | 'claude') => {
      const saved = { provider: 'atum-work' as const, plan, model, revision: (server.selection?.revision ?? 0) + 1 }
      server = { ...server, selection: saved }

      return saved
    })

    window.atumMatrix = {
      command: vi.fn(async () => null),
      work: { readAgentPlans, selectRelay } as unknown as NonNullable<MatrixUiBridge['work']>
    } as unknown as MatrixUiBridge

    const shared = {
      agentPrincipal: nativePlanAgent,
      cloud: true,
      cloudChoice: { offered: ['default' as const], current: 'default' as const, revision: 1 },
      disabled: false,
      fail: vi.fn(),
      here: 'cloud' as const,
      preferenceScope: 'account:test'
    }

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <div data-surface="composer"><MatrixModelPicker {...shared} room={ROOM} /></div>
        <div data-surface="panel"><MatrixModelPicker {...shared} room={{ ...ROOM, id: 'assistant-card:agent:cloud' }} /></div>
      </I18nProvider>
    )

    const chip = (surface: 'composer' | 'panel') =>
      within(window.document.querySelector<HTMLElement>(`[data-surface="${surface}"]`)!).getByRole('button', { name: /^Model:/ })

    await waitFor(() => expect(chip('composer').getAttribute('aria-label') ?? chip('composer').textContent).toMatch(/Claude Opus 5\.5/))
    expect(chip('panel').getAttribute('aria-label') ?? chip('panel').textContent).toMatch(/Claude Opus 5\.5/)

    // Switch from the composer.
    fireEvent.click(chip('composer'))
    let card = await screen.findByRole('dialog', { name: 'Model' })
    fireEvent.click(rail(card, 'openai-codex'))
    fireEvent.click(row(card, 'openai-codex:gpt-6.2-astra'))
    await waitFor(() => expect(selectRelay).toHaveBeenCalledWith(nativePlanAgent, 'gpt-6.2-astra', 'codex'))

    // The panel names the new plan at once, with no read of its own.
    await waitFor(() => expect(chip('panel').getAttribute('aria-label') ?? chip('panel').textContent).toMatch(/GPT-6\.2-Astra/))
    const readsAfterWrite = readAgentPlans.mock.calls.length

    // The read begun before the write comes back with Opus: it is retired, never shown.
    await act(async () => stale.resolve({ published: true, plans: models, selection: opus }))
    expect(chip('panel').getAttribute('aria-label') ?? chip('panel').textContent).toMatch(/GPT-6\.2-Astra/)
    expect(chip('composer').getAttribute('aria-label') ?? chip('composer').textContent).toMatch(/GPT-6\.2-Astra/)
    expect(readAgentPlans.mock.calls.length).toBe(readsAfterWrite)

    fireEvent.keyDown(card, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Model' })).toBeNull())

    // Picking Opus back from the panel is a real switch, not "already current".
    fireEvent.click(chip('panel'))
    card = await screen.findByRole('dialog', { name: 'Model' })
    fireEvent.click(rail(card, 'claude-plan'))
    expect(row(card, 'claude-plan:claude-opus-5-5').getAttribute('aria-selected')).not.toBe('true')
    fireEvent.click(row(card, 'claude-plan:claude-opus-5-5'))
    await waitFor(() => expect(selectRelay).toHaveBeenLastCalledWith(nativePlanAgent, 'claude-opus-5-5', 'claude'))
    await waitFor(() => expect(chip('composer').getAttribute('aria-label') ?? chip('composer').textContent).toMatch(/Claude Opus 5\.5/))
  })

  it.each(['acknowledged', 'refused'] as const)(
    'never paints the previous model when the picker closes while a plan pick is in flight and the close-read answers first (%s)',
    async outcome => {
      // Owner 2026-11-27: pick a plan model, click out, and the chip flashed GPT-6 Luna before the pick.
      $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)

      const models = {
        codex: { state: 'connected' as const, models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra' }] },
        claude: { state: 'connected' as const, models: [{ id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }] }
      }

      const before: WorkAgentPlans = { published: true, plans: models, selection: null }
      const closeRead = deferred<WorkAgentPlans>()
      const write = deferred<{ provider: 'atum-work'; plan: 'claude'; model: string; revision: number }>()
      let reads = 0

      // The first read settles at once; the read the close triggers is held until we release it.
      const readAgentPlans = vi.fn(async () => {
        reads += 1

        return reads === 1 ? before : closeRead.promise
      })

      const selectRelay = vi.fn(() => write.promise)

      window.atumMatrix = {
        command: vi.fn(async () => null),
        work: { readAgentPlans, selectRelay } as unknown as NonNullable<MatrixUiBridge['work']>
      } as unknown as MatrixUiBridge

      render(
        <I18nProvider configClient={null} initialLocale="en">
          <MatrixModelPicker
            agentPrincipal={nativePlanAgent}
            cloud
            cloudChoice={{ offered: ['default'], current: 'default', revision: 1 }}
            disabled={false}
            fail={vi.fn()}
            here="cloud"
            preferenceScope="account:test"
            room={ROOM}
          />
        </I18nProvider>
      )

      const chipText = () => {
        const chip = screen.getByRole('button', { name: /^Model:/ })

        return chip.getAttribute('aria-label') ?? chip.textContent ?? ''
      }

      await waitFor(() => expect(chipText()).toMatch(/GPT-6 Luna/))
      fireEvent.click(screen.getByRole('button', { name: /^Model:/ }))
      const card = await screen.findByRole('dialog', { name: 'Model' })
      fireEvent.click(rail(card, 'claude-plan'))
      fireEvent.click(row(card, 'claude-plan:claude-opus-5-5'))
      await waitFor(() => expect(selectRelay).toHaveBeenCalledWith(nativePlanAgent, 'claude-opus-5-5', 'claude'))
      expect(chipText()).toMatch(/Claude Opus 5\.5/)

      // Click out after invalidation: the close re-reads; that read answers with the state from before the write.
      invalidateAgentPlansFreshness()
      fireEvent.keyDown(card, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Model' })).toBeNull())
      expect(chipText()).toMatch(/Claude Opus 5\.5/)
      await waitFor(() => expect(reads).toBeGreaterThanOrEqual(2))
      await act(async () => closeRead.resolve(before))
      expect(chipText()).toMatch(/Claude Opus 5\.5/)
      expect(chipText()).not.toMatch(/GPT-6 Luna/)

      if (outcome === 'acknowledged') {
        await act(async () => write.resolve({ provider: 'atum-work', plan: 'claude', model: 'claude-opus-5-5', revision: 1 }))
        expect(chipText()).toMatch(/Claude Opus 5\.5/)
      } else {
        await act(async () => write.reject(new Error('work_relay_refused')))
        await waitFor(() => expect(chipText()).toMatch(/GPT-6 Luna/))
      }
    }
  )

  it.each(['accepted', 'refused'] as const)(
    'names the same plan on a row trigger as on the chip while a plan pick is in flight, then %s',
    async outcome => {
      // Review P2-4 (2026-11-26): the panel's Model row showed the Atum fallback while the chip named the pick.
      $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
      const write = deferred<{ provider: 'atum-work'; plan: 'codex'; model: string; revision: number }>()
      const selectRelay = vi.fn(() => write.promise)

      const plans: WorkAgentPlans = {
        published: true,
        plans: {
          codex: { state: 'connected', models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra' }] },
          claude: { state: 'connected', models: [{ id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }] }
        },
        selection: { provider: 'atum-work', plan: 'claude', model: 'claude-opus-5-5', revision: 2 }
      }

      window.atumMatrix = {
        command: vi.fn(async () => null),
        work: { readAgentPlans: async () => plans, selectRelay } as unknown as NonNullable<MatrixUiBridge['work']>
      } as unknown as MatrixUiBridge

      render(
        <I18nProvider configClient={null} initialLocale="en">
          <MatrixModelPicker
            agentPrincipal={nativePlanAgent}
            cloud
            cloudChoice={{ offered: ['default'], current: 'default', revision: 1 }}
            disabled={false}
            fail={vi.fn()}
            here="cloud"
            preferenceScope="account:test"
            room={{ ...ROOM, id: 'assistant-card:agent:cloud' }}
            trigger={answering => <button data-row-trigger type="button">{answering.plan ?? 'GPT-6 Luna'}</button>}
          />
        </I18nProvider>
      )

      const shown = () => window.document.querySelector('[data-row-trigger]')!.textContent

      await waitFor(() => expect(shown()).toBe('Claude Opus 5.5'))
      fireEvent.click(window.document.querySelector('[data-row-trigger]')!)
      const card = await screen.findByRole('dialog', { name: 'Model' })
      fireEvent.click(rail(card, 'openai-codex'))
      fireEvent.click(row(card, 'openai-codex:gpt-6.2-astra'))
      await waitFor(() => expect(selectRelay).toHaveBeenCalled())

      // In flight: the row names the pick, as the chip does, never the Atum fallback.
      expect(shown()).toBe('GPT-6.2-Astra')

      if (outcome === 'accepted') {
        await act(async () => write.resolve({ provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-astra', revision: 3 }))
        expect(shown()).toBe('GPT-6.2-Astra')
      } else {
        await act(async () => write.reject(new Error('refused')))
        await waitFor(() => expect(shown()).toBe('Claude Opus 5.5'))
      }
    }
  )

  it('labels a cloud current-model fallback as Cloud, never This Mac', async () => {
    picker(ROOM, { cloud: true, connected: CHATGPT, managed: false, onSubscriptions: null })
    const card = await open(/Model:/)
    const current = card.querySelector<HTMLElement>('[data-matrix-model-current]')!

    expect(current.textContent).toContain('Cloud')
    expect(current.textContent).not.toContain('This Mac')
  })

  it('says ChatGPT is not ready for a cloud agent when no model names are known yet, never a fake model', async () => {
    const subscriptions = {
      ...subscriptionsBridge({}),
      status: vi.fn(async () => ({
        scope: 'account' as const,
        providers: [
          {
            id: 'openai-codex' as const,
            connected: false,
            localConnected: true,
            relay: { state: 'disabled' as const, thisMac: false, revision: 2 }
          },
          { id: 'opencode-go' as const, connected: false }
        ]
      }))
    }

    const staleChatGpt = { ...HOME_GPT, available: false }

    picker(ROOM, {
      agentPrincipal: '00000000-0000-4000-8000-bd7662a5eeb4',
      bridge: { agentHome: homeBridge(), subscriptions },
      cloud: true,
      home: cloudHome(staleChatGpt),
      local: true,
      managed: true
    })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    // The stale home model is ChatGPT's, so the card opens on ChatGPT: one state, no fake model.
    await waitFor(() => expect(within(card).getByText('ChatGPT is currently offline')).toBeTruthy())
    expect(rowIds(card)).toEqual([])
    fireEvent.click(rail(card, 'atum'))
    expect(card.querySelector('[data-matrix-model-route*="gpt-5.6-luna"]')).toBeNull()
    expect(signedOut(rail(card, 'openai-codex'))).toBe(true)
  })

  const OPENCODE_MODELS = [
    {
      id: 'glm-5.2',
      displayName: 'GLM-5.2',
      efforts: ['low', 'medium', 'high'] as const,
      defaultEffort: 'high' as const
    },
    { id: 'kimi-k3', displayName: 'Kimi K3', efforts: [] as const, defaultEffort: 'medium' as const }
  ]

  const cloudSubscriptions = (connected: boolean) => ({
    ...subscriptionsBridge({}),
    status: vi.fn(async () => ({
      scope: 'account' as const,
      providers: [
        { id: 'openai-codex' as const, connected: false },
        connected
          ? {
              id: 'opencode-go' as const,
              connected: true,
              source: 'platform' as const,
              revision: 1,
              models: OPENCODE_MODELS.map(model => model.id),
              modelDetails: OPENCODE_MODELS
            }
          : { id: 'opencode-go' as const, connected: false, source: 'platform' as const, revision: 2 }
      ]
    }))
  })

  it('offers a cloud agent the connected OpenCode Go models and writes atum.model-choice/1.4', async () => {
    const subscriptions = cloudSubscriptions(true)
    const writeSubscription = vi.fn(async () => ({ status: 'saved' as const }))
    const agentPrincipal = '00000000-0000-4000-8000-bd7662a5eeb4'

    picker(ROOM, {
      agentPrincipal,
      cloud: true,
      local: true,
      managed: true,
      cloudChoice: {
        offered: ['nguyet-thuc'],
        subscription: { source: 'opencode_go', model: 'glm-5.2', effort: 'high', displayName: 'GLM-5.2' },
        subscriptionModels: OPENCODE_MODELS,
        subscriptionState: 'connected'
      },
      bridge: {
        subscriptions,
        modelDestinations: {
          read: vi.fn(async () => undefined),
          write: vi.fn(async () => ({ status: 'saved' as const })),
          writeSubscription,
          cap: vi.fn(async () => ({ status: 'saved' as const }))
        }
      }
    })

    const card = await open('Model: GLM-5.2')
    await waitFor(() => expect(rowIds(card)).toContain(GLM_CLOUD_ROUTE))

    expect(row(card, GLM_CLOUD_ROUTE).textContent).toContain('GLM-5.2')
    expect(row(card, GLM_CLOUD_ROUTE).querySelector('svg')).toBeTruthy()
    expect(row(card, GLM_CLOUD_ROUTE).textContent).toContain('OpenCode Go')
    expect(within(card).queryByText('Reconnect OpenCode Go')).toBeNull()

    fireEvent.click(row(card, KIMI_CLOUD_ROUTE))
    await waitFor(() =>
      expect(writeSubscription).toHaveBeenCalledWith(agentPrincipal, 'opencode_go', 'kimi-k3', 'medium')
    )
  })

  it('asks for a new sign-in in a revoked OpenCode Go choice’s own tab, and never marks Atum current', async () => {
    const subscriptions = cloudSubscriptions(false)
    const onSubscriptions = vi.fn()

    picker(ROOM, {
      agentPrincipal: '00000000-0000-4000-8000-bd7662a5eeb4',
      cloud: true,
      local: true,
      managed: true,
      onSubscriptions,
      cloudChoice: {
        offered: ['nguyet-thuc'],
        subscription: { source: 'opencode_go', model: 'glm-5.2', effort: 'high', displayName: 'GLM-5.2' },
        subscriptionModels: OPENCODE_MODELS,
        subscriptionState: 'revoked'
      },
      bridge: { subscriptions }
    })

    const card = await open('Model: Reconnect OpenCode Go')
    await waitFor(() => expect(rail(card, 'opencode-go')).toBeTruthy())

    for (const atum of [NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE]) {
      expect(row(card, atum).getAttribute('aria-selected')).not.toBe('true')
    }

    fireEvent.click(rail(card, 'opencode-go'))
    expect(rowIds(card)).not.toContain(GLM_CLOUD_ROUTE)
    expect(within(card).getByText('OpenCode Go needs you to sign in again')).toBeTruthy()
    expect(card.querySelector('[data-matrix-model-route][aria-current="true"]')).toBeNull()

    // The key is entered in OpenCode Go's own dialog, straight from the tab.
    fireEvent.click(within(card).getByRole('button', { name: 'Sign in again with OpenCode Go' }))
    expect(await screen.findByRole('dialog', { name: /OpenCode Go/ })).toBeTruthy()
    expect(onSubscriptions).not.toHaveBeenCalled()
  })

  it('finds subscription models by their display name and their id within their provider', async () => {
    const subscriptions = subscriptionsBridge({
      chatgpt: ['gpt-5.6-luna'],
      opencode: ['kimi-k3', 'glm-5.3']
    })

    picker(ROOM, { bridge: { subscriptions }, local: true, managed: true })

    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'opencode-go')).toBeTruthy())

    fireEvent.click(rail(card, 'opencode-go'))
    fireEvent.change(search(card), { target: { value: 'Kimi K3' } })
    expect(rowIds(card)).toEqual([KIMI_ROUTE])

    fireEvent.change(search(card), { target: { value: 'glm-5.3' } })
    expect(rowIds(card)).toEqual([GLM_ROUTE])

    fireEvent.click(rail(card, 'openai-codex'))
    fireEvent.change(search(card), { target: { value: 'gpt-5.6-luna' } })
    expect(rowIds(card)).toEqual([CHATGPT_ROUTE])
  })

  const cloudPlanBridge = (subscriptions: ReturnType<typeof subscriptionsBridge>) => {
    const writeSubscription = vi.fn(async () => ({ status: 'saved' as const }))
    const command = vi.fn(async () => ({ status: 'applied' as const }))

    return {
      writeSubscription,
      command,
      bridge: {
        command,
        subscriptions,
        modelDestinations: {
          read: vi.fn(async () => undefined),
          write: vi.fn(async () => ({ status: 'saved' as const })),
          writeSubscription,
          cap: vi.fn(async () => ({ status: 'saved' as const }))
        }
      }
    }
  }

  it('blocks picks until a pending plan effort settles', async () => {
    const agentPrincipal = '00000000-0000-4000-8000-bd7662a5eeb4'
    const { bridge, writeSubscription, command } = cloudPlanBridge(subscriptionsBridge({ chatgpt: ['gpt-6-sol'] }))
    const write = deferred<{ status: 'saved' }>()
    writeSubscription.mockReturnValueOnce(write.promise)
    picker(ROOM, { agentPrincipal, bridge, cloud: true, local: true, managed: true, cloudChoice: {
      offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nguyet-thuc',
      subscription: { source: 'chatgpt_plan', model: 'gpt-6-sol', effort: 'medium', displayName: 'GPT-6 Sol' },
      subscriptionState: 'connected'
    } })
    const card = await open(/^Model: GPT-6 Sol/)
    await waitFor(() => expect(row(card, SOL_ROUTE)).toBeTruthy())
    const levels = within(card).getByRole('radiogroup', { name: 'Thinking: GPT-6 Sol' })

    fireEvent.click(within(levels).getByRole('radio', { name: /High/ }))
    expect(writeSubscription).toHaveBeenCalledOnce()
    fireEvent.click(rail(card, 'atum'))
    fireEvent.keyDown(card, { key: '1', metaKey: true })
    fireEvent.click(row(card, NGUYET_THUC_ROUTE))
    expect(command).not.toHaveBeenCalled()
    write.resolve({ status: 'saved' })
    await waitFor(() => expect(disabledRow(row(card, NGUYET_THUC_ROUTE))).toBe(false))
    fireEvent.click(row(card, NGUYET_THUC_ROUTE))
    await waitFor(() => expect(command).toHaveBeenCalledTimes(1))
  })

  it('gives the cloud ChatGPT model a thinking column and saves a level with the same plan choice', async () => {
    const agentPrincipal = '00000000-0000-4000-8000-bd7662a5eeb4'
    const { bridge, writeSubscription, command } = cloudPlanBridge(subscriptionsBridge({ chatgpt: ['gpt-6-sol'] }))

    const chatgptSaved: MatrixCloudModelChoiceView = {
      offered: ['nguyet-thuc', 'nhat-thuc'],
      current: 'nguyet-thuc',
      subscription: { source: 'chatgpt_plan', model: 'gpt-6-sol', effort: 'medium', displayName: 'GPT-6 Sol' },
      subscriptionState: 'connected'
    }

    picker(ROOM, { agentPrincipal, bridge, cloud: true, cloudChoice: chatgptSaved, local: true, managed: true })
    const card = await open(/^Model: GPT-6 Sol/)
    await waitFor(() => expect(row(card, SOL_ROUTE)).toBeTruthy())

    const levels = await waitFor(() => within(card).getByRole('radiogroup', { name: 'Thinking: GPT-6 Sol' }))
    expect(within(levels).getByRole('radio', { checked: true }).textContent).toContain('Medium')

    fireEvent.click(within(levels).getByRole('radio', { name: /High/ }))
    await waitFor(() =>
      expect(writeSubscription).toHaveBeenCalledWith(agentPrincipal, 'chatgpt_plan', 'gpt-6-sol', 'high')
    )
    // The level is the plan's, not a conversation setting.
    expect(command).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(within(levels).getByRole('radio', { checked: true }).textContent).toContain('High')
    )

    // The column follows the tab: Atum's list never sits beside GPT-6 Sol's levels, and the column stays, so the card
    // never changes size between rail tabs.
    fireEvent.click(rail(card, 'atum'))
    expect(within(card).queryByRole('radiogroup')).toBeNull()
    expect(card.querySelector('[data-matrix-model-effort-column]')!.textContent).toBe('ThinkingAtumChoose a model to set thinking.')
    fireEvent.click(rail(card, 'openai-codex'))
    expect(within(card).getByRole('radiogroup', { name: 'Thinking: GPT-6 Sol' })).toBeTruthy()
  })

  it('keeps each provider’s list apart: one model id under ChatGPT and OpenCode Go is two choices', async () => {
    const agentPrincipal = '00000000-0000-4000-8000-bd7662a5eeb4'

    const { bridge, writeSubscription, command } = cloudPlanBridge(
      subscriptionsBridge({ chatgpt: ['gpt-6-sol'], opencode: ['gpt-6-sol'] })
    )

    const atumOnly: MatrixCloudModelChoiceView = { offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nguyet-thuc' }

    picker(ROOM, { agentPrincipal, bridge, cloud: true, cloudChoice: atumOnly, local: true, managed: true })
    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'opencode-go')).toBeTruthy())

    const opencodeSol = matrixModelRouteId('opencode-go', 'gpt-6-sol')
    expect(opencodeSol).not.toBe(SOL_ROUTE)

    // Each rail lists only its own provider's row, whatever the model is called.
    fireEvent.click(rail(card, 'openai-codex'))
    expect(rowIds(card)).toEqual([SOL_ROUTE])
    fireEvent.click(rail(card, 'opencode-go'))
    expect(rowIds(card)).toEqual([opencodeSol])

    fireEvent.click(row(card, opencodeSol))
    await waitFor(() => expect(writeSubscription).toHaveBeenCalledTimes(1))
    expect(writeSubscription).toHaveBeenCalledWith(agentPrincipal, 'opencode_go', 'gpt-6-sol', expect.any(String))
    // Never read as Atum's model of the same name.
    expect(command).not.toHaveBeenCalled()
  })
})

describe('a plan that cannot answer now (owner 2026-11-11)', () => {
  type Presence = 'online' | 'offline' | 'none' | undefined

  const relayAccount = (presence: Presence, state: 'enabled' | 'disabled' | 'carried' = 'enabled') => ({
    catalog: vi.fn(async () => ({ destination: 'this_mac' as const, providers: [] })),
    status: vi.fn(async () => ({
      scope: 'account' as const,
      providers: [
        {
          id: 'openai-codex' as const,
          connected: state === 'enabled',
          localConnected: false,
          models: ['gpt-5.6-luna', 'gpt-6-sol'],
          modelDetails: [
            { id: 'gpt-5.6-luna', displayName: 'GPT-5.6 Luna', efforts: ['medium'] as const, defaultEffort: 'medium' as const },
            { id: 'gpt-6-sol', displayName: 'GPT-6 Sol', efforts: ['low', 'medium', 'high'] as const, defaultEffort: 'medium' as const }
          ],
          relay: { state, thisMac: false, revision: 4, ...(presence ? { presence } : {}) }
        },
        { id: 'opencode-go' as const, connected: false }
      ]
    })),
    startChatGpt: vi.fn(async () => ({ status: 'cancelled' as const })),
    pollChatGpt: vi.fn(async () => ({ status: 'pending' as const })),
    cancelChatGpt: vi.fn(async () => undefined),
    disconnectChatGpt: vi.fn(async () => undefined),
    connectOpenCode: vi.fn(async () => ({ status: 'applied' as const })),
    disconnectOpenCode: vi.fn(async () => undefined)
  })

  const destinations = () => ({
    read: vi.fn(async () => undefined),
    write: vi.fn(async () => ({ status: 'saved' as const })),
    writeSubscription: vi.fn(async () => ({ status: 'saved' as const })),
    cap: vi.fn(async () => ({ status: 'saved' as const }))
  })

  const atumChoice: MatrixCloudModelChoiceView = { offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nguyet-thuc' }

  const solChoice = (extra: Partial<MatrixCloudModelChoiceView> = {}): MatrixCloudModelChoiceView => ({
    ...atumChoice,
    subscription: { source: 'chatgpt_plan', model: 'gpt-6-sol', effort: 'medium', displayName: 'GPT-6 Sol' },
    subscriptionState: 'connected',
    ...extra
  })

  const tip = async (element: HTMLElement) => {
    fireEvent.pointerMove(element, { pointerType: 'mouse' })

    return (await screen.findByRole('tooltip')).textContent ?? ''
  }

  const cloudPicker = (
    presence: Presence,
    options: Partial<PickerOptions> & { state?: 'enabled' | 'disabled' | 'carried' } = {}
  ) => {
    const subscriptions = relayAccount(presence, options.state)
    const modelDestinations = destinations()
    const command = vi.fn(async () => ({ status: 'applied' as const }))

    picker(ROOM, {
      agentPrincipal: '00000000-0000-4000-8000-bd7662a5eeb4',
      bridge: { command, subscriptions, modelDestinations },
      cloud: true,
      cloudChoice: atumChoice,
      local: true,
      managed: true,
      ...options
    })

    return { command, modelDestinations, subscriptions }
  }

  it('shows the saved ChatGPT model’s thinking levels read only while its Mac is offline', async () => {
    const { modelDestinations } = cloudPicker('offline', { cloudChoice: solChoice() })
    const card = await open(/^Model: GPT-6 Sol/)

    const levels = await waitFor(() => within(card).getByRole('radiogroup', { name: 'Thinking: GPT-6 Sol' }))
    const radios = within(levels).getAllByRole('radio') as HTMLButtonElement[]
    expect(radios.every(each => each.disabled)).toBe(true)
    fireEvent.click(within(levels).getByRole('radio', { name: /High/ }))
    expect(modelDestinations.writeSubscription).not.toHaveBeenCalled()
  })

  it('lists ChatGPT models as choosable while its Mac is online', async () => {
    cloudPicker('online')
    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())

    expect(signedOut(rail(card, 'openai-codex'))).toBe(false)
    fireEvent.click(rail(card, 'openai-codex'))
    expect(disabledRow(row(card, SOL_ROUTE))).toBe(false)
    expect(row(card, SOL_ROUTE).textContent).not.toContain('offline')
  })

  it.each([
    ['en', 'offline', 'Your plan works in Work on your Mac', 'Open Work'],
    ['vi', 'offline', 'Gói của bạn dùng trong Work trên máy Mac', 'Mở Work'],
    ['en', 'none', 'Your plan works in Work on your Mac', 'Open Work']
  ] as const)('greys ChatGPT for an assistant (%s, Mac %s) with one line and one action, Open Work (D6)', async (locale, presence, line, action) => {
    resetWorkStoreForTests()
    $work.set({ view: 'ready', protons: 'ok' })

    try {
      const { modelDestinations } = cloudPicker(presence, { locale })
      const card = await open(/^(Model|Mô hình): GPT-6 Luna$/)
      await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())

      expect(signedOut(rail(card, 'openai-codex'))).toBe(true)
      fireEvent.click(rail(card, 'openai-codex'))

      for (const id of rowIds(card).filter((each): each is string => Boolean(each))) {
        expect(disabledRow(row(card, id))).toBe(true)
        expect(row(card, id).textContent).not.toContain(line)
      }

      expect(within(card).getAllByText(line)).toHaveLength(1)
      // Never a cost, a relay or a Mac to wake: the plan is for Work, not for the assistant's answers.
      expect(within(card).queryByText(/offline|Proton|relay|Not ready/u)).toBeNull()
      fireEvent.click(row(card, SOL_ROUTE))
      expect(modelDestinations.writeSubscription).not.toHaveBeenCalled()

      fireEvent.click(within(card).getByRole('button', { name: action }))
      expect($workActive.get()).toBe(true)
    } finally {
      resetWorkStoreForTests()
    }
  })

  it.each([
    ['en', 'Model: GPT-6 Sol · ChatGPT can’t answer: your Mac is offline', 'Model'],
    ['vi', 'Mô hình: GPT-6 Sol · ChatGPT chưa trả lời được: máy Mac của bạn đang tắt', 'Mô hình']
  ] as const)('marks the chip when the chosen ChatGPT model cannot answer (%s), and opens on what can', async (locale, name, dialog) => {
    const { command, modelDestinations } = cloudPicker('offline', {
      locale,
      cloudChoice: solChoice({ relayPresence: 'offline' })
    })

    const chip = screen.getByRole('button', { name })
    const warning = chip.querySelector<SVGElement>('[data-matrix-model-warning]')!

    expect(warning).toBeTruthy()
    expect(warning.getAttribute('style')).toContain('var(--ak-danger)')
    expect(chip.dataset.matrixModelUnavailable).toBe('mac_offline')
    // The person's pick stays the chip's name: nothing switches it.
    expect(chip.textContent).toContain('GPT-6 Sol')

    fireEvent.click(chip)
    const card = await screen.findByRole('dialog', { name: dialog })
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    expect(rail(card, 'atum').getAttribute('aria-pressed')).toBe('true')
    expect(rowIds(card)).toEqual([NGUYET_THUC_ROUTE, NHAT_THUC_ROUTE])
    expect(command).not.toHaveBeenCalled()
    expect(modelDestinations.write).not.toHaveBeenCalled()
    expect(modelDestinations.writeSubscription).not.toHaveBeenCalled()
  })

  it('keeps the chip plain while the chosen plan can answer, and for an Atum pick', () => {
    cloudPicker('online', { cloudChoice: solChoice({ relayPresence: 'online' }) })
    const chip = screen.getByRole('button', { name: 'Model: GPT-6 Sol' })
    expect(chip.querySelector('[data-matrix-model-warning]')).toBeNull()

    cleanup()
    cloudPicker('offline')
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' }).querySelector('[data-matrix-model-warning]')).toBeNull()
  })

  it.each([
    ['en', 'offline', 'Model: GPT-6 Sol · ChatGPT was offline', 'ChatGPT was offline'],
    ['vi', 'offline', 'Mô hình: GPT-6 Sol · Lúc đó ChatGPT không kết nối được', 'Lúc đó ChatGPT không kết nối được'],
    // The Mac was on but did not answer in time (owner 12-01): never "offline".
    ['en', 'timeout', 'Model: GPT-6 Sol · ChatGPT didn’t answer in time', 'ChatGPT didn’t answer in time'],
    ['vi', 'timeout', 'Mô hình: GPT-6 Sol · ChatGPT không trả lời kịp', 'ChatGPT không trả lời kịp']
  ] as const)('marks the chip when the last turn fell back (%s, %s): the same red glyph, one line, never a cost', async (locale, reason, name, why) => {
    const { command, modelDestinations } = cloudPicker('online', {
      locale,
      cloudChoice: solChoice({ relayPresence: 'online' }),
      lastFallback: { plan: 'chatgpt', reason, servedBy: 'nguyet-thuc' }
    })

    const chip = screen.getByRole('button', { name })
    const warning = chip.querySelector<SVGElement>('[data-matrix-model-warning]')!

    expect(warning.getAttribute('style')).toContain('var(--ak-danger)')
    expect(chip.dataset.matrixModelUnavailable).toBe('fell_back')
    expect(chip.textContent).toContain('GPT-6 Sol')
    const said = await tip(chip)
    expect(said).toContain(why)
    expect(said).not.toMatch(/Proton|\d/u)
    expect(command).not.toHaveBeenCalled()
    expect(modelDestinations.writeSubscription).not.toHaveBeenCalled()
  })

  it('keeps the chip plain when the fallback was for another plan, or the chip names Atum', () => {
    cloudPicker('online', {
      cloudChoice: solChoice({ relayPresence: 'online' }),
      lastFallback: { plan: 'opencode_go', reason: 'rate_limited', servedBy: 'nguyet-thuc' }
    })
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Sol' }).querySelector('[data-matrix-model-warning]')).toBeNull()

    cleanup()
    cloudPicker('online', { lastFallback: { plan: 'chatgpt', reason: 'offline', servedBy: 'nguyet-thuc' } })
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' }).querySelector('[data-matrix-model-warning]')).toBeNull()
  })

  it('marks the chip as soon as the open card’s account read says the Mac is offline', async () => {
    cloudPicker('offline', { cloudChoice: solChoice() })
    fireEvent.click(screen.getByRole('button', { name: 'Model: GPT-6 Sol' }))

    const chip = await screen.findByRole('button', { name: 'Model: GPT-6 Sol · ChatGPT can’t answer: your Mac is offline' })
    expect(chip.querySelector('[data-matrix-model-warning]')).toBeTruthy()
  })

  it('never marks a chip that names another model the home answers with', () => {
    cloudPicker('offline', {
      bridge: { agentHome: homeBridge(), subscriptions: relayAccount('offline') },
      cloudChoice: solChoice({ relayPresence: 'offline' }),
      home: cloudHome(CLOUD_NGUYET)
    })

    const chip = screen.getByRole('button', { name: /^Model: GPT-6 Luna/u })
    expect(chip.querySelector('[data-matrix-model-warning]')).toBeNull()
  })

  it('marks a lapsed OpenCode Go pick the same way', () => {
    cloudPicker(undefined, {
      cloudChoice: {
        ...atumChoice,
        subscription: { source: 'opencode_go', model: 'kimi-k3', effort: 'medium', displayName: 'Kimi K3' },
        subscriptionState: 'revoked'
      }
    })

    // Its name already says the fix; the danger glyph marks it like any plan that cannot answer.
    const chip = screen.getByRole('button', { name: 'Model: Reconnect OpenCode Go' })
    expect(chip.dataset.matrixModelUnavailable).toBe('reconnect')
    expect(chip.querySelector('[data-matrix-model-warning]')).toBeTruthy()
  })
})

describe('ChatGPT with Google data: the one-time confirmation inside the picker (owner 2026-11-16)', () => {
  const CONNECTION = '0a1b2c3d-0000-4000-8000-00000000000a'
  const AGENT = '00000000-0000-4000-8000-bd7662a5eeb4'

  const training = (value: Partial<MatrixChatGptTrainingStatus> = {}): MatrixChatGptTrainingStatus => ({
    required: true,
    current: false,
    connectionId: CONNECTION,
    confirmedAt: null,
    ...value
  })

  const setup = (
    status: MatrixChatGptTrainingStatus,
    confirm: MatrixSubscriptionsBridge['confirmChatGptTraining'] = vi.fn(async () => ({
      status: 'confirmed' as const,
      training: training({ current: true, confirmedAt: 1 })
    })),
    locale: 'en' | 'vi' = 'en'
  ) => {
    const providers = [
      {
        id: 'openai-codex' as const,
        connected: true,
        models: ['gpt-5.6-luna', 'gpt-6-sol'],
        relay: { state: 'enabled' as const, thisMac: true, revision: 1, presence: 'online' as const }
      },
      { id: 'opencode-go' as const, connected: false }
    ]

    const subscriptions = {
      catalog: vi.fn(async () => ({ destination: 'this_mac' as const, providers })),
      status: vi.fn(async () => ({ scope: 'account' as const, providers })),
      startChatGpt: vi.fn(async () => ({ status: 'cancelled' as const })),
      pollChatGpt: vi.fn(async () => ({ status: 'pending' as const })),
      cancelChatGpt: vi.fn(async () => undefined),
      disconnectChatGpt: vi.fn(async () => undefined),
      connectOpenCode: vi.fn(async () => ({ status: 'applied' as const })),
      disconnectOpenCode: vi.fn(async () => undefined),
      chatGptTraining: vi.fn<() => Promise<MatrixChatGptTrainingStatus>>(async () => status),
      confirmChatGptTraining: confirm,
      revokeChatGptTraining: vi.fn(async () => ({ status: 'unavailable' as const }))
    }

    const writeSubscription = vi.fn(async () => ({ status: 'saved' as const }))

    picker(ROOM, {
      agentPrincipal: AGENT,
      bridge: {
        subscriptions,
        modelDestinations: {
          read: vi.fn(async () => undefined),
          write: vi.fn(async () => ({ status: 'saved' as const })),
          writeSubscription,
          cap: vi.fn(async () => ({ status: 'saved' as const }))
        }
      },
      cloud: true,
      cloudChoice: { offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nguyet-thuc' },
      local: true,
      locale,
      managed: true
    })

    return { confirm, subscriptions, writeSubscription }
  }

  const pickSol = async (name: string | RegExp = 'Model: GPT-6 Luna') => {
    const card = await open(name)
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    fireEvent.click(rail(card, 'openai-codex'))
    fireEvent.click(row(card, SOL_ROUTE))

    return card
  }

  it('asks inside the same card, with Confirm disabled until the box is ticked, then saves the pick', async () => {
    const { confirm, writeSubscription } = setup(training())
    const card = await pickSol()

    const step = await waitFor(() => card.querySelector<HTMLElement>('[data-matrix-chatgpt-training]')!)
    // One card, one focus: the list column is replaced, no second dialog or picker opens.
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(card.querySelector('[data-matrix-model-list]')).toBeNull()
    expect(step.textContent).toContain(
      'I turned off ‘Improve the model for everyone’ in ChatGPT → Settings → Data controls.'
    )
    expect(step.textContent).toContain(
      'This lets this assistant use your ChatGPT plan with Google data. Keep it off. If you turn it back on, revoke this confirmation in Connections.'
    )
    expect(step.textContent).toContain('Send this assistant’s Google data to OpenAI to answer your requests.')

    const box = within(step).getByRole('checkbox')
    const primary = within(step).getByRole('button', { name: 'Confirm and use ChatGPT' })
    expect(box.getAttribute('aria-checked')).toBe('false')
    expect(document.activeElement).toBe(box)
    expect((primary as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(primary)
    expect(confirm).not.toHaveBeenCalled()

    fireEvent.click(box)
    expect((primary as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(primary)

    await waitFor(() => expect(confirm).toHaveBeenCalledWith(CONNECTION))
    await waitFor(() => expect(writeSubscription).toHaveBeenCalledWith(AGENT, 'chatgpt_plan', 'gpt-6-sol', 'medium'))
    expect(card.querySelector('[data-matrix-chatgpt-training]')).toBeNull()
  })

  it('Keep protected model returns to the list and leaves the saved model as it is', async () => {
    const { confirm, writeSubscription } = setup(training())
    const card = await pickSol()

    const step = await waitFor(() => card.querySelector<HTMLElement>('[data-matrix-chatgpt-training]')!)
    fireEvent.click(within(step).getByRole('button', { name: 'Keep protected model' }))

    expect(card.querySelector('[data-matrix-chatgpt-training]')).toBeNull()
    expect(card.querySelector('[data-matrix-model-list]')).toBeTruthy()
    expect(confirm).not.toHaveBeenCalled()
    expect(writeSubscription).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
  })

  it.each([
    ['already confirmed for this wording', training({ current: true, confirmedAt: 1 })],
    ['an account whose assistants never touch Google', training({ required: false })]
  ])('does not ask when %s', async (_name, status) => {
    const { confirm, writeSubscription } = setup(status)
    const card = await pickSol()

    await waitFor(() => expect(writeSubscription).toHaveBeenCalledWith(AGENT, 'chatgpt_plan', 'gpt-6-sol', 'medium'))
    expect(card.querySelector('[data-matrix-chatgpt-training]')).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('a changed relay connection re-reads, unticks and asks again for the new one; a failure stays calm', async () => {
    const NEXT = '0a1b2c3d-0000-4000-8000-00000000000b'

    const confirm = vi.fn<NonNullable<MatrixSubscriptionsBridge['confirmChatGptTraining']>>()
      .mockResolvedValueOnce({ status: 'stale' })
      .mockResolvedValueOnce({ status: 'unavailable' })

    const { subscriptions, writeSubscription } = setup(training(), confirm)
    const card = await pickSol()

    const step = await waitFor(() => card.querySelector<HTMLElement>('[data-matrix-chatgpt-training]')!)
    subscriptions.chatGptTraining.mockResolvedValue(training({ connectionId: NEXT }))
    fireEvent.click(within(step).getByRole('checkbox'))
    fireEvent.click(within(step).getByRole('button', { name: 'Confirm and use ChatGPT' }))

    await waitFor(() => expect(step.querySelector('[data-matrix-chatgpt-training-notice="stale"]')).toBeTruthy())
    expect(within(step).getByRole('checkbox').getAttribute('aria-checked')).toBe('false')

    fireEvent.click(within(step).getByRole('checkbox'))
    fireEvent.click(within(step).getByRole('button', { name: 'Confirm and use ChatGPT' }))
    await waitFor(() => expect(confirm).toHaveBeenLastCalledWith(NEXT))
    await waitFor(() => expect(step.querySelector('[data-matrix-chatgpt-training-notice="failed"]')).toBeTruthy())
    expect(step.textContent).toContain('Your model hasn’t changed.')
    expect(writeSubscription).not.toHaveBeenCalled()
  })

  it('a failed read asks for nothing and offers the existing retry, never a silent pick', async () => {
    const { writeSubscription, subscriptions } = setup(training())
    subscriptions.chatGptTraining.mockRejectedValue(new Error('offline'))
    const card = await pickSol()

    await waitFor(() => expect(card.querySelector('[data-matrix-model-retry]')).toBeTruthy())
    expect(card.querySelector('[data-matrix-chatgpt-training]')).toBeNull()
    expect(writeSubscription).not.toHaveBeenCalled()
  })

  it('reads the exact Vietnamese wording', async () => {
    setup(training(), undefined, 'vi')
    const card = await pickSol(/^Mô hình: GPT-6 Luna$/)

    const step = await waitFor(() => card.querySelector<HTMLElement>('[data-matrix-chatgpt-training]')!)
    expect(step.textContent).toContain('Tôi đã tắt ‘Improve the model for everyone’ trong ChatGPT → Settings → Data controls.')
    expect(step.textContent).toContain(
      'Việc này cho phép trợ lý dùng gói ChatGPT của bạn với dữ liệu Google. Hãy giữ cài đặt này ở trạng thái tắt. Nếu bật lại, hãy thu hồi xác nhận trong Kết nối.'
    )
    expect(step.textContent).toContain('Gửi dữ liệu Google của trợ lý này đến OpenAI để trả lời yêu cầu của bạn.')
    expect(within(step).getByRole('button', { name: 'Xác nhận và dùng ChatGPT' })).toBeTruthy()
    expect(within(step).getByRole('button', { name: 'Giữ mô hình được bảo vệ' })).toBeTruthy()
  })
})

describe('standard managed cloud conversation effort', () => {
  it.each(['nguyet-thuc', 'nhat-thuc'] as const)('uses the cloud offer and saves effort without a placed home: %s', async model => {
    const { command } = picker({ ...ROOM, effort: 'low' }, {
      managed: true, cloud: true, here: 'cloud',
      cloudChoice: { offered: ['nguyet-thuc', 'nhat-thuc'], current: model, effort: 'medium',
        models: [{ alias: model, efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }] }
    })

    const card = await open(model === 'nguyet-thuc' ? 'Model: GPT-6 Luna' : 'Model: GPT-6.1 Sol')
    const column = card.querySelector('[data-matrix-model-effort-column]')!
    expect(column).not.toBeNull()
    expect(column.querySelector('[data-effort-level="Medium"]')?.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(column.querySelector<HTMLElement>('[data-effort-level="High"]')!)
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'setModel', roomId: ROOM.id, effort: 'high' }))
    expect(column.querySelector('[data-effort-level="High"]')?.getAttribute('aria-checked')).toBe('true')
  })
})

it('undoes a refused managed cloud effort write', async () => {
  const command = vi.fn(async () => ({ status: 'refused' }))
  picker(ROOM, { managed: true, cloud: true, here: 'cloud', bridge: { command },
    cloudChoice: { offered: ['nguyet-thuc'], current: 'nguyet-thuc', effort: 'low',
      models: [{ alias: 'nguyet-thuc', efforts: ['low', 'high'] }] } })
  // The saved level is not the model's default, so the chip names it after the model (T3's trigger).
  const card = await open('Model: GPT-6 Luna · Low')
  fireEvent.click(card.querySelector<HTMLElement>('[data-effort-level="High"]')!)
  await waitFor(() => expect(command).toHaveBeenCalled())
  await waitFor(() => expect(card.querySelector('[data-effort-level="Low"]')?.getAttribute('aria-checked')).toBe('true'))
  expect(card.querySelector('[data-effort-level="Medium"]')).toBeNull()
})

describe('relay R1: plan rows from the relay view-model (lane U1)', () => {
  const AGENT = '00000000-0000-4000-8000-bd7662a5eeb4'

  const account = (presence: 'online' | 'offline') => ({
    catalog: vi.fn(async () => ({ destination: 'this_mac' as const, providers: [] })),
    status: vi.fn(async () => ({
      scope: 'account' as const,
      providers: [
        {
          id: 'openai-codex' as const,
          connected: true,
          localConnected: false,
          models: ['gpt-6-sol'],
          relay: { state: 'enabled' as const, thisMac: false, revision: 4, presence }
        },
        { id: 'opencode-go' as const, connected: false }
      ]
    })),
    startChatGpt: vi.fn(async () => ({ status: 'cancelled' as const })),
    pollChatGpt: vi.fn(async () => ({ status: 'pending' as const })),
    cancelChatGpt: vi.fn(async () => undefined),
    disconnectChatGpt: vi.fn(async () => undefined),
    connectOpenCode: vi.fn(async () => ({ status: 'applied' as const })),
    disconnectOpenCode: vi.fn(async () => undefined)
  })

  const relayPicker = (
    view: MatrixModelPickerRelay['view'],
    presence: 'online' | 'offline' = 'offline',
    options: { select?: MatrixModelPickerRelay['select']; work?: Partial<MatrixUiBridge['work']> } = {}
  ) => {
    const select = vi.fn(options.select ?? (async (_model: string) => ({ status: 'saved' })))
    const fix = vi.fn()
    const writeSubscription = vi.fn(async () => ({ status: 'saved' as const }))

    picker(ROOM, {
      agentPrincipal: AGENT,
      bridge: {
        ...(options.work ? { work: options.work } : {}),
        subscriptions: account(presence),
        modelDestinations: {
          read: vi.fn(async () => undefined),
          write: vi.fn(async () => ({ status: 'saved' as const })),
          writeSubscription,
          cap: vi.fn(async () => ({ status: 'saved' as const }))
        }
      } as unknown as Partial<MatrixUiBridge>,
      cloud: true,
      cloudChoice: { offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nguyet-thuc' },
      local: true,
      managed: true,
      workRelay: [{ view, select, fix, models: [{ id: 'gpt-6-sol', displayName: 'GPT-6 Sol' }] }]
    })

    return { fix, select, writeSubscription }
  }

  it('lets the owner pick a plan model while its Mac is offline (RT4), through the relay selection only', async () => {
    const { select, writeSubscription } = relayPicker({ plan: 'codex', rows: 'selectable' }, 'offline')
    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())

    fireEvent.click(rail(card, 'openai-codex'))
    expect(disabledRow(row(card, SOL_ROUTE))).toBe(false)
    expect(within(card).queryByText(/offline|Proton|relay|Your plan works in Work/u)).toBeNull()

    fireEvent.click(row(card, SOL_ROUTE))
    await waitFor(() => expect(select).toHaveBeenCalledWith('gpt-6-sol'))
    expect(writeSubscription).not.toHaveBeenCalled()
  })

  it.each([
    ['connect', 'Not connected on any of your Macs', 'Connect'],
    ['allow', 'Not allowed for this assistant yet', 'Allow']
  ] as const)('greys the rows when no Mac can serve the plan (%s): one line, the one fixing action', async (greyed, line, action) => {
    const { fix, select } = relayPicker({ plan: 'codex', rows: 'greyed', greyed, fix: greyed })
    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    fireEvent.click(rail(card, 'openai-codex'))

    expect(disabledRow(row(card, SOL_ROUTE))).toBe(true)
    expect(within(card).getAllByText(line)).toHaveLength(1)
    fireEvent.click(row(card, SOL_ROUTE))
    expect(select).not.toHaveBeenCalled()

    fireEvent.click(within(card).getByRole('button', { name: action }))
    expect(fix).toHaveBeenCalledWith(greyed)
  })

  it('greys an assistant that holds Google with one line and no action (O1)', async () => {
    relayPicker({ plan: 'codex', rows: 'greyed', greyed: 'google' })
    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    fireEvent.click(rail(card, 'openai-codex'))

    const note = card.querySelector<HTMLElement>('[data-matrix-model-note]')!
    expect(note.textContent).toBe('Not yet for assistants that use Google')
    expect(note.querySelector('[data-matrix-model-note-action]')).toBeNull()
  })

  it('names the selected plan model on the chip and warns in red at its limit, never with a cost', () => {
    relayPicker({ plan: 'codex', rows: 'selectable', currentModel: 'gpt-6-sol', chip: { kind: 'limit' } })

    const chip = screen.getByRole('button', { name: 'Model: GPT-6 Sol · ChatGPT limit reached' })
    expect(chip.querySelector('[data-matrix-model-warning]')?.getAttribute('style')).toContain('var(--ak-danger)')
    expect(chip.dataset.matrixModelUnavailable).toBe('relay_limit')
    expect(chip.textContent).not.toMatch(/Proton|\$/u)
  })

  it('a pick that needs the allow first is not saved: one click allows, then saves it (never dropped)', async () => {
    const allowed = { state: 'on' as const, alsoWhenScheduled: true, revision: 5, grantedAt: 1, pausedPlans: [] }
    const setAccountConsent = vi.fn(async () => allowed)
    const selectRelay = vi.fn(async (_agent: string, model: string, plan: 'codex') => ({ provider: 'atum-work' as const, plan, model, revision: 4 }))
    const pendingSelection = { principal: AGENT, plan: 'codex' as const, model: 'gpt-6-sol' }
    const { select } = relayPicker({ plan: 'codex', rows: 'selectable' }, 'offline', {
      select: async () => ({ status: 'needs_consent', needsConsent: true, consentProblem: 'revoked', pendingSelection }),
      work: { setAccountConsent, selectRelay } as never
    })
    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    fireEvent.click(rail(card, 'openai-codex'))
    fireEvent.click(row(card, SOL_ROUTE))
    await waitFor(() => expect(select).toHaveBeenCalledWith('gpt-6-sol'))

    expect(await within(card).findByText('Your AI plans are turned off for your assistants.')).toBeTruthy()
    expect(card.querySelector('[data-matrix-model-retry]')).toBeNull()
    // Not saved yet: the chip still names what answers now.
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
    expect(selectRelay).not.toHaveBeenCalled()

    await act(async () => fireEvent.click(within(card).getByRole('button', { name: 'Allow & use GPT-6 Sol' })))
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })
    expect(selectRelay).toHaveBeenCalledExactlyOnceWith(AGENT, 'gpt-6-sol', 'codex', undefined)
    expect(within(card).getByRole('status').textContent).toBe('Allowed. Your assistant uses GPT-6 Sol now.')
    resetWorkAccountConsent()
  })

  it('a saved pick that still needs the allow asks for it in one click', async () => {
    const allowed = { state: 'on' as const, alsoWhenScheduled: true, revision: 5, grantedAt: 1, pausedPlans: [] }
    const setAccountConsent = vi.fn(async () => allowed)
    const { select } = relayPicker({ plan: 'codex', rows: 'selectable' }, 'offline', {
      select: async () => ({ status: 'saved', needsConsent: true, consentProblem: 'revoked' }),
      work: { setAccountConsent }
    })
    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    fireEvent.click(rail(card, 'openai-codex'))
    fireEvent.click(row(card, SOL_ROUTE))
    await waitFor(() => expect(select).toHaveBeenCalledWith('gpt-6-sol'))

    expect(await within(card).findByText('Your AI plans are turned off for your assistants.')).toBeTruthy()
    expect(card.querySelector('[data-matrix-model-retry]')).toBeNull()

    await act(async () => fireEvent.click(within(card).getByRole('button', { name: 'Allow & use GPT-6 Sol' })))
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })
    expect(within(card).getByRole('status').textContent).toBe('Allowed. Your assistant uses GPT-6 Sol now.')
    resetWorkAccountConsent()
  })

  it('a saved pick that needs nothing asks nothing', async () => {
    const { select } = relayPicker({ plan: 'codex', rows: 'selectable' })
    const card = await open('Model: GPT-6 Luna')
    await waitFor(() => expect(rail(card, 'openai-codex')).toBeTruthy())
    fireEvent.click(rail(card, 'openai-codex'))
    fireEvent.click(row(card, SOL_ROUTE))
    await waitFor(() => expect(select).toHaveBeenCalled())

    expect(card.querySelector('[data-matrix-model-consent]')).toBeNull()
  })

  it('keeps the chip plain while the selected plan can answer', () => {
    relayPicker({ plan: 'codex', rows: 'selectable', currentModel: 'gpt-6-sol' })
    const chip = screen.getByRole('button', { name: 'Model: GPT-6 Sol' })
    expect(chip.querySelector('[data-matrix-model-warning]')).toBeNull()
  })
})

describe('the agent picker as Work’s: Macs on plan rows and the plan’s thinking level', () => {
  const AGENT = '00000000-0000-4000-8000-bd7662a5ee01'
  const SOL = 'openai-codex:gpt-6-sol'
  const laptop = { id: '00000000-0000-4000-8000-0000000000a1', name: 'MacBook Air', kind: 'laptop' as const, online: true }
  const mini = { id: '00000000-0000-4000-8000-0000000000a2', name: 'Mac mini', kind: 'mac-mini' as const, online: false }
  let scopeCount = 0

  const plansWith = (extra: Partial<WorkAgentPlans> = {}): WorkAgentPlans => ({
    published: true,
    plans: { codex: { state: 'connected', models: [{ id: 'gpt-6-sol', displayName: 'GPT-6 Sol',
      efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }] } },
    selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', revision: 2 },
    ...extra
  })

  const mount = (
    plans: WorkAgentPlans,
    surfaces: readonly ('composer' | 'card')[] = ['composer'],
    extraWork: Partial<NonNullable<MatrixUiBridge['work']>> = {}
  ) => {
    const selectRelay = vi.fn(async (_agent: string, model: string, plan: 'codex', effort?: 'low' | 'medium' | 'high') =>
      ({ provider: 'atum-work' as const, plan, model, ...(effort ? { effort } : {}), revision: 3 }) as WorkRelaySelectionForTest)

    window.atumMatrix = {
      command: vi.fn(async () => null),
      work: { readAgentPlans: vi.fn(async () => plans), selectRelay, ...extraWork } as unknown as NonNullable<MatrixUiBridge['work']>
    } as unknown as MatrixUiBridge

    const shared = {
      agentPrincipal: AGENT,
      cloud: true,
      cloudChoice: { offered: ['default' as const], current: 'default' as const, revision: 1 },
      disabled: false,
      fail: vi.fn(),
      here: 'cloud' as const,
      // One store entry per test: the shared plan view is keyed by account scope and agent.
      preferenceScope: `account:machines-${++scopeCount}`
    }

    render(
      <I18nProvider configClient={null} initialLocale="en">
        {surfaces.map(surface =>
          surface === 'composer' ? (
            <div data-surface="composer" key={surface}><MatrixModelPicker {...shared} room={ROOM} /></div>
          ) : (
            // The assistant card's Model row: the same picker behind the card's own row.
            <div data-surface="card" key={surface}>
              <MatrixModelPicker
                {...shared}
                room={{ ...ROOM, id: 'assistant-card:agent:cloud' }}
                trigger={answering => (
                  <button data-card-model-row type="button">
                    {[answering.plan, answering.effort].filter(Boolean).join(' · ') || 'Model'}
                  </button>
                )}
              />
            </div>
          )
        )}
      </I18nProvider>
    )

    return { selectRelay }
  }

  const openOn = async (trigger: HTMLElement, provider = 'openai-codex') => {
    fireEvent.click(trigger)
    const card = await screen.findByRole('dialog', { name: 'Model' })
    await waitFor(() => expect(rail(card, provider)).toBeTruthy())
    fireEvent.click(rail(card, provider))

    return card
  }

  const icons = (card: HTMLElement, id: string) =>
    Array.from(row(card, id).querySelectorAll<SVGElement>('[data-matrix-model-machine]')).map(icon => ({
      kind: icon.dataset.matrixModelMachineKind,
      online: icon.dataset.matrixModelMachineOnline
    }))

  it('marks a plan model with one icon per Mac that serves it, the Mac that is off dimmed, and says so in words', async () => {
    mount(plansWith({ machines: { codex: [laptop, mini] } }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Model: GPT-6 Sol/ })).toBeTruthy())
    const card = await openOn(screen.getByRole('button', { name: /^Model: GPT-6 Sol/ }))

    expect(icons(card, SOL)).toEqual([{ kind: 'laptop', online: 'true' }, { kind: 'mac-mini', online: 'false' }])
    expect(row(card, SOL).querySelector('[data-matrix-model-machine-online="false"]')?.getAttribute('class')).toContain('opacity-40')
    expect(row(card, SOL).textContent).toContain('MacBook Air is on · Mac mini is off')
    // Any Mac that is on can answer, so the row stays a choice.
    expect(disabledRow(row(card, SOL))).toBe(false)
  })

  it('greys a plan model when every Mac that serves it is off, with one short line', async () => {
    mount(plansWith({ selection: null, machines: { codex: [{ ...laptop, online: false }, mini] } }))
    const card = await openOn(await screen.findByRole('button', { name: /^Model:/ }))

    expect(disabledRow(row(card, SOL))).toBe(true)
    expect(within(card).getAllByText('Your Macs are off')).toHaveLength(1)
    expect(icons(card, SOL).map(icon => icon.online)).toEqual(['false', 'false'])
  })

  it('shows only the Macs that list the model', async () => {
    mount(plansWith({ machines: { codex: [{ ...laptop, models: ['gpt-6-sol'] }, { ...mini, online: true, models: ['other-model'] }] } }))
    const card = await openOn(await screen.findByRole('button', { name: /^Model: GPT-6 Sol/ }))

    expect(icons(card, SOL)).toEqual([{ kind: 'laptop', online: 'true' }])
  })

  it('offers the plan model’s thinking levels once the platform keeps one, and saves a level with the same model', async () => {
    const { selectRelay } = mount(plansWith({
      efforts: ['low', 'medium', 'high'],
      selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', effort: 'low', revision: 2 }
    }))

    // T3's trigger: a level other than the default follows the model's name.
    const chip = await screen.findByRole('button', { name: 'Model: GPT-6 Sol · Low' })
    const card = await openOn(chip)
    const column = card.querySelector<HTMLElement>('[data-matrix-model-effort-column]')!

    expect(column.querySelector('[data-matrix-model-effort-model]')?.textContent).toBe('6 Sol')
    expect(column.querySelector('[data-effort-level="Low"]')?.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(column.querySelector<HTMLElement>('[data-effort-level="High"]')!)
    await waitFor(() => expect(selectRelay).toHaveBeenCalledWith(AGENT, 'gpt-6-sol', 'codex', 'high'))
    await waitFor(() =>
      expect(column.querySelector('[data-effort-level="High"]')?.getAttribute('aria-checked')).toBe('true'))
  })

  it('a thinking level that needs the allow first is not saved: one click turns the paused plan back on and saves the level', async () => {
    // The account is on for chats only, with ChatGPT paused: resuming it must keep routines off.
    const readAccountConsent = vi.fn(async () => ({
      state: 'on' as const, alsoWhenScheduled: false, revision: 5, grantedAt: 1, pausedPlans: ['codex' as const]
    }))
    const setAccountConsent = vi.fn(async () => ({ state: 'on' as const, alsoWhenScheduled: false, revision: 6, grantedAt: 1, pausedPlans: [] }))
    const { selectRelay } = mount(
      plansWith({
        efforts: ['low', 'medium', 'high'],
        selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', effort: 'low', revision: 2 }
      }),
      ['composer'],
      { readAccountConsent, setAccountConsent }
    )
    selectRelay.mockResolvedValueOnce({
      provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', effort: 'high', revision: 0,
      needsConsent: true, consentProblem: 'plan_paused',
      pendingSelection: { principal: AGENT, plan: 'codex', model: 'gpt-6-sol', effort: 'high' }
    })

    const card = await openOn(await screen.findByRole('button', { name: 'Model: GPT-6 Sol · Low' }))
    const column = card.querySelector<HTMLElement>('[data-matrix-model-effort-column]')!
    fireEvent.click(column.querySelector<HTMLElement>('[data-effort-level="High"]')!)

    expect(await within(card).findByText('ChatGPT is paused for your assistants.')).toBeTruthy()
    // Not saved: the level stays as it was.
    expect(column.querySelector('[data-effort-level="Low"]')?.getAttribute('aria-checked')).toBe('true')

    await act(async () => fireEvent.click(within(card).getByRole('button', { name: 'Turn ChatGPT back on & use GPT-6 Sol' })))
    expect(readAccountConsent).toHaveBeenCalled()
    expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: false, resumePlan: 'codex' })
    expect(selectRelay).toHaveBeenLastCalledWith(AGENT, 'gpt-6-sol', 'codex', 'high')
    expect(within(card).getByRole('status').textContent).toBe('Allowed. Your assistant uses GPT-6 Sol now.')
    await waitFor(() => expect(column.querySelector('[data-effort-level="High"]')?.getAttribute('aria-checked')).toBe('true'))
    resetWorkAccountConsent()
  })

  it('offers the selected Claude model’s native default and Max, with no unsupported choices', async () => {
    const { selectRelay } = mount(plansWith({
      efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      plans: { claude: { state: 'connected', models: [{
        id: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5', efforts: ['high', 'xhigh', 'max'], defaultEffort: 'high'
      }] } },
      selection: { provider: 'atum-work', plan: 'claude', model: 'claude-sonnet-5-5', revision: 2 }
    }))
    const card = await openOn(await screen.findByRole('button', { name: 'Model: Sonnet 5.5' }), 'claude-plan')
    expect(card.querySelector('[data-effort-level="High"]')?.getAttribute('aria-checked')).toBe('true')
    expect(card.querySelector('[data-effort-level="Medium"]')).toBeNull()
    expect(card.querySelector('[data-effort-level="Extra High"]')).toBeTruthy()
    fireEvent.click(card.querySelector<HTMLElement>('[data-effort-level="Max"]')!)
    await waitFor(() => expect(selectRelay).toHaveBeenCalledWith(AGENT, 'claude-sonnet-5-5', 'claude', 'max'))
  })

  it('keeps another Mac’s model unavailable when the selected plan is pinned', async () => {
    const { selectRelay } = mount(plansWith({
      plans: { codex: { state: 'connected', models: [
        { id: 'gpt-6-sol', displayName: 'GPT-6 Sol' }, { id: 'other-model', displayName: 'Other Model' }
      ] } },
      machines: { codex: [
        { ...laptop, models: ['gpt-6-sol'] }, { ...mini, online: true, models: ['other-model'] }
      ] },
      selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', deviceServiceId: laptop.id, revision: 2 }
    }))
    const card = await openOn(await screen.findByRole('button', { name: /Model: GPT-6 Sol/u }))
    const other = row(card, 'openai-codex:other-model')

    expect(disabledRow(other)).toBe(true)
    expect(other.textContent).toContain('This Mac doesn’t offer this model')
    expect(other.textContent).not.toContain('Your Macs are off')
    fireEvent.click(other)
    expect(selectRelay).not.toHaveBeenCalled()
  })

  it('identifies unsupported saved Medium and restores the default without specifying Max', async () => {
    const { selectRelay } = mount(plansWith({
      efforts: ['low', 'medium', 'high', 'max'],
      plans: { codex: { state: 'connected', models: [{
        id: 'gpt-6-sol', displayName: 'GPT-6 Sol', efforts: ['low', 'max'], defaultEffort: 'max'
      }] } },
      selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', effort: 'medium', revision: 2 }
    }))
    const card = await openOn(await screen.findByRole('button', { name: /Model: GPT-6 Sol/u }))
    const defaultButton = within(card).getByRole('button', { name: 'Use model default' })

    expect(within(card).getByRole('status').textContent).toContain('doesn’t offer Medium')
    expect(card.querySelector('[data-effort-level="Max"]')?.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(defaultButton)
    await waitFor(() => expect(selectRelay).toHaveBeenCalledExactlyOnceWith(AGENT, 'gpt-6-sol', 'codex'))
    await waitFor(() => expect(card.querySelector('[data-effort-level="Max"]')?.getAttribute('aria-checked')).toBe('true'))
  })

  it('offers no thinking column for Hydrogen when its model advertises no levels', async () => {
    mount(plansWith({
      efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      plans: { antigravity: { state: 'connected', models: [{ id: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen' }] } },
      selection: { provider: 'atum-work', plan: 'antigravity', model: 'gemini-4-hydrogen', revision: 2 }
    }))
    const card = await openOn(await screen.findByRole('button', { name: 'Model: Gemini 4 Hydrogen' }), 'antigravity')
    expect(card.querySelector('[data-matrix-model-effort-column]')).toBeNull()
  })

  it('offers no thinking column for a plan model while the platform keeps no level', async () => {
    mount(plansWith())
    const card = await openOn(await screen.findByRole('button', { name: 'Model: GPT-6 Sol' }))

    expect(card.querySelector('[data-matrix-model-effort-column]')).toBeNull()
  })

  it('is one picker for the composer chip and the assistant card’s Model row: same name, level and Macs', async () => {
    mount(plansWith({
      efforts: ['low', 'medium', 'high'],
      machines: { codex: [laptop, mini] },
      selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-sol', effort: 'high', revision: 2 }
    }), ['composer', 'card'])

    const cardRow = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-card-model-row]')!
      expect(found.textContent).toBe('GPT-6 Sol · High')

      return found
    })

    expect(screen.getByRole('button', { name: 'Model: GPT-6 Sol · High' })).toBeTruthy()

    const card = await openOn(cardRow)
    expect(icons(card, SOL)).toEqual([{ kind: 'laptop', online: 'true' }, { kind: 'mac-mini', online: 'false' }])
    expect(card.querySelector('[data-effort-level="High"]')?.getAttribute('aria-checked')).toBe('true')
  })
})

describe('Slice 2 Desktop 0 ms SWR first paint, fresh-cache deduplication, push invalidation, and explicit error/retry', () => {
  const swrAgent = '00000000-0000-4000-8000-00000000a201'

  it('paints the durable SWR model face at 0 ms with zero skeleton hold even while Work is starting and readAgentPlans is pending', async () => {
    bindModelNamesAccount('@swr-owner:atum.test')
    keepAgentModelFace(swrAgent, {
      displayName: 'Claude Opus 5.5 · High',
      provider: 'claude-plan',
      providerLabel: 'Claude',
      plan: 'claude',
      model: 'claude-opus-5-5',
      effort: 'High',
      selectionRevision: 4
    })

    // Cold launch: Work sidecar is still starting and readAgentPlans has not resolved yet.
    $work.set({ view: 'starting', plansReady: false, protons: 'ok' })
    const pendingRead = deferred<WorkAgentPlans>()
    const readAgentPlans = vi.fn(() => pendingRead.promise)

    picker(ROOM, {
      cloud: true,
      here: 'cloud',
      agentPrincipal: swrAgent,
      preferenceScope: 'account:@swr-owner:atum.test',
      cloudChoice: { offered: ['default'], current: 'default', revision: 1 },
      bridge: { work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']> }
    })

    // Frame 0 (0 ms): durable SWR face paints immediately with zero pulsing skeleton!
    const chip = screen.getByRole('button', { name: 'Model: Claude Opus 5.5 · High' })
    expect(chip.querySelector('[data-matrix-model-loading]')).toBeNull()
    // Beside Claude's mark the chip reads T3's short name; its accessible name keeps the full one.
    expect(chip.textContent).toBe('Opus 5.5 · High')

    // Background live bootstrap resolves and seamlessly reconciles.
    await act(async () => {
      pendingRead.resolve({
        published: true,
        plans: {
          claude: {
            state: 'connected',
            models: [{ id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5', efforts: ['low', 'medium', 'high'] }]
          }
        },
        efforts: ['low', 'medium', 'high'],
        selection: { provider: 'atum-work', plan: 'claude', model: 'claude-opus-5-5', effort: 'high', revision: 4 }
      })
    })
    act(() => { $work.set({ view: 'ready', plansReady: true, planStatusRevision: 1, protons: 'ok' }) })

    expect(await screen.findByRole('button', { name: 'Model: Claude Opus 5.5 · High' })).toBeTruthy()
  })

  it('skips redundant re-fetches on open/focus while cache is fresh, and refreshes immediately on bootstrap-updated push', async () => {
    bindModelNamesAccount('@swr-owner:atum.test')
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    let currentModel = 'claude-opus-5-5'
    const readAgentPlans = vi.fn(async (): Promise<WorkAgentPlans> => ({
      published: true,
      plans: {
        claude: { state: 'connected', models: [{ id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }] },
        codex: { state: 'connected', models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra' }] }
      },
      selection: currentModel === 'claude-opus-5-5'
        ? { provider: 'atum-work', plan: 'claude', model: 'claude-opus-5-5', revision: 2 }
        : { provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-astra', revision: 3 }
    }))

    picker(ROOM, {
      cloud: true,
      here: 'cloud',
      agentPrincipal: swrAgent,
      preferenceScope: 'account:@swr-owner:atum.test',
      cloudChoice: { offered: ['default'], current: 'default', revision: 1 },
      bridge: { work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']> }
    })

    await screen.findByRole('button', { name: 'Model: Claude Opus 5.5' })
    expect(readAgentPlans).toHaveBeenCalledTimes(1)

    // Opening popover and focusing window while fresh within 30 s triggers ZERO redundant fetches.
    const card = await open('Model: Claude Opus 5.5')
    fireEvent.focus(window)
    fireEvent.keyDown(card, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Model' })).toBeNull())
    expect(readAgentPlans).toHaveBeenCalledTimes(1)

    // Main pushes `matrix:work:bootstrap-updated` -> immediate refresh reconciles new model.
    currentModel = 'gpt-6.2-astra'
    act(() => {
      invalidateAgentPlansFreshness([swrAgent])
      $workBootstrapRevision.set($workBootstrapRevision.get() + 1)
    })

    await screen.findByRole('button', { name: 'Model: GPT-6.2 Astra' })
    expect(readAgentPlans).toHaveBeenCalledTimes(2)
  })

  it('surfaces an explicit error/retry banner without swallowing refresh failures into empty state', async () => {
    bindModelNamesAccount('@swr-owner:atum.test')
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    let failNext = true
    const readAgentPlans = vi.fn(async (): Promise<WorkAgentPlans> => {
      if (failNext) {
        return { published: false, plans: {}, selection: null, status: 'error', errorCode: 'bootstrap_503' }
      }

      return {
        published: true,
        plans: { codex: { state: 'connected', models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra' }] } },
        selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-astra', revision: 5 },
        status: 'ok'
      }
    })

    picker(ROOM, {
      cloud: true,
      here: 'cloud',
      agentPrincipal: swrAgent,
      preferenceScope: 'account:@swr-owner:atum.test',
      cloudChoice: { offered: ['default'], current: 'default', revision: 1 },
      bridge: { work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']> }
    })

    const chip = await screen.findByRole('button', { name: /Model:/ })
    fireEvent.click(chip)
    const card = await screen.findByRole('dialog', { name: 'Model' })
    const alert = card.querySelector('[data-matrix-plans-error="error"]')
    expect(alert).toBeTruthy()

    failNext = false
    fireEvent.click(within(alert as HTMLElement).getByRole('button'))
    await screen.findByRole('button', { name: 'Model: GPT-6.2 Astra' })
  })

  it('P1-6: renders visible Retry at 4 s on a stalled cold read, keeps the chip neutral while Work starts, and recovers on Retry click', async () => {
    vi.useFakeTimers()
    try {
      bindModelNamesAccount('@cold-owner:atum.test')
      $work.set({ view: 'starting', plansReady: false, protons: 'ok' })
      let attempt = 0
      const pendingFirst = deferred<WorkAgentPlans>()
      const pendingSecond = deferred<WorkAgentPlans>()
      const readAgentPlans = vi.fn(() => (++attempt === 1 ? pendingFirst.promise : pendingSecond.promise))

      picker(ROOM, {
        cloud: true,
        here: 'cloud',
        agentPrincipal: '00000000-0000-4000-8000-00000000a299',
        preferenceScope: 'account:@cold-owner:atum.test',
        cloudChoice: { offered: ['default'], current: 'default', revision: 1 },
        bridge: { work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']> }
      })

      // Before 4 s: pulsing skeleton is visible and Retry is not yet shown.
      const chip = screen.getByRole('button', { name: 'Model' })
      expect(chip.querySelector('[data-matrix-model-loading]')).toBeTruthy()
      expect(window.document.querySelector('[data-matrix-plans-retry]')).toBeNull()

      await act(async () => {
        vi.advanceTimersByTime(3_999)
      })
      expect(chip.querySelector('[data-matrix-model-loading]')).toBeTruthy()
      expect(window.document.querySelector('[data-matrix-plans-retry]')).toBeNull()

      // At 4 s the explicit Retry renders, but while Work is still starting the chip itself stays neutral: the pulse,
      // no red mark and no "Models unavailable" (REQ-COLD-BOOT-RELAY-MODEL-ERROR-P0, review R2 P1-3).
      await act(async () => {
        vi.advanceTimersByTime(1)
      })
      expect(chip.querySelector('[data-matrix-model-loading]')).toBeTruthy()
      expect(chip.querySelector('[data-matrix-model-warning]')).toBeNull()
      expect(chip.hasAttribute('data-matrix-model-unavailable')).toBe(false)
      expect(chip.textContent).not.toContain('Models unavailable')
      await act(async () => {
        vi.advanceTimersByTime(20_000)
      })
      expect(chip.querySelector('[data-matrix-model-warning]')).toBeNull()
      const retryButton = window.document.querySelector<HTMLButtonElement>('[data-matrix-plans-retry]')
      expect(retryButton).toBeTruthy()
      expect(retryButton?.textContent).toBe('Try again')

      // Clicking Retry initiates a fresh read and resolves cleanly to the live model.
      fireEvent.click(retryButton!)
      expect(readAgentPlans).toHaveBeenCalledTimes(2)
      await act(async () => {
        pendingSecond.resolve({
          published: true,
          plans: { codex: { state: 'connected', models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra' }] } },
          selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-astra', revision: 8 },
          status: 'ok'
        })
      })
      act(() => { $work.set({ view: 'ready', plansReady: true, planStatusRevision: 1, protons: 'ok' }) })

      expect(screen.getByRole('button', { name: 'Model: GPT-6.2 Astra' })).toBeTruthy()
      expect(window.document.querySelector('[data-matrix-plans-retry]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('R2 P1-6a: cold settled failure keeps inline Retry visible and clickable until recovery', async () => {
    bindModelNamesAccount('@cold-settled-owner:atum.test')
    let attempt = 0
    const readAgentPlans = vi.fn(async (): Promise<WorkAgentPlans> => {
      if (++attempt === 1) {
        throw new Error('network_down')
      }

      return {
        published: true,
        plans: { codex: { state: 'connected', models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra' }] } },
        selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-astra', revision: 9 },
        status: 'ok'
      }
    })

    picker(ROOM, {
      cloud: true,
      here: 'cloud',
      agentPrincipal: '00000000-0000-4000-8000-00000000a298',
      preferenceScope: 'account:@cold-settled-owner:atum.test',
      cloudChoice: { offered: ['default'], current: 'default', revision: 1 },
      bridge: { work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']> }
    })

    // Cold read rejects and settles `agentPlans` to `null` with `status: 'error'`:
    // inline Retry MUST stay visible (not vanish when agentPlans leaves `undefined`).
    const retryButton = await waitFor(() => {
      const btn = window.document.querySelector<HTMLButtonElement>('[data-matrix-plans-retry]')
      expect(btn).toBeTruthy()

      return btn!
    })
    expect(retryButton.textContent).toBe('Try again')

    fireEvent.click(retryButton)
    expect(await screen.findByRole('button', { name: 'Model: GPT-6.2 Astra' })).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-plans-retry]')).toBeNull()
  })

  it('R2 P1-6b: preserves durable cached face when plans read settles with an error and no prior plans snapshot', async () => {
    const faceAgent = '00000000-0000-4000-8000-00000000a297'
    bindModelNamesAccount('@face-owner:atum.test')
    keepAgentModelFace(faceAgent, {
      displayName: 'Claude Opus 5.5 · High',
      provider: 'claude-plan',
      providerLabel: 'Claude',
      plan: 'claude',
      model: 'claude-opus-5-5',
      effort: 'High',
      selectionRevision: 6
    })

    const readAgentPlans = vi.fn(async (): Promise<WorkAgentPlans> => ({
      published: false,
      plans: {},
      selection: null,
      status: 'error',
      errorCode: 'bootstrap_503'
    }))

    picker(ROOM, {
      cloud: true,
      here: 'cloud',
      agentPrincipal: faceAgent,
      preferenceScope: 'account:@face-owner:atum.test',
      cloudChoice: { offered: ['default'], current: 'default', revision: 1 },
      bridge: { work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']> }
    })

    // Even after readAgentPlans settles with status: 'error' (agentPlans === null), the durable cached
    // face MUST stay rendered instead of being displaced by GPT-6 Luna!
    await waitFor(() => expect(readAgentPlans).toHaveBeenCalledTimes(1))
    const chip = screen.getByRole('button', { name: 'Model: Claude Opus 5.5 · High' })
    // Beside Claude's mark the chip reads T3's short name; its accessible name keeps the full one.
    expect(chip.textContent).toBe('Opus 5.5 · High')
    expect(chip.querySelector('[data-matrix-model-loading]')).toBeNull()

    // Popover still surfaces the explicit error/retry banner.
    fireEvent.click(chip)
    const card = await screen.findByRole('dialog', { name: 'Model' })
    expect(card.querySelector('[data-matrix-plans-error="error"]')).toBeTruthy()
  })
})

describe('REQ-COLD-BOOT-RELAY-MODEL-ERROR-P0: a relay plan is never an error before its availability is known (owner 2026-12-10)', () => {
  const agent = '00000000-0000-4000-8000-00000000c0b0'
  const SELECTION = { provider: 'atum-work', plan: 'claude', model: 'claude-sonnet-5-5', revision: 3 } as const
  const MODELS = [{ id: 'claude-sonnet-5-5', displayName: 'Claude Sonnet 5.5' }, { id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }]
  const SONNET_ROUTE = matrixModelRouteId('claude-plan', 'claude-sonnet-5-5')
  const air = { id: 'device-air', name: 'MacBook Air', kind: 'laptop' as const, online: true }
  const mini = { id: 'device-mini', name: 'Mac mini', kind: 'mac-mini' as const, online: true, thisMac: true as const }
  // A single-Mac owner on the Mac mini: Claude is connected here, but this Mac has not published yet (and so is off).

  const UNPUBLISHED: WorkAgentPlans = {
    published: false, plans: { claude: { state: 'connected', models: MODELS } }, selection: SELECTION,
    machines: { claude: [{ ...mini, online: false }] }, status: 'ok'
  }

  const PUBLISHED: WorkAgentPlans = { ...UNPUBLISHED, published: true, machines: { claude: [mini] } }
  let scopeCount = 0
  let scope = ''

  const mount = (readAgentPlans: () => Promise<WorkAgentPlans>) => {
    scope = `account:cold-boot-${++scopeCount}`

    return picker(ROOM, {
      cloud: true, here: 'cloud', agentPrincipal: agent, preferenceScope: scope,
      cloudChoice: { offered: ['default'], current: 'default', revision: 1 },
      bridge: { work: { readAgentPlans, selectRelay: vi.fn() } as unknown as NonNullable<MatrixUiBridge['work']> }
    })
  }

  const chip = () => screen.getByRole('button', { name: /^Model/ })

  const expectNoWarning = () => {
    expect(chip().querySelector('[data-matrix-model-warning]')).toBeNull()
    expect(chip().hasAttribute('data-matrix-model-unavailable')).toBe(false)
    expect(chip().getAttribute('aria-label')).not.toMatch(/unavailable|isn’t connected/u)
  }

  const expectWarning = (tip = 'Claude unavailable') => {
    expect(chip().dataset.matrixModelUnavailable).toBe('relay_greyed')
    expect(chip().querySelector('[data-matrix-model-warning]')).toBeTruthy()
    expect(chip().getAttribute('aria-label')).toContain(tip)
  }

  const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })
  const advance = (ms: number) => act(async () => { vi.advanceTimersByTime(ms) })

  /** The Mac mini's 0.20.72 cold boot: Work ready ~10 s after the chats, its first publication settling ~56 s after them. */
  const coldBoot = async (readAgentPlans: ReturnType<typeof vi.fn>) => {
    $work.set({ view: 'starting', plansReady: false, protons: 'ok' })
    mount(readAgentPlans as unknown as () => Promise<WorkAgentPlans>)
    await flush()
    expectNoWarning()

    await advance(10_000)
    await act(async () => { $work.set({ view: 'ready', plansReady: true, publicationPending: true, planStatusRevision: 1, protons: 'ok' }) })
    await flush()

    for (const step of [5_000, 15_000, 15_000, 11_000]) {
      await advance(step)
      await flush()
      expectNoWarning()
    }
  }

  it('(1) holds the chip neutral until a single Mac publishes ~62 s after boot, then shows ready with no unrelated re-render', async () => {
    vi.useFakeTimers()

    try {
      bindModelNamesAccount('@cold-boot:atum.test')
      keepAgentModelFace(agent, {
        displayName: 'Claude Sonnet 5.5', provider: 'claude-plan', providerLabel: 'Claude', plan: 'claude', model: 'claude-sonnet-5-5'
      })
      const readAgentPlans = vi.fn(async () => UNPUBLISHED)
      await coldBoot(readAgentPlans)
      expect(chip().textContent).toBe('Sonnet 5.5')

      // The attempt settles and published: main's projection drops `publicationPending` and bumps the revision.
      readAgentPlans.mockResolvedValue(PUBLISHED)
      await act(async () => { $work.set({ view: 'ready', plansReady: true, planStatusRevision: 2, protons: 'ok' }) })
      await flush()
      expectNoWarning()
      expect(chip().getAttribute('aria-label')).toBe('Model: Claude Sonnet 5.5')
    } finally {
      vi.useRealTimers()
    }
  })

  it('(1b) shows the neutral pulse on a first-ever boot through the same wait', async () => {
    vi.useFakeTimers()

    try {
      const readAgentPlans = vi.fn(async () => UNPUBLISHED)
      await coldBoot(readAgentPlans)
      expect(chip().querySelector('[data-matrix-model-loading]')).toBeTruthy()

      readAgentPlans.mockResolvedValue(PUBLISHED)
      await act(async () => { $work.set({ view: 'ready', plansReady: true, planStatusRevision: 2, protons: 'ok' }) })
      await flush()
      expect(chip().querySelector('[data-matrix-model-loading]')).toBeNull()
      expect(chip().getAttribute('aria-label')).toBe('Model: Claude Sonnet 5.5')
    } finally {
      vi.useRealTimers()
    }
  })

  it('(2) shows the warning once a failed publication attempt settles and the read after it lands', async () => {
    vi.useFakeTimers()

    try {
      const readAgentPlans = vi.fn(async () => UNPUBLISHED)
      await coldBoot(readAgentPlans)
      const reads = readAgentPlans.mock.calls.length

      await act(async () => { $work.set({ view: 'ready', plansReady: true, planStatusRevision: 2, protons: 'ok' }) })
      await flush()
      expect(readAgentPlans.mock.calls.length).toBeGreaterThan(reads)
      expectWarning()
    } finally {
      vi.useRealTimers()
    }
  })

  it('(2b) still ends in the warning when the publication never settles: the 120 s bound re-reads', async () => {
    vi.useFakeTimers()

    try {
      const readAgentPlans = vi.fn(async () => UNPUBLISHED)
      await coldBoot(readAgentPlans)
      await advance(WORK_PLAN_AVAILABILITY_WAIT_MS - 57_000)
      await flush()
      expectNoWarning()

      await advance(1_000)
      await flush()
      expectWarning()
    } finally {
      vi.useRealTimers()
    }
  })

  it('(3) never flashes a cached `published: false` at boot when this Mac is in fact published', async () => {
    const owner = '@cache-owner:atum.test'
    const key = agentPlansKey(`account:cold-boot-${scopeCount + 1}`, agent)
    window.localStorage.setItem(AGENT_PLANS_CACHE_KEY, JSON.stringify({
      schemaVersion: 1, accountKey: owner, updatedAt: Date.now(), entries: { [key]: { value: UNPUBLISHED, confirmedAt: Date.now() - 60_000 } }
    }))
    bindAgentPlansAccount(owner)
    $work.set({ view: 'ready', plansReady: true, protons: 'ok' })
    const live = deferred<WorkAgentPlans>()
    mount(() => live.promise)

    await waitFor(() => expect(chip().getAttribute('aria-label')).toMatch(/^Model/u))
    expectNoWarning()

    await act(async () => live.resolve(PUBLISHED))
    expectNoWarning()
    expect(chip().getAttribute('aria-label')).toBe('Model: Claude Sonnet 5.5')
  })

  it('(5) keeps the warning for a selection pinned to an offline Mac while this Mac is published, without waiting on this Mac', async () => {
    $work.set({ view: 'ready', plansReady: true, publicationPending: true, deviceServiceId: 'device-mini', protons: 'ok' })
    mount(async () => ({
      ...PUBLISHED, selection: { ...SELECTION, deviceServiceId: 'device-air' }, machines: { claude: [{ ...air, online: false }, mini] }
    }))

    await waitFor(() => expectWarning())
  })

  it('(6) keeps the warning when the online Mac does not serve the selected model, and agrees with that model\'s row', async () => {
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    $work.set({ view: 'ready', plansReady: true, protons: 'ok' })
    mount(async () => ({
      ...UNPUBLISHED, selection: { ...SELECTION, deviceServiceId: 'device-air' },
      machines: { claude: [{ ...air, models: ['claude-opus-5-5'] }, { ...mini, online: false }] }
    }))

    await waitFor(() => expectWarning())
    const card = await open(/^Model/)
    await waitFor(() => expect(rail(card, 'claude-plan')).toBeTruthy())
    fireEvent.click(rail(card, 'claude-plan'))
    expect(disabledRow(row(card, SONNET_ROUTE))).toBe(true)
  })

  /** Settles a cold boot whose publication succeeded, with the next plan read answering `next`. */
  const settleWith = async (readAgentPlans: ReturnType<typeof vi.fn>, next: () => Promise<WorkAgentPlans>) => {
    readAgentPlans.mockImplementation(next)
    await act(async () => { $work.set({ view: 'ready', plansReady: true, planStatusRevision: 2, protons: 'ok' }) })
    await flush()
    await flush()
  }

  it.each([
    ['the read after settle rejects (IPC)', () => Promise.reject(new Error('ipc_closed'))],
    ['the read after settle carries an explicit bootstrap error', async () => ({
      published: true, plans: {}, selection: null, status: 'error' as const, errorCode: 'bootstrap_503'
    })]
  ])('(R3 1-2) never turns red on an old `published: false` when %s; the read error shows instead', async (_case, next) => {
    vi.useFakeTimers()

    try {
      bindModelNamesAccount('@cold-boot:atum.test')
      keepAgentModelFace(agent, {
        displayName: 'Claude Sonnet 5.5', provider: 'claude-plan', providerLabel: 'Claude', plan: 'claude', model: 'claude-sonnet-5-5'
      })
      const readAgentPlans = vi.fn(async () => UNPUBLISHED)
      await coldBoot(readAgentPlans)
      const reads = readAgentPlans.mock.calls.length
      await settleWith(readAgentPlans, next as () => Promise<WorkAgentPlans>)
      expect(readAgentPlans.mock.calls.length).toBeGreaterThan(reads)
      expectNoWarning()
      expect(chip().textContent).toBe('Sonnet 5.5')
    } finally {
      vi.useRealTimers()
    }

    const card = await open(/^Model/)
    expect(card.querySelector('[data-matrix-plans-error]')).toBeTruthy()
  })

  it.each([
    ['pinned to this Mac, with no row for it in the read', 'device-mini', { deviceServiceId: 'device-mini' }],
    ['pinned while this Mac\'s own id is not known yet', 'device-mini', {}]
  ])('(R3 3-4) holds the chip neutral while Work starts: %s', async (_case, pin, local) => {
    vi.useFakeTimers()

    try {
      $work.set({ view: 'starting', plansReady: false, protons: 'ok', ...local })
      mount(async () => ({ ...UNPUBLISHED, selection: { ...SELECTION, deviceServiceId: pin }, machines: { claude: [{ ...air, online: false }] } }))
      await flush()

      for (const step of [2_000, 5_000, 10_000]) {
        await advance(step)
        await flush()
        expectNoWarning()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('(R3 5) a failed refresh leaves remote liveness stale: the cached `online` no longer clears the warning, chip and row agree', async () => {
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    $work.set({ view: 'ready', plansReady: true, protons: 'ok' })
    const readAgentPlans = vi.fn(async (): Promise<WorkAgentPlans> => ({ ...UNPUBLISHED, machines: { claude: [air, { ...mini, online: false }] } }))
    mount(readAgentPlans)
    await waitFor(() => expect(chip().getAttribute('aria-label')).toMatch(/^Model: Claude Sonnet 5\.5/u))
    expectNoWarning()

    readAgentPlans.mockRejectedValue(new Error('bootstrap_down'))
    act(() => {
      invalidateAgentPlansFreshness([agent])
      $workBootstrapRevision.set($workBootstrapRevision.get() + 1)
    })
    await waitFor(() => expectWarning())

    const card = await open(/^Model/)
    await waitFor(() => expect(rail(card, 'claude-plan')).toBeTruthy())
    fireEvent.click(rail(card, 'claude-plan'))
    expect(disabledRow(row(card, SONNET_ROUTE))).toBe(true)
  })

  it('(R3 6) unpinned: the only online Mac lists an inventory without the selected model, so the warning shows and the row is disabled', async () => {
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    $work.set({ view: 'ready', plansReady: true, protons: 'ok' })
    mount(async () => ({ ...UNPUBLISHED, machines: { claude: [{ ...air, models: ['claude-opus-5-5'] }] } }))

    await waitFor(() => expectWarning())
    const card = await open(/^Model/)
    await waitFor(() => expect(rail(card, 'claude-plan')).toBeTruthy())
    fireEvent.click(rail(card, 'claude-plan'))
    expect(disabledRow(row(card, SONNET_ROUTE))).toBe(true)
  })

  it.each([
    ['no Mac serves Claude', { ...UNPUBLISHED, machines: undefined }, 'Claude unavailable'],
    ['the only Mac serving Claude is off', { ...UNPUBLISHED, machines: { claude: [{ ...air, online: false }, { ...mini, online: false }] } }, 'Claude unavailable'],
    ['Claude signed out', { ...PUBLISHED, plans: { claude: { state: 'disconnected' as const } } }, 'Claude isn’t connected on any of your Macs'],
    ['Claude\'s probe errored (no Claude fact)', { ...PUBLISHED, plans: {} }, 'Claude isn’t connected on any of your Macs']
  ])('after its availability settled, a real failure still shows the error: %s', async (_case, plans, tip) => {
    $work.set({ view: 'ready', plansReady: true, protons: 'ok' })
    mount(async () => plans as WorkAgentPlans)

    await waitFor(() => expectWarning(tip))
  })

  it('reads ready when this Mac\'s own publication is missing but another eligible Mac serves Claude (two Macs, 0.20.72)', async () => {
    $work.set({ view: 'ready', plansReady: true, protons: 'ok' })
    mount(async () => ({ ...UNPUBLISHED, machines: { claude: [air, { ...mini, online: false }] } }))

    await waitFor(() => expect(chip().getAttribute('aria-label')).toMatch(/^Model: Claude Sonnet 5\.5/u))
    expectNoWarning()
  })
})

describe('REQ-MODEL-PICKER-REUSE-T3-01: every provider tab says what to do, and the thinking column follows it', () => {
  const AGENT = '00000000-0000-4000-8000-bd7662a5ee21'
  const LUNA = { id: 'gpt-6-luna', displayName: 'GPT-6 Luna', efforts: ['low', 'medium', 'high'] as const, defaultEffort: 'medium' as const }
  const SONNET = { id: 'claude-sonnet-5-5', displayName: 'Claude Sonnet 5.5', efforts: ['low', 'high', 'max'] as const, defaultEffort: 'high' as const }
  type Account = 'connected' | 'needs_attention' | 'not_connected'
  let scopes = 0

  const plansFor = (claude: 'connected' | 'disconnected' | undefined, models: readonly (typeof SONNET)[] = [], published = true) => ({
    published,
    plans: {
      codex: { state: 'connected', models: [LUNA] },
      ...(claude ? { claude: { state: claude, models } } : {})
    },
    // Another Mac keeps ChatGPT answering whatever this Mac's Work does.
    efforts: ['low', 'medium', 'high', 'max'],
    selection: { provider: 'atum-work', plan: 'codex', model: 'gpt-6-luna', effort: 'medium', revision: 2 },
    status: 'ok'
  }) as unknown as WorkAgentPlans

  const mount = async (input: {
    plans: WorkAgentPlans
    account?: Account
    work?: Partial<NonNullable<ReturnType<typeof $work.get>>>
    locale?: 'en' | 'vi'
  }) => {
    $work.set({ view: 'ready', plansReady: true, protons: 'ok', ...input.work })
    const connections = {
      ...ACCOUNT_CONNECTIONS_FIXTURE,
      connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(each =>
        each.id === 'claude' && input.account && input.account !== 'connected'
          ? { ...each, status: input.account, ...(input.account === 'not_connected' ? { devices: [] } : {}) }
          : each
      )
    } as typeof ACCOUNT_CONNECTIONS_FIXTURE
    $accountConnections.set(connections)

    const work = {
      readAgentPlans: vi.fn(async () => input.plans),
      readConnections: vi.fn(async () => connections),
      selectRelay: vi.fn(async (_agent: string, model: string, plan: string) =>
        ({ provider: 'atum-work', plan, model, revision: 3 }) as unknown as WorkRelaySelectionForTest),
      setWork: vi.fn(async () => {}),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      openPlanConnect: vi.fn(async () => {})
    }

    const { command } = picker(ROOM, {
      agentPrincipal: AGENT,
      cloud: true,
      here: 'cloud',
      locale: input.locale,
      cloudChoice: { offered: ['default'], current: 'default', revision: 1 },
      preferenceScope: `account:t3-tabs-${++scopes}`,
      bridge: { work: work as unknown as NonNullable<MatrixUiBridge['work']> }
    })
    // While Work first publishes, the chip has no model to name yet.
    const chip = input.work?.publicationPending ? /^Model$/ : /GPT-6 Luna/
    await screen.findByRole('button', { name: chip })
    const card = await open(chip)
    await waitFor(() => expect(rail(card, 'claude-plan')).toBeTruthy())

    return { card, command, work }
  }

  const list = (card: HTMLElement) => card.querySelector<HTMLElement>('[data-matrix-model-list]')!
  const column = (card: HTMLElement) => card.querySelector<HTMLElement>('[data-matrix-model-effort-column]')!
  const effortModel = (card: HTMLElement) => card.querySelector('[data-matrix-model-effort-model]')?.textContent

  /** The tab's state is the list pane's only content, so nothing can push it out of sight. */
  const shownState = (card: HTMLElement, kind: string) => {
    const pane = list(card)
    expect(pane.children).toHaveLength(1)
    expect(pane.firstElementChild!.hasAttribute('data-matrix-model-state')).toBe(true)
    expect(pane.querySelector('[data-slot="combobox-list"], [data-slot="scroll-area-viewport"]')).toBeNull()
    const state = pane.querySelector<HTMLElement>('[data-matrix-model-provider-state]')!
    expect(state.dataset.matrixModelProviderState).toBe(kind)
    expect(state.textContent!.trim()).not.toBe('')

    return state
  }

  const claudeTab = (card: HTMLElement) => {
    // The report's starting point: GPT-6 Luna answers ("6 Luna" by ChatGPT's mark), with its own levels beside it.
    expect(effortModel(card)).toBe('6 Luna')
    expect(within(column(card)).getByRole('radio', { checked: true }).textContent).toContain('Medium')
    const width = card.className
    fireEvent.click(rail(card, 'claude-plan'))
    expect(effortModel(card)).toBe('Claude')
    expect(column(card).textContent).not.toContain('Luna')
    expect(within(column(card)).queryByRole('radio')).toBeNull()
    // Nor does that model's own "use default" action stay under Claude's tab.
    expect(card.querySelector('[data-matrix-relay-effort-override]')).toBeNull()
    // The card keeps its own size, so the rail never moves under the pointer.
    expect(card.className).toBe(width)
  }

  const SIGN_IN_ORIGIN = { returnTo: { pane: null }, workBefore: false }

  it('never connected: Sign in with Claude opens the one connect sheet', async () => {
    const { card } = await mount({ plans: plansFor('disconnected'), account: 'not_connected' })
    claudeTab(card)
    const state = shownState(card, 'not_signed_in')
    expect(state.textContent).toContain('Connect your Claude plan to use its models here.')
    expect(column(card).textContent).toContain('Sign in to choose thinking.')
    expect(rail(card, 'claude-plan').getAttribute('aria-label')).toContain('Not signed in')

    fireEvent.click(within(state).getByRole('button', { name: 'Sign in with Claude' }))
    expect($accountConnect.get()).toEqual({ plan: 'claude', mode: 'connect', origin: SIGN_IN_ORIGIN })
  })

  it('expired: Sign in again with Claude opens the same sheet as a new sign-in', async () => {
    const { card } = await mount({ plans: plansFor('disconnected'), account: 'needs_attention' })
    claudeTab(card)
    const state = shownState(card, 'needs_sign_in')
    expect(state.textContent).toContain('Claude needs you to sign in again')
    expect(state.textContent).toContain('Your Claude session expired or was signed out.')
    expect(rail(card, 'claude-plan').getAttribute('aria-label')).toContain('Sign in again')

    fireEvent.click(within(state).getByRole('button', { name: 'Sign in again with Claude' }))
    expect($accountConnect.get()).toEqual({ plan: 'claude', mode: 'connect', reconnect: true, origin: SIGN_IN_ORIGIN })
  })

  it('connected with no models (the reported blank pane): sign in again, or try the reads again', async () => {
    const { card, work } = await mount({ plans: plansFor('connected'), account: 'connected' })
    claudeTab(card)
    const state = shownState(card, 'no_models_connected')
    expect(state.textContent).toContain('No Claude models available right now')

    const reads = work.readAgentPlans.mock.calls.length
    fireEvent.click(within(state).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(work.readAgentPlans.mock.calls.length).toBeGreaterThan(reads))

    fireEvent.click(within(list(card)).getByRole('button', { name: 'Sign in again with Claude' }))
    expect($accountConnect.get()).toMatchObject({ plan: 'claude', reconnect: true })
  })

  it('Work off: Turn on Work turns it on and starts it, with the card still open', async () => {
    const { card, work } = await mount({ plans: plansFor('connected'), account: 'connected', work: { view: 'off' } })
    claudeTab(card)
    const state = shownState(card, 'work_off')
    expect(state.textContent).toContain('Turn on Work to use your Claude models here.')
    expect(column(card).textContent).toContain('Reconnect to choose thinking.')

    fireEvent.click(within(state).getByRole('button', { name: 'Turn on Work' }))
    await waitFor(() => expect(work.open).toHaveBeenCalledOnce())
    expect(work.setWork).toHaveBeenCalledExactlyOnceWith(true)

    act(() => $work.set({ view: 'starting', protons: 'ok' }))
    expect(shownState(card, 'work_starting').textContent).toContain('Your Claude models will appear as soon as Work is ready.')
    expect(column(card).textContent).toContain('Loading thinking levels…')

    // Work's lazy view stays 'starting' after its providers have already answered.
    act(() => $work.set({ view: 'starting', plansReady: true, protons: 'ok' }))
    expect(shownState(card, 'no_models_connected').textContent).toContain('Sign in again with Claude')
  })

  it('says so when Work could not be turned on, and leaves the action there', async () => {
    const { card, work } = await mount({ plans: plansFor('connected'), account: 'connected', work: { view: 'off' } })
    claudeTab(card)
    work.setWork.mockRejectedValueOnce(new Error('refused'))
    fireEvent.click(within(list(card)).getByRole('button', { name: 'Turn on Work' }))
    expect((await within(card).findByRole('alert')).textContent).toBe('Could not change Work just now.')
    expect(work.open).not.toHaveBeenCalled()
    expect(within(list(card)).getByRole<HTMLButtonElement>('button', { name: 'Turn on Work' }).disabled).toBe(false)
  })

  it('Work offline: Reconnect retries Work', async () => {
    const { card, work } = await mount({ plans: plansFor('connected'), account: 'connected', work: { view: 'unavailable' } })
    claudeTab(card)
    const state = shownState(card, 'work_offline')
    expect(state.textContent).toContain('Claude is currently offline')
    expect(rail(card, 'claude-plan').getAttribute('aria-label')).toContain('Offline')
    expect(within(state).getByRole('button', { name: 'Open Work' })).toBeTruthy()

    fireEvent.click(within(state).getByRole('button', { name: 'Reconnect' }))
    await waitFor(() => expect(work.retry).toHaveBeenCalledOnce())
    expect(work.setWork).not.toHaveBeenCalled()
  })

  it('restores the action after a hung Work retry and ignores a late completion', async () => {
    const { card, work } = await mount({ plans: plansFor('connected'), work: { view: 'unavailable' } })
    claudeTab(card)
    const retry = within(list(card)).getByRole<HTMLButtonElement>('button', { name: 'Reconnect' })
    let resolve!: () => void
    work.retry.mockReturnValueOnce(new Promise<void>(done => { resolve = done }))
    vi.useFakeTimers()
    try {
      fireEvent.click(retry)
      expect(retry.disabled).toBe(true)
      await act(async () => { await vi.advanceTimersByTimeAsync(WORK_PLAN_AVAILABILITY_WAIT_MS) })
      expect(retry.disabled).toBe(false)
      await act(async () => resolve())
      expect(within(card).getByRole('alert').textContent).toBe('Could not change Work just now.')
    } finally {
      vi.useRealTimers()
    }
  })

  it('loading: says so instead of a blank pane or a sign-in nobody needs', async () => {
    const { card } = await mount({
      plans: plansFor('connected', [], false),
      account: 'connected',
      work: { view: 'ready', publicationPending: true }
    })
    fireEvent.click(rail(card, 'claude-plan'))
    expect(shownState(card, 'loading').textContent).toContain('Loading Claude models…')
    expect(list(card).querySelector('button')).toBeNull()
  })

  it('connected: lists Claude’s models beside a quiet column, and a pick shows its own levels at once', async () => {
    const { card, work } = await mount({ plans: plansFor('connected', [SONNET]), account: 'connected' })
    claudeTab(card)
    expect(column(card).textContent).toContain('Choose a model to set thinking.')
    expect(rowIds(card)).toEqual(['claude-plan:claude-sonnet-5-5'])
    expect(list(card).querySelector('[data-matrix-model-state]')).toBeNull()

    fireEvent.click(row(card, 'claude-plan:claude-sonnet-5-5'))
    await waitFor(() => expect(effortModel(card)).toBe('Sonnet 5.5'))
    expect(within(column(card)).getAllByRole('radio').map(each => each.dataset.effortLevel)).toEqual(['Low', 'High', 'Max'])
    expect(work.selectRelay).toHaveBeenCalled()
  })

  it('keeps the selected model’s levels in search and Favorites, which belong to no one provider', async () => {
    const { card } = await mount({ plans: plansFor('connected', [SONNET]), account: 'connected' })
    claudeTab(card)
    fireEvent.change(search(card), { target: { value: 'sonnet' } })
    expect(effortModel(card)).toBe('6 Luna')
    fireEvent.click(rail(card, 'claude-plan'))
    expect((search(card) as HTMLInputElement).value).toBe('')
    expect(effortModel(card)).toBe('Claude')
    fireEvent.click(rail(card, 'favorites'))
    expect(effortModel(card)).toBe('6 Luna')
    expect(shownState(card, 'favorites_empty').textContent).toContain('No favorite models yet.')
  })

  it('offers Turn on Work beside rows greyed because Work is off', async () => {
    const { card, work } = await mount({
      plans: plansFor('connected', [SONNET], false), account: 'connected', work: { view: 'off' }
    })
    fireEvent.click(rail(card, 'claude-plan'))
    expect(disabledRow(row(card, 'claude-plan:claude-sonnet-5-5'))).toBe(true)
    fireEvent.click(card.querySelector<HTMLButtonElement>('[data-matrix-model-note-action]')!)
    await waitFor(() => expect(work.setWork).toHaveBeenCalledWith(true))
  })

  it('opens Work for a native OpenCode Go sign-in, keeping a refused request retryable', async () => {
    const plans = plansFor('connected')
    const { card, work } = await mount({
      plans: { ...plans, plans: { ...plans.plans, 'opencode-go': { state: 'disconnected', models: [SONNET] } } }
    })
    fireEvent.click(rail(card, 'opencode-go'))
    expect(column(card).textContent).not.toContain('Luna')
    const connect = card.querySelector<HTMLButtonElement>('[data-matrix-model-note-action]')!
    work.openPlanConnect.mockRejectedValueOnce(new Error('unavailable'))
    fireEvent.click(connect)
    expect((await within(card).findByRole('alert')).textContent).toBe('Could not change Work just now.')
    expect($workActive.get()).toBe(false)
    fireEvent.click(connect)
    await waitFor(() => expect($workActive.get()).toBe(true))
    expect(work.openPlanConnect).toHaveBeenCalledWith('opencode-go')
  })

  it('reads in Vietnamese too', async () => {
    const { card } = await mount({ plans: plansFor('disconnected'), account: 'needs_attention', locale: 'vi' })
    fireEvent.click(rail(card, 'claude-plan'))
    expect(shownState(card, 'needs_sign_in').textContent).toContain('Claude cần bạn đăng nhập lại')
    expect(within(list(card)).getByRole('button', { name: 'Đăng nhập lại với Claude' })).toBeTruthy()
    expect(column(card).textContent).toBe('Mức suy nghĩClaudeĐăng nhập để chọn mức suy nghĩ.')
  })
})
