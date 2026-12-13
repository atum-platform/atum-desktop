import { act, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import { CallExperienceProvider } from './context'
import type {
  ActiveCallView,
  CallExperienceSnapshot,
  CallExperienceSource,
  CallParticipantView,
  CallRing,
  CallRoomView
} from './model'

export const ROOM = '!human:atum.test'
export const OTHER_ROOM = '!other:atum.test'

export const eligibleRoom: CallRoomView = { availability: null }

export const peer: CallParticipantView = {
  id: '@lan:atum.test|PHONE',
  name: 'Lan',
  status: 'ready',
  microphone: true,
  camera: false
}

export const me: CallParticipantView = {
  id: '@me:atum.test|MAC',
  name: 'An',
  self: true,
  status: 'ready',
  microphone: true,
  camera: false
}

export function activeCall(overrides: Partial<ActiveCallView> = {}): ActiveCallView {
  return {
    roomId: ROOM,
    roomName: 'Lan',
    intent: 'audio',
    kind: 'connected',
    since: Date.now(),
    microphone: true,
    camera: false,
    encrypted: true,
    participants: [me, peer],
    ...overrides
  }
}

export function incomingRing(overrides: Partial<CallRing> = {}): CallRing {
  return {
    roomId: ROOM,
    ringEventId: '$ring',
    intent: 'audio',
    caller: { name: 'Lan' },
    validated: true,
    ...overrides
  }
}

/** Both test rooms eligible: the snapshot a fixture gets unless it describes its rooms itself. */
export const eligibleRooms = (): CallExperienceSnapshot['rooms'] => ({
  [ROOM]: eligibleRoom,
  [OTHER_ROOM]: eligibleRoom
})

/** A `CallExperienceSource` over a settable snapshot, with every action a spy. */
export function fakeCallSource(initial: Partial<CallExperienceSnapshot> = {}) {
  let snapshot: CallExperienceSnapshot = { rooms: eligibleRooms(), ...initial }
  const listeners = new Set<() => void>()

  const source = {
    subscribe: (listener: () => void) => {
      listeners.add(listener)

      return () => void listeners.delete(listener)
    },
    getSnapshot: () => snapshot,
    start: vi.fn(),
    accept: vi.fn(),
    decline: vi.fn(),
    hangUp: vi.fn(),
    turnOnCalls: vi.fn(),
    retry: vi.fn(),
    dismiss: vi.fn(),
    setMicrophone: vi.fn(),
    setCamera: vi.fn(),
    setScreenShare: vi.fn(),
    selectDevice: vi.fn(),
    openSystemSettings: vi.fn()
  } satisfies CallExperienceSource

  const set = (next: Partial<CallExperienceSnapshot>) =>
    act(() => {
      snapshot = { rooms: eligibleRooms(), ...next }
      listeners.forEach(listener => listener())
    })

  return { source, set }
}

export function renderCalls(ui: ReactNode, options: { locale?: Locale; source?: CallExperienceSource } = {}) {
  const wrap = (node: ReactNode) => (
    <I18nProvider configClient={null} initialLocale={options.locale ?? 'en'}>
      <CallExperienceProvider source={options.source}>{node}</CallExperienceProvider>
    </I18nProvider>
  )

  const result = render(wrap(ui))

  return { ...result, rerender: (next: ReactNode) => result.rerender(wrap(next)) }
}

/** Radix menus open on a primary-button pointer down. */
export const pointerOpen = { button: 0, ctrlKey: false, pointerType: 'mouse' } as const
