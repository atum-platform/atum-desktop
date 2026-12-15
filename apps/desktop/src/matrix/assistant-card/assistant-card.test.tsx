import { useStore } from '@nanostores/react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import contextFileLimits from '../../../../../hermes_cli/data/context-file-limits.json'
import type { MatrixAgentRoutine, MatrixAgentRoutinesSnapshot, MatrixRoutinesBridge } from '../../../shared/agent-routines'
import { ACME, botApp } from '../../../shared/app-catalog.test-support'
import type { MatrixBackgroundSweepBridge } from '../../../shared/background-sweep'
import { MATRIX_BACKGROUND_SWEEP_SETTING_PROFILE } from '../../../shared/background-sweep'
import type { MatrixExecutionPolicyBridge, MatrixExecutionPolicyView } from '../../../shared/execution-policy'
import { parseExecutionPolicySnapshot, parseExecutionStatusSnapshot } from '../../../shared/execution-policy'
import policyFixture from '../../../shared/execution-policy/fixtures/execution-policy/v1/fixtures/policy-saved.response.json'
import statusFixture from '../../../shared/execution-policy/fixtures/execution-policy/v1/fixtures/status-working.response.json'
import type { MatrixAgentView, MatrixSnapshot, MatrixUiBridge } from '../../../shared/matrix'
import type { MatrixAliasBridge, MatrixAliasRequest } from '../../../shared/matrix-aliases'
import type { MatrixAssistantCard, MatrixAssistantCardsBridge } from '../../../shared/matrix-assistant-card'
import { PRIMARY_ASSISTANT_KEEPS_NAME } from '../../../shared/matrix-assistant-name'
import { defaultMatrixCheckInSettings, emptyMatrixCheckInLedger } from '../../../shared/matrix-check-ins'

import { $backgroundSweepSettings } from './store'

import {
  $assistantCard,
  $assistantNameOverrides,
  AssistantCardHost,
  openAssistantCard,
  withAssistantNames
} from '.'

const LAN = 'agent-lan'
const ATUM = 'agent-atum'

const agent = (principal: string, name: string, extra: Partial<MatrixAgentView> = {}): MatrixAgentView => ({
  principal,
  userId: `@${principal}:atum.chat`,
  name,
  isDefault: principal === ATUM,
  ready: true,
  hermes: 'ready',
  readiness: { phase: 'ready', since: 1 },
  atumModel: true,
  ...extra
})

const SOUL = '# Lan\n\n## Who you are\n\nĐiềm tĩnh.\n\n## What you do\n\nLo lịch họp.'

const CUSTOM_SOUL =
  "# Lan\n\nYou are Lan, Minh's research partner.\n\n## Rules\n\nKeep citations exact.\n\n## Who you are\n\nWarm and candid.\n\n## Memory\n\nRemember durable decisions.\n"

/** The Mac's owner name, as main projects it from `GET /device-services` (§9.4). */
const policyView = (): MatrixExecutionPolicyView => ({
  policy: parseExecutionPolicySnapshot(policyFixture)!,
  status: parseExecutionStatusSnapshot(statusFixture)!,
  stale: false,
  deviceNames: { '00000000-0000-4000-8000-b454f82c5857': { displayName: 'Mac mini', thisMac: false } }
})

function snapshot(): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId: '@minh:atum.chat', deviceId: 'MAC' },
    rooms: [],
    messages: [],
    agents: [agent(ATUM, 'Atum'), agent(LAN, 'Lan'), agent('agent-mai', 'Mai')]
  } as unknown as MatrixSnapshot
}

function card(principal: string, extra: Partial<MatrixAssistantCard> = {}): MatrixAssistantCard {
  return {
    principal,
    displayName: principal === ATUM ? 'Atum' : 'Lan',
    isDefault: principal === ATUM,
    soul: principal === ATUM ? '# Atum\n\nYou are Atum.' : SOUL,
    inherited: principal === ATUM,
    skills: ['google-calendar'],
    definitionRevision: 2,
    identityRevision: 1,
    ...extra
  }
}

/** The window as app.tsx composes it: the snapshot with the card's names, and the card. */
function Window({ base }: { base: MatrixSnapshot }) {
  const names = useStore($assistantNameOverrides)
  const shown = withAssistantNames(base, names)

  return (
    <I18nProvider configClient={null} initialLocale="vi">
      <ul>
        {shown.agents?.map(each => (
          <li data-roster-name key={each.principal}>
            {each.name}
          </li>
        ))}
      </ul>
      <AssistantCardHost compact={false} snapshot={shown} />
    </I18nProvider>
  )
}

let assistants: { read: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn>; avatar: ReturnType<typeof vi.fn> }

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  assistants = {
    read: vi.fn<MatrixAssistantCardsBridge['read']>(async principal => ({ ok: true, card: card(principal) })),
    save: vi.fn<MatrixAssistantCardsBridge['save']>(async change => ({
      ok: true,
      card: card(change.principal, {
        displayName: change.displayName ?? 'Lan',
        soul: change.soul ?? SOUL,
        definitionRevision: 3,
        identityRevision: 2
      })
    })),
    avatar: vi.fn<MatrixAssistantCardsBridge['avatar']>(async change => ({
      ok: true,
      avatarUrl: change.avatar ? 'https://cdn.atum.test/avatar.webp' : null
    }))
  }
  window.atumMatrix = { assistants, command: vi.fn().mockResolvedValue(null) } as unknown as MatrixUiBridge
})

afterEach(() => {
  cleanup()
  $assistantCard.set(null)
  $assistantNameOverrides.set({})
  $backgroundSweepSettings.set({})
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'atumMatrix')
})

const rosterNames = () => screen.getAllByText((_, element) => element?.hasAttribute('data-roster-name') ?? false).map(each => each.textContent)

/** The header's "…" menu (revamp 2026-11-28), opened as a pointer opens it. */
async function openMore() {
  fireEvent.pointerDown(await screen.findByRole('button', { name: 'Thêm' }), { button: 0 })

  return screen.findByRole('menu')
}

/** The card has its info: About's Edit can be pressed. */
async function aboutReady() {
  await waitFor(() => {
    const edit = window.document.querySelector<HTMLButtonElement>('[data-assistant-card-about-edit]')
    expect(edit && !edit.disabled).toBe(true)
  })
}

/**
 * About › Edit (revamp 2026-11-28): the editor sheet. Its first field is what the assistant helps
 * with ("Instructions" for a hand-written persona); the raw text only appears there.
 */
async function purposeField(label = 'Lan giúp bạn việc gì') {
  if (!window.document.querySelector('[data-assistant-card-about-editor]')) {
    await aboutReady()
    fireEvent.click(window.document.querySelector<HTMLButtonElement>('[data-assistant-card-about-edit]')!)
  }

  return screen.findByRole<HTMLTextAreaElement>('textbox', { name: label })
}

/** Its personality as shown: the editor's field while it is open, else the card's row. */
async function personalityIs(value: string) {
  if (window.document.querySelector('[data-assistant-card-about-editor]')) {
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Tính cách' }) as HTMLTextAreaElement).value).toBe(value))
  } else {
    await screen.findByRole('button', { name: `Tính cách, ${value}` })
  }
}

async function openLan(focus?: 'name', base: MatrixSnapshot = snapshot()) {
  render(<Window base={base} />)
  act(() => openAssistantCard({ kind: 'agent', principal: LAN, ...(focus ? { focus } : {}) }))
  await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))
}

describe('background follow-ups on the card', () => {
  const backgroundSweep = (): MatrixBackgroundSweepBridge => ({
    read: vi.fn(async () => ({
      profile: MATRIX_BACKGROUND_SWEEP_SETTING_PROFILE,
      assistantId: '00000000-0000-4000-8000-288c0dd127cf',
      enabled: true,
      revision: 1,
      activeForOwner: true
    })),
    save: vi.fn()
  })

  it('is the first, built-in item of the Routines list, with one short Vietnamese switch', async () => {
    const bridge = backgroundSweep()

    const routines = {
      read: vi.fn(async (principal: string) => ({
        ok: true as const,
        snapshot: {
          assistantId: '00000000-0000-4000-8000-5b3379da4cd1',
          assistantPrincipal: principal,
          serverTime: 1,
          legacyState: 'clear' as const,
          routines: []
        }
      }))
    } as unknown as MatrixRoutinesBridge

    window.atumMatrix = { ...window.atumMatrix, backgroundSweep: bridge, routines } as MatrixUiBridge

    await openLan()

    // Owner 2026-11-28 (open question 1): not a card row any more; it waits inside Routines.
    await waitFor(() => expect(window.document.querySelector('[data-assistant-card-routines]')).toBeTruthy())
    expect(window.document.querySelector('[data-assistant-card-background-sweep]')).toBeNull()
    // The row's count is the person's own routines; the built-in one is not counted.
    await waitFor(() => expect(window.document.querySelector('[data-routine-count]')?.textContent).toBe('Chưa có'))
    fireEvent.click(window.document.querySelector<HTMLElement>('[data-assistant-card-routines]')!)

    const row = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-assistant-card-background-sweep]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(window.document.querySelectorAll('[data-assistant-card-background-sweep]')).toHaveLength(1)
    expect(row.textContent).toBe('Theo dõi việc còn dởCó sẵn')
    expect(within(row).getAllByRole('switch', { name: 'Theo dõi việc còn dở' })).toHaveLength(1)
    expect(row.closest('[data-routines-panel]')).toBeTruthy()
    await waitFor(() => expect(within(row).getByRole('switch').getAttribute('aria-checked')).toBe('true'))
  })

  it('uses the same server setting for the Main assistant even when it answers from cloud', async () => {
    const bridge = backgroundSweep()
    window.atumMatrix = { ...window.atumMatrix, backgroundSweep: bridge } as MatrixUiBridge
    const base = snapshot()
    base.agents = base.agents?.map(each => each.principal === ATUM ? { ...each, answering: 'cloud' } : each)

    render(<Window base={base} />)
    act(() => openAssistantCard({ kind: 'agent', principal: ATUM }))
    await waitFor(() => expect(bridge.read).toHaveBeenCalledWith(ATUM))

    // No routines list in this window: follow-ups keep a row of their own.
    const toggle = screen.getByRole('switch', { name: 'Theo dõi việc còn dở' })
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'))
  })
})

it('shows the routines row on a card that is not the primary’s', async () => {
  const read = vi.fn(
    async (principal: string): Promise<{ ok: true; snapshot: MatrixAgentRoutinesSnapshot }> => ({
      ok: true,
      snapshot: {
        assistantId: '00000000-0000-4000-8000-5b3379da4cd1',
        assistantPrincipal: principal,
        serverTime: 1,
        legacyState: 'clear',
        routines: []
      }
    })
  )

  window.atumMatrix = {
    ...window.atumMatrix,
    routines: { read } as unknown as MatrixRoutinesBridge
  } as unknown as MatrixUiBridge

  await openLan()

  await waitFor(() => expect(read).toHaveBeenCalledWith(LAN))
  expect(screen.getByText('Lịch tự động')).toBeTruthy()
  expect(screen.getByText('Chưa có')).toBeTruthy()
})

it('opens the routines list on arrival when the composer asks for routines', async () => {
  const read = vi.fn(
    async (principal: string): Promise<{ ok: true; snapshot: MatrixAgentRoutinesSnapshot }> => ({
      ok: true,
      snapshot: {
        assistantId: '00000000-0000-4000-8000-5b3379da4cd1',
        assistantPrincipal: principal,
        serverTime: 1,
        legacyState: 'clear',
        routines: []
      }
    })
  )

  window.atumMatrix = {
    ...window.atumMatrix,
    routines: { read } as unknown as MatrixRoutinesBridge
  } as unknown as MatrixUiBridge

  render(<Window base={snapshot()} />)
  act(() => openAssistantCard({ kind: 'agent', principal: LAN, focus: 'routines' }))

  const panel = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('[data-routines-panel]')
    expect(found).toBeTruthy()

    return found!
  })

  expect(document.querySelector('[data-assistant-card-routines]')?.getAttribute('aria-expanded')).toBe('true')
  expect(within(panel).getByText('Chưa có lịch tự động.')).toBeTruthy()
})

it('uses the routine snapshot as the sole authority even when legacy check-in settings remain', async () => {
  const checkInRoutine: MatrixAgentRoutine = {
    id: '00000000-0000-4000-8000-c9f98e2c65c7',
    title: 'Hỏi thăm',
    instruction: 'Tóm tắt những việc quan trọng hôm nay và gửi cho tôi.',
    schedule: { kind: 'daily', hour: 8, minute: 0 },
    timezone: 'Asia/Ho_Chi_Minh',
    enabled: true,
    notifications: true,
    revision: 2,
    nextRunAt: Date.now() + 86_400_000,
    lastRun: null
  }

  const read = vi.fn(
    async (principal: string): Promise<{ ok: true; snapshot: MatrixAgentRoutinesSnapshot }> => ({
      ok: true,
      snapshot: {
        assistantId: '00000000-0000-4000-8000-5b3379da4cd1',
        assistantPrincipal: principal,
        serverTime: 1,
        legacyState: 'clear',
        routines: [checkInRoutine]
      }
    })
  )

  const update = vi.fn<MatrixRoutinesBridge['update']>(async input => ({
    ok: true,
    routine: {
      ...checkInRoutine,
      title: input.title,
      instruction: input.instruction,
      schedule: input.schedule ?? checkInRoutine.schedule,
      timezone: input.timezone,
      enabled: input.enabled,
      notifications: input.notifications,
      revision: 3
    }
  }))

  const runs = vi.fn<MatrixRoutinesBridge['runs']>(async () => ({
    ok: true,
    snapshot: { routineId: checkInRoutine.id, runs: [] }
  }))

  window.atumMatrix = {
    ...window.atumMatrix,
    routines: { read, runs, update } as unknown as MatrixRoutinesBridge
  } as unknown as MatrixUiBridge

  const base = snapshot()
  base.checkIns = {
    settings: defaultMatrixCheckInSettings(),
    feedback: { muted: [], snoozed: [], ackAt: 0 },
    ledger: emptyMatrixCheckInLedger(),
    writable: true
  }

  render(<Window base={base} />)
  act(() => openAssistantCard({ kind: 'agent', principal: ATUM }))
  await waitFor(() => expect(read).toHaveBeenCalledWith(ATUM))

  expect(window.document.querySelector('[data-assistant-card-check-ins]')).toBeNull()
  expect(screen.getByText('1 việc')).toBeTruthy()
  fireEvent.click(screen.getByText('Lịch tự động'))

  const row = await waitFor(() => {
    const found = window.document.querySelector<HTMLElement>('[data-routine-row]')
    expect(found).toBeTruthy()

    return found!
  })

  expect(row.textContent).toContain('Hỏi thăm')
  expect(window.document.querySelectorAll('[data-routine-row]')).toHaveLength(1)
  expect(window.document.querySelector('[data-routine-check-ins]')).toBeNull()

  fireEvent.click(within(row).getByText('Hỏi thăm'))
  await waitFor(() => expect(window.document.querySelector('[data-routine-dialog]')).toBeTruthy())
  fireEvent.change(window.document.querySelector('[data-routine-instruction]') as HTMLTextAreaElement, {
    target: { value: 'Tóm tắt việc quan trọng hôm nay cho tôi.' }
  })
  fireEvent.click(window.document.querySelector('[data-routine-save]') as HTMLButtonElement)

  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        routineId: checkInRoutine.id,
        title: 'Hỏi thăm',
        instruction: 'Tóm tắt việc quan trọng hôm nay cho tôi.'
      })
    )
  )
  expect(window.atumMatrix.command).not.toHaveBeenCalled()

  update.mockClear()
  await waitFor(() => expect(window.document.querySelector('[data-routine-dialog]')).toBeNull())
  fireEvent.click(within(window.document.querySelector('[data-routine-row]') as HTMLElement).getByRole('switch'))

  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ routineId: checkInRoutine.id, title: 'Hỏi thăm', enabled: false })
    )
  )
  expect(window.atumMatrix.command).not.toHaveBeenCalled()
})

it('does not fabricate a routine from legacy settings when the routines platform has none', async () => {
  const read = vi.fn(
    async (principal: string): Promise<{ ok: true; snapshot: MatrixAgentRoutinesSnapshot }> => ({
      ok: true,
      snapshot: {
        assistantId: '00000000-0000-4000-8000-5b3379da4cd1',
        assistantPrincipal: principal,
        serverTime: 1,
        legacyState: 'clear',
        routines: []
      }
    })
  )

  window.atumMatrix = {
    ...window.atumMatrix,
    routines: { read } as unknown as MatrixRoutinesBridge
  } as unknown as MatrixUiBridge

  const base = snapshot()
  base.checkIns = {
    settings: defaultMatrixCheckInSettings(),
    feedback: { muted: [], snoozed: [], ackAt: 0 },
    ledger: emptyMatrixCheckInLedger(),
    writable: true
  }

  render(<Window base={base} />)
  act(() => openAssistantCard({ kind: 'agent', principal: ATUM }))
  await waitFor(() => expect(screen.getByText('Chưa có')).toBeTruthy())
  fireEvent.click(screen.getByText('Lịch tự động'))

  await waitFor(() => expect(window.document.querySelector('[data-routines-empty]')).toBeTruthy())
  expect(window.document.querySelector('[data-routines-list]')).toBeNull()
  expect(window.document.querySelector('[data-routine-check-ins]')).toBeNull()
  expect(window.document.querySelector('[data-assistant-card-check-ins]')).toBeNull()
})

it('keeps the legacy check-in row when the runtime has no routines bridge', async () => {
  const base = snapshot()
  base.checkIns = {
    settings: defaultMatrixCheckInSettings(),
    feedback: { muted: [], snoozed: [], ackAt: 0 },
    ledger: emptyMatrixCheckInLedger(),
    writable: true
  }

  render(<Window base={base} />)
  act(() => openAssistantCard({ kind: 'agent', principal: ATUM }))

  const row = await waitFor(() => {
    const found = window.document.querySelector<HTMLElement>('[data-assistant-card-check-ins]')
    expect(found).toBeTruthy()

    return found!
  })

  expect(screen.queryByText('Lịch tự động')).toBeNull()
  fireEvent.click(within(row).getByRole('switch'))

  await waitFor(() =>
    expect(window.atumMatrix.command).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'checkInsChange', change: expect.objectContaining({ field: 'enabled' }) })
    )
  )
})

it('renames in place: everywhere at once, one write, then Undo puts the old name back', async () => {
  await openLan()
  fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' }))
  const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })
  fireEvent.change(field, { target: { value: '  Lan   Anh ' } })
  fireEvent.keyDown(field, { key: 'Enter' })

  // Painted before the write answers.
  expect(rosterNames()).toContain('Lan Anh')
  await screen.findByText('Đã đổi tên')
  expect(assistants.save).toHaveBeenCalledExactlyOnceWith({
    principal: LAN,
    expectedDefinitionRevision: 2,
    expectedIdentityRevision: 1,
    displayName: 'Lan Anh'
  })

  fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }))
  await screen.findByText('Đã hoàn tác')
  expect(assistants.save).toHaveBeenLastCalledWith(
    expect.objectContaining({ displayName: 'Lan', expectedDefinitionRevision: 3, expectedIdentityRevision: 2 })
  )
})

it('refuses Atum’s names and duplicates without writing, and keeps the field open', async () => {
  await openLan()
  fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' }))
  const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })

  fireEvent.change(field, { target: { value: 'Mòon' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('Tên này dành cho trợ lý của Atum.')).toBeTruthy()

  fireEvent.change(field, { target: { value: 'mai' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('Bạn đã có trợ lý tên mai.')).toBeTruthy()

  // Only the primary may be called Atum.
  fireEvent.change(field, { target: { value: 'Atum' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('Tên này dành cho trợ lý của Atum.')).toBeTruthy()
  expect(assistants.save).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox', { name: 'Tên hiển thị' })).toBeTruthy()
})

it('keeps the name of an app in the catalog for the app, and lets it be one word of a person’s name', async () => {
  // An app published after this client shipped: the card knows it by the catalog alone.
  const base = snapshot()
  base.apps = { state: 'ready', apps: [botApp({ ...ACME, name: 'Demoza', slug: 'demoza' })], connections: {} }
  await openLan(undefined, base)
  fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' }))
  const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })

  for (const name of ['Demoza', 'Demoza Official']) {
    fireEvent.change(field, { target: { value: name } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(await screen.findByText('Tên này dành cho trợ lý của Atum.')).toBeTruthy()
  }

  expect(assistants.save).not.toHaveBeenCalled()

  fireEvent.change(field, { target: { value: 'Demoza Nguyễn' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  await screen.findByText('Đã đổi tên')
  expect(assistants.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ displayName: 'Demoza Nguyễn' }))
})

it('rolls a refused rename back visibly and reopens the field with the reason', async () => {
  assistants.save.mockResolvedValueOnce({ ok: false, error: 'reserved' })
  await openLan()
  fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' }))
  const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })
  fireEvent.change(field, { target: { value: 'Taylor Swift' } })
  fireEvent.keyDown(field, { key: 'Enter' })

  expect(await screen.findByText('Tên này dành cho trợ lý của Atum.')).toBeTruthy()
  expect(rosterNames()).toContain('Lan')
  expect((screen.getByRole('textbox', { name: 'Tên hiển thị' }) as HTMLInputElement).value).toBe('Taylor Swift')
})

it('keeps the change and offers Try again when the write fails', async () => {
  assistants.save.mockResolvedValueOnce({ ok: false, error: 'offline' })
  await openLan()
  fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' }))
  const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })
  fireEvent.change(field, { target: { value: 'Lan Anh' } })
  fireEvent.keyDown(field, { key: 'Enter' })

  fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }))
  await screen.findByText('Đã đổi tên')
  expect(assistants.save).toHaveBeenCalledTimes(2)
  expect(rosterNames()).toContain('Lan Anh')
})

it('re-applies a rename once when another device wrote something else first', async () => {
  assistants.save.mockResolvedValueOnce({
    ok: false,
    error: 'conflict',
    card: card(LAN, { definitionRevision: 7, identityRevision: 4, soul: `${SOUL}\n\n## Notes\n\nNew.` })
  })
  await openLan()
  fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' }))
  const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })
  fireEvent.change(field, { target: { value: 'Lan Anh' } })
  fireEvent.keyDown(field, { key: 'Enter' })

  await screen.findByText('Đã đổi tên')
  expect(assistants.save).toHaveBeenLastCalledWith(
    expect.objectContaining({ displayName: 'Lan Anh', expectedDefinitionRevision: 7, expectedIdentityRevision: 4 })
  )
})

it('steps back one level per Esc: the field first, then the sheet', async () => {
  await openLan('name')
  const field = await screen.findByRole('textbox', { name: 'Tên hiển thị' })
  fireEvent.change(field, { target: { value: 'Lan Anh' } })
  fireEvent.keyDown(field, { key: 'Escape' })

  expect(screen.queryByRole('textbox', { name: 'Tên hiển thị' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' })).toBeTruthy()
  expect($assistantCard.get()).not.toBeNull()
  expect(assistants.save).not.toHaveBeenCalled()

  fireEvent.keyDown(window.document.activeElement ?? window.document.body, { key: 'Escape' })
  await waitFor(() => expect($assistantCard.get()).toBeNull())
})

it('saves "what it does" as part of the persona, keeping the sections the card does not show', async () => {
  await openLan()
  const field = await purposeField()
  await waitFor(() => expect((field as HTMLTextAreaElement).value).toBe('Lo lịch họp.'))
  fireEvent.focus(field)
  fireEvent.change(field, { target: { value: 'Lo lịch họp và email.' } })
  fireEvent.blur(field)

  await screen.findByText('Đã lưu')
  const soul = assistants.save.mock.calls[0]![0].soul as string
  expect(soul).toContain('## What you do\n\nLo lịch họp và email.')
  expect(soul).toContain('## Who you are\n\nĐiềm tĩnh.')
})

function pendingCardSave() {
  type Result = Awaited<ReturnType<MatrixAssistantCardsBridge['save']>>
  let resolve!: (result: Result) => void

  const promise = new Promise<Result>(complete => {
    resolve = complete
  })

  return { promise, resolve }
}

function editPurpose(field: HTMLElement, value: string) {
  fireEvent.focus(field)
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

async function editPersonality(value: string) {
  if (!window.document.querySelector('[data-assistant-card-about-editor]')) {
    fireEvent.click(screen.getByRole('button', { name: /^Tính cách,/ }))
  }

  const field = await screen.findByRole('textbox', { name: 'Tính cách' })
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

it('merges rapid edits to both fields and undoes only the last one', async () => {
  const firstSave = pendingCardSave()
  assistants.save.mockReturnValueOnce(firstSave.promise)
  await openLan()
  const field = await purposeField()
  editPurpose(field, 'Lo lịch họp và email.')
  await editPersonality('Vui vẻ.')

  await waitFor(() => expect(assistants.save).toHaveBeenCalledTimes(1))
  const firstSoul = assistants.save.mock.calls[0]![0].soul as string
  firstSave.resolve({ ok: true, card: card(LAN, { soul: firstSoul, definitionRevision: 3, identityRevision: 2 }) })

  const both = firstSoul.replace('Điềm tĩnh.', 'Vui vẻ.')
  await waitFor(() => expect(assistants.save).toHaveBeenNthCalledWith(2, {
    principal: LAN,
    expectedDefinitionRevision: 3,
    expectedIdentityRevision: 2,
    soul: both
  }))
  await personalityIs('Vui vẻ.')
  fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }))

  await waitFor(() => expect(assistants.save).toHaveBeenNthCalledWith(3, expect.objectContaining({ soul: firstSoul })))
})

it('retries a persona edit using the other field from the conflict snapshot', async () => {
  const latest = SOUL.replace('Điềm tĩnh.', 'Vui vẻ.')
  assistants.save.mockResolvedValueOnce({
    ok: false,
    error: 'conflict',
    card: card(LAN, { soul: latest, definitionRevision: 7 })
  })
  await openLan()
  editPurpose(await purposeField(), 'Lo lịch họp và email.')

  await screen.findByText('Đã lưu')
  expect(assistants.save).toHaveBeenCalledTimes(2)
  expect(assistants.save).toHaveBeenLastCalledWith({
    principal: LAN,
    expectedDefinitionRevision: 7,
    expectedIdentityRevision: 1,
    soul: latest.replace('Lo lịch họp.', 'Lo lịch họp và email.')
  })
})

it('rejects a queued edit when another writer already changed that field', async () => {
  const firstSave = pendingCardSave()
  assistants.save.mockReturnValueOnce(firstSave.promise)
  await openLan()
  editPurpose(await purposeField(), 'Lo lịch họp và email.')
  await editPersonality('Vui vẻ.')

  const latest = SOUL.replace('Điềm tĩnh.', 'Thẳng thắn.')
  firstSave.resolve({ ok: false, error: 'conflict', card: card(LAN, { soul: latest, definitionRevision: 7 }) })

  await screen.findByText('Mục này đã thay đổi trong lúc bạn chỉnh sửa. Đang hiển thị bản mới nhất.')
  expect(assistants.save).toHaveBeenCalledTimes(2)
  expect(assistants.save).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedDefinitionRevision: 7,
    soul: latest.replace('Lo lịch họp.', 'Lo lịch họp và email.')
  }))
  await personalityIs('Thẳng thắn.')
})

it('keeps the latest saved value when the same persona field changed elsewhere', async () => {
  const latest = SOUL.replace('Lo lịch họp.', 'Quản lý dự án.')
  assistants.save.mockResolvedValueOnce({
    ok: false,
    error: 'conflict',
    card: card(LAN, { soul: latest, definitionRevision: 7 })
  })
  await openLan()
  const field = await purposeField()
  editPurpose(field, 'Lo lịch họp và email.')

  await screen.findByText('Mục này đã thay đổi trong lúc bạn chỉnh sửa. Đang hiển thị bản mới nhất.')
  expect(assistants.save).toHaveBeenCalledTimes(1)
  expect(field.value).toBe('Quản lý dự án.')
})

it('keeps a focused draft tied to the value the editor originally showed', async () => {
  const firstSave = pendingCardSave()
  assistants.save.mockReturnValueOnce(firstSave.promise)
  await openLan()
  await editPersonality('Vui vẻ.')
  const field = await purposeField()
  fireEvent.focus(field)
  fireEvent.change(field, { target: { value: 'Lo lịch họp và email.' } })

  const latest = SOUL.replace('Lo lịch họp.', 'Quản lý dự án.')
  firstSave.resolve({ ok: false, error: 'conflict', card: card(LAN, { soul: latest, definitionRevision: 7 }) })
  await personalityIs('Vui vẻ.')
  expect(field.value).toBe('Lo lịch họp và email.')
  fireEvent.blur(field)

  await screen.findByText('Mục này đã thay đổi trong lúc bạn chỉnh sửa. Đang hiển thị bản mới nhất.')
  expect(assistants.save).toHaveBeenCalledTimes(2)
  expect(field.value).toBe('Quản lý dự án.')
})

it('undo preserves an other-device edit to the sibling field', async () => {
  await openLan()
  editPurpose(await purposeField(), 'Lo lịch họp và email.')
  const undo = await screen.findByRole('button', { name: 'Hoàn tác' })
  const latest = SOUL.replace('Lo lịch họp.', 'Lo lịch họp và email.').replace('Điềm tĩnh.', 'Thẳng thắn.')
  assistants.save.mockResolvedValueOnce({
    ok: false,
    error: 'conflict',
    card: card(LAN, { soul: latest, definitionRevision: 7 })
  })

  fireEvent.click(undo)
  await waitFor(() => expect(assistants.save).toHaveBeenCalledTimes(3))
  expect(assistants.save).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedDefinitionRevision: 7,
    soul: SOUL.replace('Điềm tĩnh.', 'Thẳng thắn.')
  }))
  await personalityIs('Thẳng thắn.')
})

it('shows a muted hint only after the saved persona exceeds the shared default character budget', async () => {
  const prefix = '# Lan\n\n## Who you are\n\nWarm.\n\n## What you do\n\n'
  const budget = contextFileLimits.defaultMaxChars
  const purpose = '🙂'.repeat(budget - prefix.length)
  assistants.read.mockResolvedValueOnce({ ok: true, card: card(LAN, { soul: prefix + purpose }) })
  await openLan()
  const field = await purposeField()
  await waitFor(() => expect(field.value).toBe(purpose))
  const hint = 'Trợ lý có thể chỉ đọc một phần hướng dẫn này.'
  expect(screen.queryByText(hint)).toBeNull()

  editPurpose(field, purpose + 'a')
  await screen.findByText(hint)
})

it('shows custom text whole only in the editor, as Instructions, and changes only its personality section', async () => {
  assistants.read.mockResolvedValueOnce({ ok: true, card: card(LAN, { inherited: false, soul: CUSTOM_SOUL }) })
  await openLan()
  await aboutReady()

  // The card shows its first paragraph as prose; the raw text with its sections is the editor's.
  expect(window.document.querySelector('[data-assistant-card-about]')?.textContent).toBe("You are Lan, Minh's research partner.")
  expect(screen.queryByRole('textbox')).toBeNull()

  const main = await purposeField('Hướng dẫn')
  expect(main.value).toBe(
    "You are Lan, Minh's research partner.\n\n## Rules\n\nKeep citations exact.\n\n## Memory\n\nRemember durable decisions."
  )
  expect(screen.queryByRole('textbox', { name: 'Lan giúp bạn việc gì' })).toBeNull()

  const personality = await screen.findByRole('textbox', { name: 'Tính cách' })
  expect((personality as HTMLTextAreaElement).value).toBe('Warm and candid.')
  fireEvent.change(personality, { target: { value: 'Calm under pressure.' } })
  fireEvent.blur(personality)

  await screen.findByText('Đã lưu')
  expect(assistants.save.mock.calls[0]![0].soul).toBe(CUSTOM_SOUL.replace('Warm and candid.', 'Calm under pressure.'))
})

it('replaces custom main text while preserving its personality section', async () => {
  assistants.read.mockResolvedValueOnce({ ok: true, card: card(LAN, { inherited: false, soul: CUSTOM_SOUL }) })
  await openLan()

  const main = await purposeField('Hướng dẫn')
  fireEvent.focus(main)
  fireEvent.change(main, { target: { value: 'A new brief.\n\n## Boundaries\n\nAsk before sending.' } })
  fireEvent.blur(main)

  await screen.findByText('Đã lưu')
  expect(assistants.save.mock.calls[0]![0].soul).toBe(
    '# Lan\n\nA new brief.\n\n## Boundaries\n\nAsk before sending.\n\n## Who you are\n\nWarm and candid.\n\n'
  )
})

it('lets the owner remove a preamble even when both persona sections already exist', async () => {
  const oldIntro = 'You are Researcher, a fact-checker.'
  const purpose = '## What you do\n\nLo lịch họp.'
  const personality = '## Who you are\n\nĐiềm tĩnh.'
  const stored = ['# Lan', oldIntro, purpose, personality].join('\n\n')
  assistants.read.mockResolvedValueOnce({ ok: true, card: card(LAN, { soul: stored }) })
  await openLan()
  await aboutReady()

  expect(window.document.querySelector('[data-assistant-card-about]')?.textContent).toBe('Lo lịch họp.')
  const main = await purposeField('Hướng dẫn')
  expect(main.value).toBe([oldIntro, purpose].join('\n\n'))
  expect(await screen.findByRole('textbox', { name: 'Tính cách' })).toHaveProperty('value', 'Điềm tĩnh.')

  fireEvent.change(main, { target: { value: purpose } })
  fireEvent.keyDown(main, { key: 'Enter', metaKey: true })

  await screen.findByText('Đã lưu')
  expect(assistants.save.mock.calls[0]![0].soul).toBe(['# Lan', purpose, personality].join('\n\n'))
  const shortField = await screen.findByRole('textbox', { name: 'Lan giúp bạn việc gì' })
  await waitFor(() => expect(shortField).toHaveProperty('value', 'Lo lịch họp.'))
  fireEvent.blur(shortField)
  expect(assistants.save).toHaveBeenCalledOnce()

  fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }))
  await waitFor(() => expect(assistants.save.mock.calls[1]?.[0].soul).toBe(stored))
})

it('renames the primary as owner decision D1 says, keeping the Atum mark and no Delete', async () => {
  render(<Window base={snapshot()} />)
  act(() => openAssistantCard({ kind: 'agent', principal: ATUM }))
  await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(ATUM))

  // The face is the Atum mark until a photo is chosen, whatever the name.
  const face = () => window.document.querySelector('.atum-card-avatar[data-atum-eclipse-face]')
  expect(face()).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Xóa/ })).toBeNull()
  expect(screen.getByRole('img', { name: 'Trợ lý chính' })).toBeTruthy()

  if (PRIMARY_ASSISTANT_KEEPS_NAME) {
    expect(await screen.findByRole('heading', { name: 'Atum' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Nhấn để đổi/ })).toBeNull()

    return
  }

  fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Atum. Nhấn để đổi' }))
  const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })
  fireEvent.change(field, { target: { value: 'Moon' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('Tên này dành cho trợ lý của Atum.')).toBeTruthy()

  fireEvent.change(field, { target: { value: 'Linh' } })
  fireEvent.keyDown(field, { key: 'Enter' })

  // The roster, the header and the palette read the same name: painted before the write answers.
  expect(rosterNames()).toContain('Linh')
  await screen.findByText('Đã đổi tên')
  expect(screen.getByRole('button', { name: 'Tên hiển thị, Linh. Nhấn để đổi' })).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Trợ lý chính' })).toBeTruthy()
  expect(face()).toBeTruthy()
  expect(assistants.save).toHaveBeenCalledExactlyOnceWith({
    principal: ATUM,
    expectedDefinitionRevision: 2,
    expectedIdentityRevision: 1,
    displayName: 'Linh'
  })

  // And back to Atum, which only the primary may be called.
  fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }))
  await screen.findByText('Đã hoàn tác')
  expect(assistants.save).toHaveBeenLastCalledWith(expect.objectContaining({ principal: ATUM, displayName: 'Atum' }))
})

it('removes an agent photo through the canonical assistant bridge', async () => {
  const base = snapshot()
  base.agents = base.agents?.map(each => each.principal === LAN
    ? { ...each, avatarUrl: 'https://cdn.atum.test/avatar.webp' }
    : each)
  render(<Window base={base} />)
  act(() => openAssistantCard({ kind: 'agent', principal: LAN }))
  await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))

  // Remove photo lives in the "…" menu now, not as a link under the face.
  expect(screen.queryByRole('button', { name: 'Gỡ ảnh' })).toBeNull()
  fireEvent.click(within(await openMore()).getByRole('menuitem', { name: 'Gỡ ảnh' }))
  await waitFor(() => expect(assistants.avatar).toHaveBeenCalledExactlyOnceWith({ principal: LAN, avatar: null }))
})

it('closes the name field on an unchanged name the rules now refuse, writing nothing', async () => {
  if (PRIMARY_ASSISTANT_KEEPS_NAME) {
    return
  }

  // A primary stored as "Atum Main" before the primary could only be called Atum as a whole.
  assistants.read.mockImplementation(async principal => ({
    ok: true,
    card: card(principal, { displayName: 'Atum Main' })
  }))
  const base = snapshot()
  base.agents = [agent(ATUM, 'Atum Main'), agent(LAN, 'Lan')]
  render(<Window base={base} />)
  act(() => openAssistantCard({ kind: 'agent', principal: ATUM }))
  await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(ATUM))

  fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Atum Main. Nhấn để đổi' }))
  const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })
  fireEvent.keyDown(field, { key: 'Enter' })

  expect(screen.queryByRole('textbox', { name: 'Tên hiển thị' })).toBeNull()
  expect(screen.queryByText('Tên này dành cho trợ lý của Atum.')).toBeNull()
  expect(assistants.save).not.toHaveBeenCalled()

  // Typing it again is a new name, and is refused.
  fireEvent.click(screen.getByRole('button', { name: 'Tên hiển thị, Atum Main. Nhấn để đổi' }))
  const again = screen.getByRole('textbox', { name: 'Tên hiển thị' })
  fireEvent.change(again, { target: { value: 'Atum  Main' } })
  fireEvent.keyDown(again, { key: 'Enter' })
  expect(await screen.findByText('Tên này dành cho trợ lý của Atum.')).toBeTruthy()
  expect(assistants.save).not.toHaveBeenCalled()
})

it('never says Matrix, Hermes or bot', async () => {
  await openLan()
  await screen.findByText('Lo lịch họp.', { selector: 'textarea' }).catch(() => undefined)
  const text = window.document.body.textContent ?? ''

  expect(text).not.toMatch(/Matrix|Hermes|\bbot\b|MB/i)
})

describe('where an assistant answers is said once, in its read-only place row (U1 supersedes 0.19.4 Q4)', () => {
  const LOCATION = /đám mây|Mac này|Trả lời trên/i

  /** Everything on the card except the one "Nơi ở" row every card shows (U1 parity). */
  function outsidePlaceRow(card: Element): string {
    const copy = card.cloneNode(true) as Element
    copy.querySelectorAll('[data-assistant-card-place], [data-assistant-card-home]').forEach(row => row.remove())

    return copy.textContent ?? ''
  }

  function openWith(agents: MatrixAgentView[], principal: string) {
    const base = { ...snapshot(), agents }
    render(<Window base={base} />)
    act(() => openAssistantCard({ kind: 'agent', principal }))
  }

  it('a cloud assistant’s card says nothing of where it answers and offers nothing it cannot do', async () => {
    const cloudAgent = vi.fn()
    Object.assign(window.atumMatrix, { cloudAgent })
    openWith([agent(ATUM, 'Atum'), agent(LAN, 'Lan', { ready: false, answering: 'cloud', readiness: undefined })], LAN)
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))
    await aboutReady()
    const card = window.document.querySelector<HTMLElement>('[data-assistant-card]')!

    // Cloud-only: every assistant lives in the cloud, so no row says so (owner 2026-11-26: "obsolete"),
    // and nothing on the card offers to move it.
    expect(card.querySelector('[data-assistant-card-place], [data-assistant-card-home]')).toBeNull()
    expect(card.querySelector('[data-agent-move], [data-assistant-card-answer-where]')).toBeNull()
    expect(outsidePlaceRow(card)).not.toMatch(LOCATION)
    // Canonical photos do not need the cloud agent's host; setup, move and Advanced stay absent.
    expect(card.querySelector('[data-assistant-card-avatar]')).toBeTruthy()
    expect(card.querySelector('[data-assistant-card-setup]')).toBeNull()
    expect(card.querySelector('[data-agent-advanced]')).toBeNull()
    // Hovering or focusing the face says nothing either.
    expect(card.querySelector('[data-matrix-tip], [role="tooltip"]')).toBeNull()
    expect(cloudAgent).not.toHaveBeenCalled()
  })

  it('renaming a cloud assistant leaves no note about when others see it', async () => {
    openWith([agent(ATUM, 'Atum'), agent(LAN, 'Lan', { ready: false, answering: 'cloud', readiness: undefined })], LAN)
    fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' }))
    const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })
    fireEvent.change(field, { target: { value: 'Lan Anh' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(assistants.save).toHaveBeenCalledOnce())
    expect(await screen.findByText('Đã đổi tên')).toBeTruthy()
    const text = outsidePlaceRow(window.document.querySelector('[data-assistant-card]')!)

    expect(text).not.toMatch(/trực tuyến/)
    expect(text).not.toMatch(LOCATION)
  })

  it('an assistant that runs here keeps its photo and offers no move and no Advanced section', async () => {
    const cloudAgent = vi.fn(async () => ({ state: 'cancelled' as const }))
    Object.assign(window.atumMatrix, { cloudAgent })
    // Main would still allow the move here; every assistant is cloud-first now, so nothing offers it.
    openWith([agent(ATUM, 'Atum'), agent(LAN, 'Lan')], LAN)
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))
    await aboutReady()
    const card = window.document.querySelector<HTMLElement>('[data-assistant-card]')!

    expect(card.querySelector('[data-assistant-card-avatar]')).toBeTruthy()
    expect(card.querySelector('[data-agent-advanced], [data-agent-move]')).toBeNull()
    expect(screen.queryByText('Nâng cao')).toBeNull()
    expect(card.textContent).not.toMatch(LOCATION)
    expect(cloudAgent).not.toHaveBeenCalled()
  })

  it('an assistant that runs here but is not ready says so plainly, with its action', async () => {
    openWith(
      [agent(ATUM, 'Atum'), agent(LAN, 'Lan', { ready: false, readiness: { phase: 'blocked', code: 'x', since: 1 } })],
      LAN
    )

    const row = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-assistant-card-setup]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(row.textContent).not.toMatch(LOCATION)
    expect(within(row).getByRole('button', { name: 'Thiết lập' })).toBeTruthy()
  })
})

describe('a cloud-route assistant this Mac runs', () => {
  const blocked = { phase: 'blocked' as const, code: 'x', since: 1 }

  function openWith(agents: MatrixAgentView[], principal: string) {
    render(<Window base={{ ...snapshot(), agents }} />)
    act(() => openAssistantCard({ kind: 'agent', principal }))
  }

  it.each([
    ['answering', true],
    ['standby', false]
  ] as const)(
    'offers local setup only when a legacy Mac still answers (%s)',
    async (macRole, setup) => {
      openWith(
        [agent(ATUM, 'Atum'), agent(LAN, 'Lan', { ready: false, answering: 'cloud', macRole, readiness: blocked })],
        LAN
      )

      await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))
      await aboutReady()
      expect(Boolean(window.document.querySelector('[data-assistant-card-setup]'))).toBe(setup)
    }
  )

  it('offers no setup for one that is ready, or that no Mac runs', async () => {
    openWith([agent(ATUM, 'Atum'), agent(LAN, 'Lan', { ready: true, answering: 'cloud', macRole: 'answering' })], LAN)
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))
    await aboutReady()
    expect(window.document.querySelector('[data-assistant-card-setup]')).toBeNull()
    cleanup()
    $assistantCard.set(null)

    openWith([agent(ATUM, 'Atum'), agent(LAN, 'Lan', { ready: false, answering: 'cloud', readiness: undefined })], LAN)
    await aboutReady()
    expect(window.document.querySelector('[data-assistant-card-setup]')).toBeNull()
  })
})

async function openWhatItDoes() {
  await openLan()
  const field = await purposeField()
  await waitFor(() => expect(field.value).toBe('Lo lịch họp.'))
  act(() => field.focus())

  return field
}

const aboutEditor = () => window.document.querySelector<HTMLElement>('[data-assistant-card-about-editor]')

it('shows what it helps with as plain prose, and Edit opens the editor with the raw field', async () => {
  await openLan()
  await aboutReady()

  expect(window.document.querySelector('[data-assistant-card-about]')?.textContent).toBe('Lo lịch họp.')
  expect(screen.queryByRole('textbox')).toBeNull()

  const field = await purposeField()
  expect(screen.getByRole('dialog', { name: 'Về Lan' })).toBeTruthy()
  expect(window.document.activeElement).toBe(field)
  // The footnote moved into the editor.
  expect(within(aboutEditor()!).getByText('Thay đổi áp dụng từ tin nhắn tiếp theo.')).toBeTruthy()
})

it('says "Not set yet." when there is nothing to show, and Edit is still there', async () => {
  assistants.read.mockResolvedValueOnce({ ok: true, card: card(LAN, { soul: '# Lan\n\n## Who you are\n\nĐiềm tĩnh.\n\n## What you do\n\n' }) })
  await openLan()
  await aboutReady()

  expect(window.document.querySelector('[data-assistant-card-about]')?.textContent).toBe('Chưa có.')
})

it('opens the editor on its personality from the Personality row', async () => {
  await openLan()
  await aboutReady()
  fireEvent.click(screen.getByRole('button', { name: 'Tính cách, Điềm tĩnh.' }))

  const field = await screen.findByRole('textbox', { name: 'Tính cách' })
  await waitFor(() => expect(window.document.activeElement).toBe(field))
})

it('saves "what it does" on ⌘Return in the editor', async () => {
  const field = await openWhatItDoes()
  fireEvent.change(field, { target: { value: 'Lo lịch họp và email.' } })
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  await screen.findByText('Đã lưu')
  expect(assistants.save.mock.calls[0]![0].soul).toContain('## What you do\n\nLo lịch họp và email.')
})

it('saves on Done, and Esc in a field puts it back; the next Esc closes the editor, not the card', async () => {
  const field = await openWhatItDoes()
  fireEvent.change(field, { target: { value: 'Lo lịch họp và email.' } })
  fireEvent.keyDown(field, { key: 'Escape' })

  expect(field.value).toBe('Lo lịch họp.')
  expect(aboutEditor()).toBeTruthy()
  expect(assistants.save).not.toHaveBeenCalled()

  fireEvent.keyDown(window.document.activeElement ?? window.document.body, { key: 'Escape' })
  await waitFor(() => expect(aboutEditor()).toBeNull())
  expect($assistantCard.get()).not.toBeNull()

  const again = await purposeField()
  act(() => again.focus())
  fireEvent.change(again, { target: { value: 'Lo lịch họp và email.' } })
  fireEvent.click(within(aboutEditor()!).getByRole('button', { name: 'Xong' }))

  await waitFor(() => expect(assistants.save).toHaveBeenCalledOnce())
  expect(assistants.save.mock.calls[0]![0].soul).toContain('## What you do\n\nLo lịch họp và email.')
  await waitFor(() => expect(aboutEditor()).toBeNull())
  await waitFor(() => expect(window.document.querySelector('[data-assistant-card-about]')?.textContent).toBe('Lo lịch họp và email.'))
})

it('Esc in "what it does" puts back what was saved and leaves the card open, writing nothing', async () => {
  const field = await openWhatItDoes()
  fireEvent.change(field, { target: { value: 'Lo lịch họp và email.' } })
  fireEvent.keyDown(field, { key: 'Escape' })

  expect(field.value).toBe('Lo lịch họp.')
  expect(window.document.activeElement).not.toBe(field)
  expect($assistantCard.get()).not.toBeNull()
  expect(assistants.save).not.toHaveBeenCalled()
})

it('saves "what it does" once when the person is done, not at every pause in typing', async () => {
  const field = await openWhatItDoes()
  fireEvent.change(field, { target: { value: 'Lo lịch họp' } })
  fireEvent.change(field, { target: { value: 'Lo lịch họp và email.' } })
  await act(() => new Promise(resolve => setTimeout(resolve, 1_000)))
  expect(assistants.save).not.toHaveBeenCalled()

  act(() => field.blur())
  await screen.findByText('Đã lưu')
  expect(assistants.save).toHaveBeenCalledOnce()
  expect(assistants.save.mock.calls[0]![0].soul).toContain('## What you do\n\nLo lịch họp và email.')
})

it('keeps what was typed when the card closes with the field still open', async () => {
  const field = await openWhatItDoes()
  fireEvent.change(field, { target: { value: 'Lo lịch họp và email.' } })
  act(() => $assistantCard.set(null))

  await waitFor(() => expect(assistants.save).toHaveBeenCalledOnce())
  expect(assistants.save.mock.calls[0]![0].soul).toContain('## What you do\n\nLo lịch họp và email.')
})

describe('the About editor with long instructions', () => {
  const LONG = [
    'Nghiên cứu và phân tích cho nhà đầu tư.',
    '',
    '## Research',
    '',
    ...Array.from({ length: 40 }, (_, index) => `- Bullet ${index + 1}: desk research, models, memos and sources.`),
    '',
    '## How to work',
    '',
    '- Lead with the answer.',
    '  - Then the evidence, indented as typed.'
  ].join('\n')

  it('keeps a long multi-section text exactly as typed, whole, and saves it on Done', async () => {
    const field = await openWhatItDoes()
    fireEvent.change(field, { target: { value: LONG } })

    // Nothing cut, nothing reflowed: headings, bullets, blank lines and indentation stay.
    expect(field.value).toBe(LONG)
    expect(field.maxLength).toBe(-1)

    fireEvent.click(within(aboutEditor()!).getByRole('button', { name: 'Xong' }))
    await waitFor(() => expect(assistants.save).toHaveBeenCalledOnce())
    const soul = assistants.save.mock.calls[0]![0].soul!
    expect(soul).toContain('- Bullet 40: desk research, models, memos and sources.')
    expect(soul).toContain('  - Then the evidence, indented as typed.')
    await waitFor(() => expect(aboutEditor()).toBeNull())

    // Reopened, the saved text reads back exactly as it was typed (its headings stay inside the field).
    expect((await purposeField()).value).toBe(LONG)
  })

  it('gives the personality several lines, wrapping one paragraph, and keeps it whole', async () => {
    await openLan()
    await aboutReady()
    fireEvent.click(screen.getByRole('button', { name: 'Tính cách, Điềm tĩnh.' }))
    const field = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Tính cách' })
    const paragraph = 'Sắc sảo, hoài nghi và thẳng thắn. '.repeat(12).trim()

    expect(field.rows).toBeGreaterThanOrEqual(3)
    fireEvent.change(field, { target: { value: paragraph } })
    expect(field.value).toBe(paragraph)

    fireEvent.click(within(aboutEditor()!).getByRole('button', { name: 'Xong' }))
    await waitFor(() => expect(assistants.save).toHaveBeenCalledOnce())
    expect(assistants.save.mock.calls[0]![0].soul).toContain(`## Who you are\n\n${paragraph}`)
  })

  it('reopened before the save lands, shows the saved text once it does, and the next edit saves over it', async () => {
    // Each save answers only when the test says so.
    const saves: Array<() => void> = []

    assistants.save.mockImplementation(
      (change: Parameters<MatrixAssistantCardsBridge['save']>[0]) =>
        new Promise(resolve =>
          saves.push(() =>
            resolve({
              ok: true,
              card: card(change.principal, { soul: change.soul ?? SOUL, definitionRevision: 3, identityRevision: 2 })
            })
          )
        )
    )

    const field = await openWhatItDoes()
    fireEvent.change(field, { target: { value: 'Lo lịch họp và email.' } })
    fireEvent.click(within(aboutEditor()!).getByRole('button', { name: 'Xong' }))
    await waitFor(() => expect(aboutEditor()).toBeNull())

    // Reopened at once: the field is focused, the save is still on its way.
    const again = await purposeField()
    await waitFor(() => expect(window.document.activeElement).toBe(again))
    expect(saves).toHaveLength(1)
    await act(async () => saves[0]!())
    await waitFor(() => expect(again.value).toBe('Lo lịch họp và email.'))

    fireEvent.change(again, { target: { value: 'Lo lịch họp, email và hoá đơn.' } })
    act(() => again.blur())
    await waitFor(() => expect(saves).toHaveLength(2))
    await act(async () => saves[1]!())

    await waitFor(() => expect(assistants.save).toHaveBeenCalledTimes(2))
    expect(assistants.save.mock.calls[1]![0].soul).toContain('## What you do\n\nLo lịch họp, email và hoá đơn.')
    expect(screen.queryByText('Mục này đã thay đổi trong lúc bạn chỉnh sửa. Đang hiển thị bản mới nhất.')).toBeNull()
  })

  it('keeps typing that is not saved yet when a newer saved value arrives', async () => {
    const field = await openWhatItDoes()
    fireEvent.change(field, { target: { value: 'Đang gõ dở' } })

    // Another field's save brings a new card while this one still holds typing.
    const personality = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Tính cách' })
    act(() => personality.focus())
    fireEvent.change(personality, { target: { value: 'Vui vẻ.' } })
    fireEvent.keyDown(personality, { key: 'Enter' })
    await screen.findByText('Đã lưu')

    expect(field.value).toBe('Đang gõ dở')
  })
})

it('keeps an open personality draft when the card closes', async () => {
  await openLan()
  await aboutReady()
  fireEvent.click(await screen.findByRole('button', { name: /^Tính cách/ }))
  const field = await screen.findByRole('textbox', { name: 'Tính cách' })
  fireEvent.change(field, { target: { value: 'Vui vẻ.' } })
  act(() => $assistantCard.set(null))

  await waitFor(() => expect(assistants.save).toHaveBeenCalledOnce())
  expect(assistants.save.mock.calls[0]![0].soul).toContain('## Who you are\n\nVui vẻ.')
})

it('refuses a look-alike of Atum’s names in the card, with a reason, and writes nothing', async () => {
  await openLan()
  fireEvent.click(await screen.findByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' }))
  const field = screen.getByRole('textbox', { name: 'Tên hiển thị' })

  fireEvent.change(field, { target: { value: 'Mòon' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('Tên này dành cho trợ lý của Atum.')).toBeTruthy()

  // Another script's look-alike letter: named, with what a name may use.
  fireEvent.change(field, { target: { value: '\uA4EEtum' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(
    await screen.findByText(
      "“\uA4EE” thuộc bảng chữ khác. Tên dùng chữ Latinh hoặc tiếng Việt, chữ Trung, Nhật, Hàn, chữ số, emoji và ' - . & ,"
    )
  ).toBeTruthy()

  fireEvent.change(field, { target: { value: 'Lan ✅' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('Tên không được có dấu tích.')).toBeTruthy()

  fireEvent.change(field, { target: { value: 'Mo\u00ADon' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('Tên có ký tự ẩn hoặc không dùng được. Hãy gõ lại.')).toBeTruthy()

  fireEvent.change(field, { target: { value: 'Lan \u{1F170}\uFE0F' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('“\u{1F170}\uFE0F” là chữ hoặc số trong khung, nên không dùng được trong tên.')).toBeTruthy()

  fireEvent.change(field, { target: { value: 'Lan $' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText("Tên không dùng được “$”. Hãy dùng chữ cái, chữ số, emoji và ' - . & ,")).toBeTruthy()

  fireEvent.change(field, { target: { value: '\u0301Lan' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('Dấu “\u25CC\u0301” không nằm trên chữ nào. Hãy gõ lại.')).toBeTruthy()

  fireEvent.change(field, { target: { value: 'さくら민수' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByText('Tên không thể vừa có chữ kana Nhật vừa có chữ Hàn.')).toBeTruthy()
  expect(assistants.save).not.toHaveBeenCalled()
})

describe('the assistant’s public handle', () => {
  const LAN_ASSISTANT = '00000000-0000-4000-8000-0d1d7248044a'

  function withDirectory(base: MatrixSnapshot): MatrixSnapshot {
    return {
      ...base,
      domainEnabled: true,
      agents: base.agents?.map(each => (each.principal === LAN ? { ...each, assistantId: LAN_ASSISTANT } : each))
    } as MatrixSnapshot
  }

  function directory() {
    const requests: MatrixAliasRequest[] = []
    let held: string | null = null

    const aliases: MatrixAliasBridge = {
      pending: async () => ({ ok: true, request: null }),
      request: vi.fn(async input => {
        requests.push(input)

        if (input.action === 'current') {
          return { ok: true as const, value: { kind: 'current' as const, alias: held ? { handle: held, generation: 1 } : null } }
        }

        if (input.action === 'check') {
          return { ok: true as const, value: { kind: 'check' as const, handle: input.handle, available: true, code: null } }
        }

        if (input.action === 'claim') {
          held = input.handle

          return { ok: true as const, value: { kind: 'claim' as const, handle: input.handle, generation: 1 } }
        }

        return { ok: false as const, error: 'unavailable' as const }
      })
    }

    window.atumMatrix = { ...window.atumMatrix, aliases } as unknown as MatrixUiBridge

    return requests
  }

  it('is chosen on the card itself: offered from the name, checked, confirmed, then shown', async () => {
    const requests = directory()
    render(<Window base={withDirectory(snapshot())} />)
    act(() => openAssistantCard({ kind: 'agent', principal: LAN }))

    // The same two names as the "Trợ lý mới" sheet: the display name above, the bot handle from
    // the "…" menu (revamp 2026-11-28), in the same editor, in a popover.
    expect(window.document.querySelector('[data-assistant-card-handle]')).toBeNull()
    fireEvent.click(within(await openMore()).getByRole('menuitem', { name: 'Đổi @tên…' }))

    const section = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-assistant-card-handle]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(section.getAttribute('aria-label')).toBe('Tên bot')
    expect(screen.getByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' })).toBeTruthy()
    expect(await screen.findByText('Chưa có tên bot')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Chọn tên bot' }))
    // The field holds the part before the fixed _bot, filled from the name.
    expect((screen.getByRole('textbox', { name: 'Tên bot' }) as HTMLInputElement).value).toBe('lan')
    expect(section.textContent).toContain('_bot')
    await screen.findByText('@lan_bot còn trống.', undefined, { timeout: 2500 })

    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    const dialog = await screen.findByRole('dialog', { name: 'Dùng tên này?' })
    expect(dialog.textContent).toContain('@lan_bot sẽ là tên bot của Lan.')
    fireEvent.click(screen.getByRole('button', { name: 'Dùng tên' }))

    // Shown under the name too, with what it is for as its tooltip.
    await waitFor(() => expect(window.document.querySelector('[data-assistant-card-handle-line]')?.textContent).toBe('@lan_bot'))
    expect(requests.filter(request => request.action === 'claim')).toEqual([
      expect.objectContaining({ action: 'claim', handle: 'lan_bot', assistantId: LAN_ASSISTANT })
    ])
  })

  it('Escape leaves the handle field, not the card', async () => {
    directory()
    render(<Window base={withDirectory(snapshot())} />)
    act(() => openAssistantCard({ kind: 'agent', principal: LAN }))
    fireEvent.click(within(await openMore()).getByRole('menuitem', { name: 'Đổi @tên…' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Chọn tên bot' }))
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Tên bot' }), { key: 'Escape' })

    expect(screen.queryByRole('textbox', { name: 'Tên bot' })).toBeNull()
    expect(screen.getByText('Chưa có tên bot')).toBeTruthy()
  })

  it('is not offered where the directory is not on', async () => {
    directory()
    await openLan()
    expect(screen.getByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' })).toBeTruthy()
    expect(screen.queryByText('Chưa có tên bot')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Chọn tên bot' })).toBeNull()
    expect(within(await openMore()).queryByRole('menuitem', { name: 'Đổi @tên…' })).toBeNull()
  })

  it('copies the handle it holds from the "…" menu', async () => {
    directory()
    const writeText = vi.fn(async () => {})
    window.atumMatrix = { ...window.atumMatrix, clipboard: { writeText } } as unknown as MatrixUiBridge
    const aliases = window.atumMatrix.aliases!
    vi.mocked(aliases.request).mockImplementation(async input =>
      input.action === 'current'
        ? { ok: true as const, value: { kind: 'current' as const, alias: { handle: 'lan_bot', generation: 1 } } }
        : { ok: false as const, error: 'unavailable' as const }
    )
    render(<Window base={withDirectory(snapshot())} />)
    act(() => openAssistantCard({ kind: 'agent', principal: LAN }))

    await waitFor(() => expect(window.document.querySelector('[data-assistant-card-handle-line]')?.textContent).toBe('@lan_bot'))
    fireEvent.click(within(await openMore()).getByRole('menuitem', { name: 'Sao chép @lan_bot' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('@lan_bot'))
  })
})

describe('the header’s "…" menu', () => {
  it('holds rename and delete for an assistant, and Rename opens the name field', async () => {
    await openLan()
    await screen.findByText('Xong')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tên hiển thị, Lan. Nhấn để đổi' }).hasAttribute('disabled')).toBe(false))

    // Delete is not a row on the card any more.
    expect(window.document.querySelector('[data-assistant-card-delete]')).toBeNull()
    const menu = await openMore()
    expect(within(menu).getByRole('menuitem', { name: 'Xóa Lan…' })).toBeTruthy()

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Đổi tên…' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Tên hiển thị' })).toBeTruthy())
  })

  it('opens the delete confirmation from its last item', async () => {
    await openLan()
    await screen.findByText('Xong')
    fireEvent.click(within(await openMore()).getByRole('menuitem', { name: 'Xóa Lan…' }))

    expect(await screen.findByRole('dialog', { name: /Lan/ })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Lan info' })).toBeNull()
  })

  it('gives the primary no Delete', async () => {
    render(<Window base={snapshot()} />)
    act(() => openAssistantCard({ kind: 'agent', principal: ATUM }))
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(ATUM))
    await screen.findByText('Xong')

    const menu = await openMore().catch(() => null)
    expect(menu ? within(menu).queryByRole('menuitem', { name: /^Xóa/ }) : null).toBeNull()
  })
})

describe('the pet row', () => {
  const withStore = (base: MatrixSnapshot) => ({ ...base, apps: { apps: [] }, petScope: 'scope' }) as unknown as MatrixSnapshot

  it('never renders a pet row or pet menu item on an assistant card (pets live in Work)', async () => {
    window.atumMatrix = {
      ...window.atumMatrix,
      pets: { read: vi.fn(async () => ({ sprite: { enabled: true, displayName: 'Pip' } })) }
    } as unknown as MatrixUiBridge
    await openLan(undefined, withStore(snapshot()))
    await screen.findByText('Xong')

    expect(window.document.querySelector('[data-assistant-card-pet]')).toBeNull()
    const menu = await openMore()
    expect(menu.querySelector('[data-assistant-card-menu-pet]')).toBeNull()
    expect(within(menu).queryByRole('menuitem', { name: 'Chọn thú cưng…' })).toBeNull()
    expect(within(menu).queryByRole('menuitem', { name: 'Đổi thú cưng…' })).toBeNull()
  })
})

describe('the failover policy on the card', () => {
  it('has no “Nơi trả lời” row when the assistant has no policy', async () => {
    await openLan()
    expect(window.document.querySelector('[data-assistant-card-answer-where]')).toBeNull()
  })

  it('shows no place row for a cloud assistant and never the legacy execution-order editor, without an authoritative home', async () => {
    const base = snapshot()
    const policy = policyView()
    const read = vi.fn(async () => policy)
    base.agents = base.agents?.map(each =>
      each.principal === LAN ? { ...each, answering: 'cloud' as const, executionPolicy: policy } : each
    )

    const sourcesRead = vi.fn(async () => ({
      gates: { google: true, folders: true, messages: true, browser: true, location: true, team_spaces: true },
      sources: [],
      macs: [
        { id: 'air', name: 'MacBook Air', thisMac: true, state: 'needs_permission' as const },
        { id: 'mini', name: 'Mac mini', thisMac: false, state: 'ready' as const }
      ]
    }))

    window.atumMatrix = {
      assistants,
      command: vi.fn().mockResolvedValue(null),
      executionPolicy: { read, save: vi.fn() } as unknown as MatrixExecutionPolicyBridge,
      agentSources: { read: sourcesRead, set: vi.fn() }
    } as unknown as MatrixUiBridge

    render(<Window base={base} />)
    act(() => openAssistantCard({ kind: 'agent', principal: LAN }))
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))

    expect(window.document.querySelector('[data-assistant-card-answer-where]')).toBeNull()
    // "Lives on: The cloud" is gone under cloud-only; the Macs it can use are the panel's Your devices row.
    expect(window.document.querySelector('[data-assistant-card-place], [data-assistant-card-home]')).toBeNull()
    expect(read).not.toHaveBeenCalled()
  })

  it('keeps the read-only place row, with the Macs it can use, for an assistant still answering on this Mac', async () => {
    const base = snapshot()
    base.agents = base.agents?.map(each =>
      each.principal === LAN ? { ...each, answering: undefined, macRole: 'answering' as const } : each
    )

    const sourcesRead = vi.fn(async () => ({
      gates: { google: true, folders: true, messages: true, browser: true, location: true, team_spaces: true },
      sources: [],
      macs: [{ id: 'air', name: 'MacBook Air', thisMac: true, state: 'needs_permission' as const }]
    }))

    window.atumMatrix = {
      assistants,
      command: vi.fn().mockResolvedValue(null),
      agentSources: { read: sourcesRead, set: vi.fn() }
    } as unknown as MatrixUiBridge

    render(<Window base={base} />)
    act(() => openAssistantCard({ kind: 'agent', principal: LAN }))
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))

    const row = window.document.querySelector<HTMLElement>('[data-assistant-card-place]')!
    expect(row.textContent).toContain('Máy này')
    fireEvent.click(row)

    const popover = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-agent-home-popover] [data-agent-home-can-use]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(popover.querySelector('button[data-agent-home-can-use-mac="needs_permission"]')?.textContent).toContain('Cần cấp quyền')
  })

  it('shows only D1 home when an authoritative home and a legacy policy coexist', async () => {
    const base = snapshot()
    const policy = policyView()

    // Still on a Mac (cloud-only shows the home row only away from the cloud: the way back to it).
    const home: NonNullable<MatrixAgentView['home']> = {
      lives: { kind: 'mac', name: 'Mac mini', thisMac: false },
      move: null,
      targets: [{ id: '00000000-0000-4000-8000-b454f82c5857', name: 'Mac mini' }],
      issue: null,
      placement: {
        profile: 'atum.agent-home/2.5',
        moveAvailable: true,
        current: '00000000-0000-4000-8000-b454f82c5857',
        reachability: 'reachable',
        modelStatus: 'applied',
        destinations: [
          { id: 'cloud', kind: 'cloud', name: '', thisMac: false, eligibility: 'ready', catalogRevision: 0, models: [] },
          {
            id: '00000000-0000-4000-8000-b454f82c5857',
            kind: 'mac',
            name: 'Mac mini',
            thisMac: false,
            eligibility: 'ready',
            catalogRevision: 1,
            models: []
          }
        ]
      }
    }

    base.agents = base.agents?.map(each =>
      each.principal === LAN ? { ...each, executionPolicy: policy, home } : each
    )
    window.atumMatrix = {
      assistants,
      command: vi.fn().mockResolvedValue(null),
      executionPolicy: { read: vi.fn(), save: vi.fn() } as unknown as MatrixExecutionPolicyBridge,
      agentHome: {
        read: vi.fn(async () => home),
        preflight: vi.fn(),
        move: vi.fn(),
        cancel: vi.fn(),
        model: vi.fn(),
        prepare: vi.fn()
      }
    } as unknown as MatrixUiBridge

    render(<Window base={base} />)
    act(() => openAssistantCard({ kind: 'agent', principal: LAN }))
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))

    expect(window.document.querySelector('[data-assistant-card-home]')).toBeTruthy()
    expect(window.document.querySelector('[data-assistant-card-answer-where]')).toBeNull()
  })
})

describe('where the assistant lives on the card', () => {
  const home: MatrixAgentView['home'] = {
    lives: { kind: 'mac', name: 'MacBook', thisMac: true },
    move: null,
    targets: [{ id: '00000000-0000-4000-8000-b454f82c5857', name: 'Mac mini' }],
    issue: null
  }

  const bridge = {
    read: vi.fn(),
    preflight: vi.fn(),
    move: vi.fn(),
    cancel: vi.fn(),
    model: vi.fn(),
    prepare: vi.fn()
  }

  async function open(agentHome: MatrixAgentView['home'], withBridge: boolean) {
    const base = snapshot()
    base.agents = base.agents?.map(each => (each.principal === LAN && agentHome ? { ...each, home: agentHome } : each))
    window.atumMatrix = {
      assistants,
      command: vi.fn().mockResolvedValue(null),
      ...(withBridge ? { agentHome: bridge } : {})
    } as unknown as MatrixUiBridge

    render(<Window base={base} />)
    act(() => openAssistantCard({ kind: 'agent', principal: LAN }))
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(LAN))
  }

  it('shows the Mac it lives on, in the owner’s name for it', async () => {
    await open(home, true)

    const row = window.document.querySelector<HTMLElement>('[data-assistant-card-home]')!
    expect(row.textContent).toContain('Đang ở trên')
    expect(row.textContent).toContain('MacBook · máy này')
  })

  it('does not claim a D1 home before authoritative home data exists', async () => {
    await open(undefined, true)

    expect(window.document.querySelector('[data-assistant-card-home]')).toBeNull()
    cleanup()

    // A window without the bridge has nothing to read or move with, so it draws no row at all.
    await open(home, false)
    expect(window.document.querySelector('[data-assistant-card-home]')).toBeNull()
  })

  it('keeps the known cloud place on a stale snapshot and Retry performs another read', async () => {
    const stale: MatrixAgentView['home'] = {
      lives: { kind: 'cloud' },
      move: null,
      targets: [],
      issue: 'placement_stale'
    }

    bridge.read.mockResolvedValue(stale)
    await open(stale, true)

    fireEvent.click(window.document.querySelector<HTMLElement>('[data-assistant-card-home]')!)
    await waitFor(() => expect(bridge.read).toHaveBeenCalledTimes(1))
    expect(window.document.querySelector('[data-agent-home-current]')?.textContent).toContain('Đám mây')
    expect(window.document.querySelector('[data-agent-home-popover]')?.textContent).toContain('cần sửa vị trí đã lưu')

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(bridge.read).toHaveBeenCalledTimes(2))
  })
})

describe('one assistant card, the primary included', () => {
  const home: MatrixAgentView['home'] = {
    lives: { kind: 'mac', name: 'MacBook', thisMac: true },
    move: null,
    targets: [],
    issue: null
  }

  const rowsOf = () =>
    [...window.document.querySelectorAll<HTMLElement>('.atum-card-body .atum-settings-group > *')]
      // The primary's privilege: no Delete. Every other row is the same.
      .filter(row => !row.hasAttribute('data-assistant-card-delete'))
      .map(row => {
      const tag = row.tagName.toLowerCase()
      // Its section too (revamp 2026-11-28): the same row in another section is not the same card.
      const section = row.closest('[data-assistant-card-section]')?.getAttribute('data-assistant-card-section') ?? 'notice'

      const attributes = [
        'data-assistant-card-home',
        'data-assistant-card-pet',
        'data-assistant-card-skills',
        'data-assistant-card-background-sweep',
        'data-assistant-card-routines',
        'data-assistant-card-check-ins',
        'data-assistant-card-model-destination',
        'data-assistant-card-persona',
        'data-assistant-card-personality',
        'data-atum-routines-row'
      ]
        .filter(name => row.hasAttribute(name))
        .sort()
        .join(',')

      return `${section}/${tag}:${row.getAttribute('data-agent-home-row') ?? ''}:${attributes}`
    })

  const personaRows = () =>
    [...window.document.querySelectorAll<HTMLElement>('[data-assistant-card-persona] [data-assistant-card-personality]')].length

  async function openCard(principal: string, extra: (agent: MatrixAgentView) => MatrixAgentView) {
    const base = snapshot()
    base.agents = base.agents?.map(each => (each.principal === principal ? extra({ ...each, home }) : each))
    window.atumMatrix = {
      assistants,
      command: vi.fn().mockResolvedValue(null),
      modelDestinations: {
        read: vi.fn(async principal => base.agents?.find(agent => agent.principal === principal)?.modelDestinations),
        write: vi.fn(async () => ({ status: 'saved' as const })),
        writeSubscription: vi.fn(async () => ({ status: 'saved' as const })),
        cap: vi.fn(async () => ({ status: 'saved' as const }))
      },
      agentHome: {
        read: vi.fn(async principal => base.agents?.find(agent => agent.principal === principal)?.home),
        preflight: vi.fn(async () => ({ ok: false as const, reason: 'unused' })),
        move: vi.fn(async () => ({ ok: false as const, reason: 'unused' })),
        cancel: vi.fn(async () => ({ ok: false })),
        model: vi.fn(async () => ({ status: 'refused' as const })),
        prepare: vi.fn(async () => ({ ok: false as const, reason: 'unused' }))
      } as unknown as MatrixUiBridge['agentHome'],
      backgroundSweep: {
        read: vi.fn(async () => ({
          profile: MATRIX_BACKGROUND_SWEEP_SETTING_PROFILE,
          assistantId: '00000000-0000-4000-8000-288c0dd127cf',
          enabled: false,
          revision: 1,
          activeForOwner: true
        })),
        save: vi.fn()
      } as unknown as MatrixBackgroundSweepBridge,
      routines: {
        read: vi.fn(async (principal: string) => ({
          ok: true as const,
          snapshot: {
            assistantId: '00000000-0000-4000-8000-5b3379da4cd1',
            assistantPrincipal: principal,
            serverTime: 1,
            legacyState: 'clear' as const,
            routines: []
          }
        }))
      } as unknown as MatrixRoutinesBridge
    } as unknown as MatrixUiBridge

    render(<Window base={base} />)
    act(() => openAssistantCard({ kind: 'agent', principal }))
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(principal))
    await screen.findByText('Xong')
  }

  it('draws the same rows for template, primary and custom personas, apart from primary privileges', async () => {
    // The primary's own persona is the built-in paragraph (no two-section template) and the
    // platform seeded it, so `inherited` is false — the shape that used to lose "Tính cách".
    assistants.read.mockImplementation(async principal => ({
      ok: true,
      card: card(principal, {
        ...(principal === 'agent-mai' ? { displayName: 'Mai' } : {}),
        inherited: false,
        soul: principal === ATUM
          ? '# Atum\n\nYou are Atum, the person’s own assistant in the Atum app. If they give you another name, use it from then on and remember it.\n\nBe warm and brief.'
          : principal === 'agent-mai'
            ? '# Mai\n\nYou are Mai, a hand-written research partner.\n\n## Rules\n\nKeep citations exact.'
            : SOUL
      })
    }))

    const withModel = (each: MatrixAgentView) => ({
      ...each,
      home,
      modelDestinations: {
        recommended: 'nguyet-thuc' as const,
        here: 'nguyet-thuc' as const,
        choices: [{
          id: 'cloud', kind: 'cloud' as const, current: 'nguyet-thuc' as const, recommended: true,
          models: ['nguyet-thuc' as const], unavailable: []
        }]
      }
    })

    await openCard(ATUM, withModel)
    const primary = rowsOf()
    const primaryPersona = personaRows()
    cleanup()

    await openCard(LAN, withModel)
    const template = rowsOf()
    const templatePersona = personaRows()
    cleanup()

    await openCard('agent-mai', withModel)
    const custom = rowsOf()
    const customPersona = personaRows()
    const customField = await purposeField('Hướng dẫn')

    // The documented privilege: the primary has no Delete row (it lives outside the rows group).
    expect(primary).toEqual(template)
    expect(primary).toEqual(custom)
    expect(primaryPersona).toBe(1)
    expect(templatePersona).toBe(1)
    expect(customPersona).toBe(1)
    expect(customField.value).toBe('You are Mai, a hand-written research partner.\n\n## Rules\n\nKeep citations exact.')
    expect(primary.some(row => row.includes('data-assistant-card-home'))).toBe(true)
    expect(primary.some(row => row.includes('data-assistant-card-model-destination'))).toBe(true)
    cleanup()

    await openCard(ATUM, withModel)
    expect(within(await openMore()).queryByRole('menuitem', { name: /^Xóa/ })).toBeNull()
    cleanup()

    await openCard(LAN, withModel)
    expect(within(await openMore()).getByRole('menuitem', { name: 'Xóa Lan…' })).toBeTruthy()
  })

  it('shows the primary’s “Tính cách” row even when its card carries the built-in persona', async () => {
    assistants.read.mockImplementation(async principal => ({
      ok: true,
      card: card(principal, {
        soul: principal === ATUM
          ? '# Atum\n\nYou are Atum, the person’s own assistant in the Atum app. If they give you another name, use it from then on and remember it.\n\nBe warm and brief.'
          : SOUL
      })
    }))

    await openCard(ATUM, each => ({ ...each, home }))
    await aboutReady()

    expect(screen.getByRole('button', { name: /^Tính cách/ })).toBeTruthy()
    expect(window.document.querySelector('[data-assistant-card-about]')?.textContent).toBe('Be warm and brief.')
    const field = await purposeField('Atum giúp bạn việc gì')
    expect(field.value).toBe('Be warm and brief.')
  })
})

describe('who else the assistant talks to (MSG-SLICE-4/5)', () => {
  const ASSISTANT_ID = '00000000-0000-4000-8000-aaaaaaaa1111'
  const AGENT_PRINCIPAL = '00000000-0000-4000-8000-dddddddd4444'

  it('shows "Guests & introductions" and "Bot-to-bot chats" in their own section and queries by agent.principal', async () => {
    const guestIntro = {
      list: vi.fn(async () => ({ ok: true as const, contacts: [] })),
      send: vi.fn(),
      set: vi.fn()
    }
    const peerBots = { request: vi.fn(async () => ({ ok: true as const, value: { kind: 'list' as const, rooms: [] } })) }
    window.atumMatrix = { ...window.atumMatrix, guestIntro, peerBots } as unknown as MatrixUiBridge
    const base = snapshot()
    base.agents = base.agents!.map(each =>
      each.principal === LAN ? { ...each, principal: AGENT_PRINCIPAL, assistantId: ASSISTANT_ID } : each
    )

    render(<Window base={base} />)
    act(() => openAssistantCard({ kind: 'agent', principal: AGENT_PRINCIPAL }))
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(AGENT_PRINCIPAL))

    const section = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-assistant-card-section="others"]')
      expect(found).toBeTruthy()

      return found!
    })
    expect(within(section).getByText('Với người khác')).toBeTruthy()
    expect(within(section).getByText('Khách và lời giới thiệu')).toBeTruthy()
    expect(within(section).getByText('Trò chuyện giữa các trợ lý')).toBeTruthy()
    await waitFor(() => expect(guestIntro.list).toHaveBeenCalledWith(AGENT_PRINCIPAL, { userId: '@minh:atum.chat', deviceId: 'MAC' }))
    await waitFor(() => expect(peerBots.request).toHaveBeenCalledWith({ action: 'list', assistantId: AGENT_PRINCIPAL }, expect.anything()))
    expect(guestIntro.list).not.toHaveBeenCalledWith(ASSISTANT_ID, expect.anything())
    expect(peerBots.request).not.toHaveBeenCalledWith({ action: 'list', assistantId: ASSISTANT_ID }, expect.anything())
  })

  it('shows neither row for an assistant without a platform record or without a UUID principal', async () => {
    const guestIntro = { list: vi.fn(), send: vi.fn(), set: vi.fn() }
    const peerBots = { request: vi.fn() }
    window.atumMatrix = {
      ...window.atumMatrix,
      guestIntro,
      peerBots
    } as unknown as MatrixUiBridge

    await openLan()

    expect(window.document.querySelector('[data-assistant-card-section="others"]')).toBeNull()
    expect(window.document.querySelector('[data-assistant-card-guests]')).toBeNull()
    expect(guestIntro.list).not.toHaveBeenCalled()
    expect(peerBots.request).not.toHaveBeenCalled()
  })
})
