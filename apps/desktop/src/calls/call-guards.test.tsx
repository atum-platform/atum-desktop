import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  activeCall,
  eligibleRoom,
  fakeCallSource,
  incomingRing,
  OTHER_ROOM,
  renderCalls,
  ROOM
} from './calls-ui.test-support'
import { callCopy } from './copy'
import { CallExperienceHost } from './host'
import type {
  CallDeviceKind,
  CallExperienceSnapshot,
  CallExperienceSource,
  CallNotice,
  CallRing,
  CallRoomView
} from './model'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const en = callCopy('en')
const canTurnOn: CallRoomView = { availability: { kind: 'calls_off', reason: 'can_turn_on' } }
const layer = (container: HTMLElement, name: string) => container.querySelector(`[data-call-layer="${name}"]`)

describe('Sol R1 P1 #1: call surfaces fail closed on the room’s current eligibility', () => {
  it.each<[string, CallRoomView | undefined]>([
    ['not eligible', { availability: { kind: 'not_eligible' } }],
    ['calls turned off', { availability: { kind: 'calls_off' } }],
    ['no longer described by D1', undefined]
  ])('drops a ringing panel when its room becomes %s, without answering for the person', (_label, room) => {
    const { set, source } = fakeCallSource({ ring: incomingRing({ intent: 'video' }) })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    expect(screen.getByRole('alertdialog', { name: en.incomingVideoCall })).toBeTruthy()

    set({ rooms: room ? { [ROOM]: room } : {}, ring: incomingRing({ intent: 'video' }) })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByRole('button', { name: en.accept })).toBeNull()
    expect(source.accept).not.toHaveBeenCalled()
    expect(source.decline).not.toHaveBeenCalled()
  })

  it.each<[string, CallRoomView | undefined]>([
    ['not eligible', { availability: { kind: 'not_eligible' } }],
    ['calls turned off', { availability: { kind: 'calls_off' } }],
    ['no longer described by D1', undefined]
  ])('removes the call controls when the call’s room becomes %s, and ends the call once', (_label, room) => {
    const { set, source } = fakeCallSource({ call: activeCall() })
    const { container } = renderCalls(<CallExperienceHost currentRoomId={OTHER_ROOM} />, { source })

    expect(layer(container, 'mini')).not.toBeNull()

    const rooms: CallExperienceSnapshot['rooms'] = room ? { [ROOM]: room } : {}
    set({ rooms, call: activeCall() })
    expect(layer(container, 'mini')).toBeNull()
    expect(layer(container, 'full')).toBeNull()
    expect(screen.queryByRole('button', { name: en.mute })).toBeNull()
    expect(source.hangUp).toHaveBeenCalledExactlyOnceWith(ROOM)

    // Further snapshots of the same ineligible call do not hang up again.
    set({ rooms, call: activeCall({ microphone: false }) })
    expect(source.hangUp).toHaveBeenCalledOnce()
  })

  it('keeps a call in an eligible room untouched', () => {
    const { source } = fakeCallSource({ call: activeCall() })
    const { container } = renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    expect(layer(container, 'full')).not.toBeNull()
    expect(source.hangUp).not.toHaveBeenCalled()
  })

  it('drops "Turn on calls" from an outstanding notice as soon as the person may no longer turn calls on', () => {
    const notice: CallNotice = { roomId: ROOM, kind: 'calls_off', reason: 'can_turn_on' }
    const { set, source } = fakeCallSource({ rooms: { [ROOM]: canTurnOn }, notice })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    expect(screen.getByRole('button', { name: en.turnOnCalls })).toBeTruthy()

    // Demoted: calls are still off, but this person can no longer change the room.
    set({ rooms: { [ROOM]: { availability: { kind: 'calls_off' } } }, notice })
    expect(screen.getByText(en.callsOffTitle)).toBeTruthy()
    expect(screen.queryByRole('button', { name: en.turnOnCalls })).toBeNull()

    // The room left eligibility altogether.
    set({ rooms: { [ROOM]: { availability: { kind: 'not_eligible' } } }, notice })
    expect(screen.queryByRole('button', { name: en.turnOnCalls })).toBeNull()
    expect(source.turnOnCalls).not.toHaveBeenCalled()
  })

  it('drops the retry of a failed "Turn on calls" once the person may no longer turn calls on', () => {
    const notice: CallNotice = { roomId: ROOM, kind: 'turn_on_failed', reason: 'conflict' }
    const { set, source } = fakeCallSource({ rooms: { [ROOM]: canTurnOn }, notice })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    expect(screen.getByRole('button', { name: en.retry })).toBeTruthy()

    set({ rooms: { [ROOM]: { availability: { kind: 'calls_off' } } }, notice })
    expect(screen.getByText(en.turnOnFailedConflict)).toBeTruthy()
    expect(screen.queryByRole('button', { name: en.retry })).toBeNull()
    expect(source.retry).not.toHaveBeenCalled()
  })
})

describe('Sol R1 P1 #3: one 20 s deadline per connect attempt', () => {
  it('(a) does not count ringing time when the connecting call carries no start time', () => {
    vi.useFakeTimers({ now: 1_000_000 })

    const { set, source } = fakeCallSource({
      call: activeCall({ kind: 'ringing_out', since: 1_000_000, callee: { name: 'Lan' }, participants: [] })
    })

    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    act(() => vi.advanceTimersByTime(25_000))
    set({ call: activeCall({ kind: 'connecting', since: undefined, participants: [] }) })
    expect(screen.getByText(en.connecting)).toBeTruthy()
    expect(screen.queryByText(en.connectTimedOut)).toBeNull()

    act(() => vi.advanceTimersByTime(19_000))
    expect(screen.queryByText(en.connectTimedOut)).toBeNull()

    act(() => vi.advanceTimersByTime(1_000))
    expect(screen.getByText(en.connectTimedOut)).toBeTruthy()
  })

  it('(a) ignores a ringing start time carried over into connecting', () => {
    vi.useFakeTimers({ now: 1_000_000 })

    const { set, source } = fakeCallSource({
      call: activeCall({ kind: 'ringing_out', since: 1_000_000, participants: [] })
    })

    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    act(() => vi.advanceTimersByTime(25_000))
    set({ call: activeCall({ kind: 'connecting', since: 1_000_000, participants: [] }) })
    expect(screen.queryByText(en.connectTimedOut)).toBeNull()
  })

  it('(b) keeps the same deadline across Minimize and Expand', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    // No start time: the deadline is the host's own, so it must survive the view switch.
    const { source } = fakeCallSource({ call: activeCall({ kind: 'connecting', since: undefined, participants: [] }) })
    const { container } = renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    act(() => vi.advanceTimersByTime(15_000))
    fireEvent.click(screen.getByRole('button', { name: en.minimizeCallView }))
    expect(layer(container, 'mini')).not.toBeNull()

    act(() => vi.advanceTimersByTime(5_000))
    expect(screen.getByText(en.connectTimedOut)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: en.expandCallView }))
    expect(layer(container, 'full')).not.toBeNull()
    expect(screen.getByText(en.connectTimedOut)).toBeTruthy()
  })

  it('(b) keeps the same deadline when another chat opens and the call shrinks', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    // No start time: the deadline is the host's own, so it must survive the view switch.
    const { source } = fakeCallSource({ call: activeCall({ kind: 'connecting', since: undefined, participants: [] }) })
    const { container, rerender } = renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    act(() => vi.advanceTimersByTime(15_000))
    rerender(<CallExperienceHost currentRoomId={undefined} />)
    expect(layer(container, 'mini')).not.toBeNull()

    act(() => vi.advanceTimersByTime(5_000))
    expect(screen.getByText(en.connectTimedOut)).toBeTruthy()
  })

  it('starts a fresh deadline for a new attempt', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const { set, source } = fakeCallSource({ call: activeCall({ kind: 'connecting', participants: [] }) })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    act(() => vi.advanceTimersByTime(20_000))
    expect(screen.getByText(en.connectTimedOut)).toBeTruthy()

    set({})
    set({ call: activeCall({ kind: 'connecting', participants: [] }) })
    expect(screen.queryByText(en.connectTimedOut)).toBeNull()
  })

  it('(c) calls a class-instance source’s prototype methods with their own `this`', () => {
    vi.useFakeTimers({ now: 1_000_000 })

    class ClassSource implements CallExperienceSource {
      readonly #listeners = new Set<() => void>()
      readonly calls: string[] = []
      #snapshot: CallExperienceSnapshot = {
        rooms: { [ROOM]: eligibleRoom },
        call: activeCall({ kind: 'connecting', participants: [] })
      }

      subscribe(listener: () => void) {
        this.#listeners.add(listener)

        return () => void this.#listeners.delete(listener)
      }

      getSnapshot() {
        return this.#snapshot
      }

      start() {}
      accept(_ring: CallRing) {}
      decline() {}
      hangUp(roomId: string) {
        this.calls.push(`hangUp:${roomId}`)
      }
      turnOnCalls() {}
      retry(notice: CallNotice) {
        this.calls.push(`retry:${notice.kind}`)
      }
      dismiss() {}
      setMicrophone() {}
      setCamera() {}
      selectDevice(_kind: CallDeviceKind, _deviceId: string) {}
      openSystemSettings() {}
    }

    const source = new ClassSource()
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    act(() => vi.advanceTimersByTime(20_000))
    expect(() => fireEvent.click(screen.getByRole('button', { name: en.retry }))).not.toThrow()
    fireEvent.click(screen.getByRole('button', { name: en.dismiss }))

    expect(source.calls).toEqual(['retry:connect_timed_out', `hangUp:${ROOM}`])
  })
})
