import { act, cleanup, render, screen } from '@testing-library/react'
import { MatrixEvent } from 'matrix-js-sdk'
import { afterEach, describe, expect, it } from 'vitest'

import { I18nProvider, type Locale, useI18n } from '@/i18n'

import type { AppDescriptor } from '../../shared/app-catalog'
import type { MatrixMessage } from '../../shared/matrix'

import { matrixAgentDeskNow } from './agent-desk-model'
import { matrixMessage } from './message'
import {
  formatMatrixTypingLabel,
  formatMatrixTypingNames,
  MatrixAgentWorking,
  MatrixTypingIndicator,
  RosterTypingIndicator
} from './typing-indicator'

afterEach(cleanup)

const AGENT = '@assistant:test'

const working = { profile: 'atum.agent-turns/1.3', scope: 'owner_private', phase: 'working', kind: 'todo', revision: 0 }

const heartbeat = { ...working, kind: 'heartbeat', heartbeat: true, revision: 3 }

const waiting = { ...working, phase: 'waiting', kind: 'device', revision: 4 }

/** The presentation plugin's line as the desktop reads it: the real parser, from wire content. */
function line(content: Record<string, unknown>): MatrixMessage {
  const event = new MatrixEvent({
    type: 'm.room.message',
    room_id: '!room:test',
    event_id: '$line',
    sender: AGENT,
    origin_server_ts: 1,
    content: { msgtype: 'm.notice', body: '', 'm.relates_to': { 'm.in_reply_to': { event_id: '$ask' } }, ...content }
  })

  return matrixMessage(event, '@owner:test', new Set())!
}

let switchTo: (locale: Locale) => void = () => {}

function Switcher() {
  const { applyLocale } = useI18n()

  switchTo = locale => applyLocale(locale)

  return null
}

function show(message: MatrixMessage, locale: Locale) {
  return render(
    <I18nProvider initialLocale={locale}>
      <Switcher />
      <MatrixAgentWorking id={AGENT} label="Working" line={message} name="Atum" typing />
    </I18nProvider>
  )
}

const shownLine = () => document.querySelector('[data-matrix-progress-line]')?.textContent ?? null

describe('the working line says what the plugin sent as a code, in the reader’s language', () => {
  it.each([
    ['en', 'Reading…'],
    ['vi', 'Đang đọc…']
  ] as const)('a tool category (%s)', (locale, words) => {
    show(line({ 'io.atum.progress': working, 'io.atum.presentation': { version: 1, code: 'tool_activity', args: { activity: 'read' } } }), locale)
    expect(shownLine()).toBe(words)
  })

  it.each([
    ['en', 'Still working · 4 min'],
    ['vi', 'Vẫn đang làm · 4 phút']
  ] as const)('a quiet stretch (%s)', (locale, words) => {
    show(line({ 'io.atum.progress': heartbeat, 'io.atum.presentation': { version: 1, code: 'heartbeat', args: { elapsed_minutes: 4 } } }), locale)
    expect(shownLine()).toBe(words)
  })

  it.each([
    ['en', 'Waiting for your OK…'],
    ['vi', 'Đang chờ bạn đồng ý…']
  ] as const)('a wait on the approval card (%s)', (locale, words) => {
    show(line({ 'io.atum.progress': waiting, 'io.atum.presentation': { version: 1, code: 'approval_wait', args: {} } }), locale)
    expect(shownLine()).toBe(words)
  })

  it('rewords the line when the reader switches language, with no new event', () => {
    show(line({ 'io.atum.progress': working, 'io.atum.presentation': { version: 1, code: 'tool_activity', args: { activity: 'web' } } }), 'en')
    expect(shownLine()).toBe('Looking it up on the web…')
    act(() => switchTo('vi'))
    expect(shownLine()).toBe('Đang tra cứu trên web…')
  })

  it('keeps the agent’s own todo items as written', () => {
    show(line({ body: '✓ Đọc lịch\n• Tóm tắt', 'io.atum.progress': working }), 'en')
    const text = document.querySelector('[data-matrix-agent-working]')?.textContent ?? ''

    expect(text).toContain('Đọc lịch')
    expect(text).toContain('Tóm tắt')
  })
})

describe('a code this build does not know shows nothing but the typing indicator', () => {
  it.each([
    ['an unknown code', { version: 1, code: 'mac_is_sleepy', args: {} }],
    ['a future version', { version: 2, code: 'tool_activity', args: { activity: 'read' } }],
    ['an unknown category', { version: 1, code: 'tool_activity', args: { activity: 'teleport' } }],
    ['a raw tool name', { version: 1, code: 'tool_activity', args: { activity: 'run', tool: 'terminal' } }],
    ['a code on a line of another phase', { version: 1, code: 'approval_wait', args: {} }],
    ['no descriptor at all', undefined]
  ])('%s', (_name, descriptor) => {
    const message = line({ 'io.atum.progress': working, ...(descriptor ? { 'io.atum.presentation': descriptor } : {}) })

    expect(message.progress).toBeDefined()
    expect(message.presentation).toBeUndefined()
    show(message, 'en')
    expect(document.querySelector('[data-matrix-agent-working]')).toBeTruthy()
    expect(shownLine()).toBeNull()
    expect(document.body.textContent).not.toMatch(/[{}]|tool_activity|approval_wait|mac_is_sleepy/u)
  })
})

describe('the agent desk words the same line', () => {
  const input = (message: MatrixMessage, locale?: Locale) => ({
    roomId: '!room:test',
    agentId: AGENT,
    messages: [message],
    ...(locale ? { locale } : {})
  })

  it('says the approval wait in the reader’s language', () => {
    const wait = line({ 'io.atum.progress': waiting, 'io.atum.presentation': { version: 1, code: 'approval_wait', args: {} } })

    expect(matrixAgentDeskNow(input(wait, 'vi'))).toMatchObject({ state: 'waiting', line: 'Đang chờ bạn đồng ý…' })
    expect(matrixAgentDeskNow(input(wait, 'en'))).toMatchObject({ state: 'waiting', line: 'Waiting for your OK…' })
  })

  it('says the step in the reader’s language, and nothing for an empty line', () => {
    const step = line({ 'io.atum.progress': working, 'io.atum.presentation': { version: 1, code: 'tool_activity', args: { activity: 'run' } } })

    expect(matrixAgentDeskNow(input(step, 'en'))).toMatchObject({ state: 'working', line: 'Running a task…' })
    expect(matrixAgentDeskNow(input(line({ 'io.atum.progress': working }), 'en'))).not.toHaveProperty('line')
  })
})

describe('unified iMessage-style three-dot typing indicator', () => {
  it('renders a clean incoming three-dot bubble with reduced-motion support and no spinning AtumAtom', () => {
    show(line({ 'io.atum.progress': working, 'io.atum.presentation': { version: 1, code: 'tool_activity', args: { activity: 'read' } } }), 'en')

    const status = screen.getByRole('status', { name: 'Working' })
    const bubble = status.querySelector('[data-matrix-typing-bubble]')
    const dots = bubble?.querySelectorAll('.atum-typing-dot')

    expect(bubble).toBeTruthy()
    expect(dots).toHaveLength(3)

    for (const dot of dots ?? []) {
      expect(dot.className).toContain('motion-reduce:animate-none')
    }

    expect(status.querySelector('[data-atum-atom]')).toBeNull()
    expect(status.querySelector('[data-matrix-typing-names]')).toBeNull()
    expect(status.querySelector('[data-matrix-typing-avatars]')).toBeNull()
    // Optional quiet step line sits beneath the three-dot bubble.
    expect(status.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading…')
  })

  it('shows sender avatar and display name in group chats and compact multi-typer names for multiple participants', () => {
    const moonApp: AppDescriptor = {
      app: 'moon',
      app_id: '00000000-0000-4000-8000-e79acd97ac88',
      app_version_id: '00000000-0000-4000-8000-5ba39b7cfa53',
      name: { en: 'Moon', vi: 'Moon' },
      subtitle: null,
      description: null,
      icon: null,
      accent: '#2a4d69',
      affiliation: 'first_party',
      verified: true,
      availability: 'available',
      roster_default: true,
      roster_order: 1,
      supported_modes: [],
      matrix_room_context: 'addressed_only',
      has_surface: true,
      link: { mode: 'external_account', state: 'linked' },
      bot: {
        v: 1,
        user_id: '@bot-opaque-1234:test',
        handle: 'moon_bot',
        display_name: 'Moon',
        avatar: { url: '', sha256: '0'.repeat(64) },
        device_generation: 1,
        device: { device_id: 'MOON_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
        state: 'active',
        groups: true,
        consent: 'accepted',
        disclosure_version: 1,
        open_route_id: 'chat',
        open_shared_memory: true,
        purchase_route_id: 'chat'
      }
    }

    const { rerender } = render(
      <I18nProvider initialLocale="en">
        <MatrixTypingIndicator
          label="Linh is typing…"
          participants={[{ id: '@linh:test', name: 'Linh' }]}
          showSenders
        />
      </I18nProvider>
    )

    const single = screen.getByRole('status', { name: 'Linh is typing…' })
    expect(single.querySelector('[data-matrix-typing-bubble]')).toBeTruthy()
    expect(single.querySelector('[data-matrix-typing-names]')?.textContent).toBe('Linh')
    expect(single.querySelector('[data-matrix-typing-avatar="@linh:test"]')).toBeTruthy()

    rerender(
      <I18nProvider initialLocale="en">
        <MatrixTypingIndicator
          label="Linh and Moon are typing…"
          participants={[
            { id: '@linh:test', name: 'Linh' },
            { id: moonApp.bot!.user_id, name: 'Moon', app: moonApp }
          ]}
          showSenders
        />
      </I18nProvider>
    )

    const multi = screen.getByRole('status', { name: 'Linh and Moon are typing…' })
    expect(multi.querySelector('[data-matrix-typing-names]')?.textContent).toBe('Linh, Moon')
    expect(multi.querySelectorAll('[data-matrix-typing-avatar]')).toHaveLength(2)
    expect(multi.textContent).not.toContain('@bot-opaque-1234:test')
  })

  it('renders a compact inline three-dot indicator for roster rows with screen-reader text', () => {
    render(
      <I18nProvider initialLocale="en">
        <RosterTypingIndicator id="roster-typing-1" label="Linh is typing…" names="Linh" />
      </I18nProvider>
    )

    const indicator = window.document.getElementById('roster-typing-1')!
    expect(indicator.hasAttribute('data-roster-typing')).toBe(true)
    expect(indicator.className).toContain('shrink-0')
    expect(indicator.querySelectorAll('.atum-typing-dot')).toHaveLength(3)
    expect(indicator.querySelector('[data-roster-typing-names]')?.textContent).toBe('Linh')
    expect(indicator.querySelector('.sr-only')?.textContent).toBe('Linh is typing…')
  })

  it('aligns group single-sender offset, items-end baseline, flat Team Space rail, and multi-participant progress line', () => {
    const progress = line({
      'io.atum.progress': working,
      'io.atum.presentation': { version: 1, code: 'tool_activity', args: { activity: 'read' } }
    })

    const { rerender } = render(
      <I18nProvider initialLocale="en">
        <MatrixTypingIndicator
          agentWorking
          label="Atum is typing…"
          line={progress}
          participants={[{ id: AGENT, name: 'Atum' }]}
          showSenders
          typing
        />
      </I18nProvider>
    )

    const groupSingle = screen.getByRole('status', { name: 'Atum is typing…' })
    expect(groupSingle.querySelector('[data-matrix-typing-names]')?.className).toContain('ps-11')
    expect(groupSingle.querySelector('[data-matrix-typing-bubble]')?.parentElement?.className).toContain('items-end')
    const singleProgress = groupSingle.querySelector('[data-matrix-progress-line]')
    expect(singleProgress?.className).toContain('mt-1')
    expect(singleProgress?.className).toContain('ps-9')

    // Human typing + agent working overlap keeps bubble-aligned indentation + mt-1 on the progress line.
    rerender(
      <I18nProvider initialLocale="en">
        <MatrixTypingIndicator
          agentWorking
          label="Linh and Atum are typing…"
          line={progress}
          participants={[
            { id: '@linh:test', name: 'Linh' },
            { id: AGENT, name: 'Atum' }
          ]}
          showSenders
          typing
        />
      </I18nProvider>
    )

    const groupMulti = screen.getByRole('status', { name: 'Linh and Atum are typing…' })
    const multiProgress = groupMulti.querySelector('[data-matrix-progress-line]')
    expect(multiProgress?.className).toContain('mt-1')
    expect(multiProgress?.className).toContain('ps-12')

    for (const avatarWrap of groupMulti.querySelectorAll('[data-matrix-typing-avatar]')) {
      expect(avatarWrap.className).toContain('ring-2')
    }

    // Flat Team Space single-sender aligns to the ps-[3.75rem] rail with a size-9 avatar and no circular ring.
    rerender(
      <I18nProvider initialLocale="en">
        <MatrixTypingIndicator
          agentWorking
          flat
          label="Atum is typing…"
          line={progress}
          participants={[{ id: AGENT, name: 'Atum' }]}
          showSenders
          typing
        />
      </I18nProvider>
    )

    const flatSingle = screen.getByRole('status', { name: 'Atum is typing…' })
    expect(flatSingle.className).toContain('ps-[3.75rem]')
    expect(flatSingle.querySelector('[data-matrix-typing-names]')?.className).not.toContain('ps-11')
    expect(flatSingle.querySelector('[data-matrix-typing-avatars]')?.className).toContain('size-9')
    expect(flatSingle.querySelector('[data-matrix-typing-avatar]')?.className).not.toContain('ring-2')
    expect(flatSingle.querySelector('[data-matrix-typing-avatar]')?.className).not.toContain('rounded-full')
    expect(flatSingle.querySelector('[data-matrix-typing-avatar] .size-9')).toBeTruthy()
    expect(flatSingle.querySelector('[data-matrix-progress-line]')?.className).toContain('mt-1')

    // Flat Team Space multi-typer stack omits circular ring-2 around squircles and indents progress under the bubble.
    rerender(
      <I18nProvider initialLocale="en">
        <MatrixTypingIndicator
          agentWorking
          flat
          label="Linh and Atum are typing…"
          line={progress}
          participants={[
            { id: '@linh:test', name: 'Linh' },
            { id: AGENT, name: 'Atum' }
          ]}
          showSenders
          typing
        />
      </I18nProvider>
    )

    const flatMulti = screen.getByRole('status', { name: 'Linh and Atum are typing…' })
    expect(flatMulti.className).toContain('ps-[3.75rem]')

    for (const avatarWrap of flatMulti.querySelectorAll('[data-matrix-typing-avatar]')) {
      expect(avatarWrap.className).not.toContain('ring-2')
      expect(avatarWrap.className).not.toContain('rounded-full')
    }

    const flatMultiProgress = flatMulti.querySelector('[data-matrix-progress-line]')
    expect(flatMultiProgress?.className).toContain('mt-1')
    expect(flatMultiProgress?.className).toContain('ps-[3.75rem]')
  })

  it('formats accessible typing labels and compact group names cleanly', () => {
    const copy = {
      typingOne: (name: string) => `${name} is typing…`,
      typingSome: (names: string) => `${names} are typing…`,
      typingMany: 'Several people are typing…'
    }

    expect(formatMatrixTypingLabel([], copy, 'en')).toBe('')
    expect(formatMatrixTypingLabel(['Linh'], copy, 'en')).toBe('Linh is typing…')
    expect(formatMatrixTypingLabel(['Linh', 'Minh'], copy, 'en')).toBe('Linh and Minh are typing…')
    expect(formatMatrixTypingLabel(['Linh', 'Minh', 'An', 'Bo'], copy, 'en')).toBe('Several people are typing…')
    expect(formatMatrixTypingNames(['Linh', 'Minh', 'An', 'Bo'], 3)).toBe('Linh, Minh +2')
  })
})
