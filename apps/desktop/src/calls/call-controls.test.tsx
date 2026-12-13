import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  activeCall,
  eligibleRoom,
  fakeCallSource,
  incomingRing,
  OTHER_ROOM,
  peer,
  pointerOpen,
  renderCalls,
  ROOM
} from './calls-ui.test-support'
import { callCopy } from './copy'
import { CallHeaderControls } from './header-controls'
import { CallExperienceHost } from './host'
import { CallJoinBanner } from './join-banner'
import type { CallRoomView } from './model'
import { CallTimelineCard } from './timeline-card'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const en = callCopy('en')
const vi_ = callCopy('vi')

function Shell({ roomId = ROOM, onOpenRoom }: { roomId?: string; onOpenRoom?: (roomId: string) => void }) {
  return (
    <>
      <CallHeaderControls roomId={roomId} />
      <CallJoinBanner roomId={roomId} />
      <CallTimelineCard entry={{ intent: 'audio', outcome: 'active' }} roomId={roomId} />
      <CallExperienceHost currentRoomId={roomId} onOpenRoom={onOpenRoom} />
    </>
  )
}

describe('calls are off by default', () => {
  it('renders nothing at all without a call source', () => {
    const { container } = renderCalls(<Shell />)

    expect(container.innerHTML).toBe('')
  })

  it.each<[string, CallRoomView | undefined]>([
    ['an assistant or bot room (not eligible)', { availability: { kind: 'not_eligible' } }],
    ['a Team Space channel (not eligible)', { availability: { kind: 'not_eligible' }, ongoing: { participants: 3 } }],
    ['an account outside the call cohort', { availability: { kind: 'not_enabled_for_account' } }],
    ['a room D1 never described', undefined]
  ])('shows no call control in %s', (_label, room) => {
    const { source } = fakeCallSource({ rooms: room ? { [ROOM]: room } : {} })
    const { container } = renderCalls(<Shell />, { source })

    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(
      container.querySelector('[data-call-header-controls],[data-call-join-banner],[data-call-timeline]')
    ).toBeNull()
  })
})

describe('header controls', () => {
  it('starts a voice or a video call in an eligible room', () => {
    const { source } = fakeCallSource({ rooms: { [ROOM]: eligibleRoom } })
    renderCalls(<CallHeaderControls roomId={ROOM} />, { source, locale: 'vi' })

    fireEvent.click(screen.getByRole('button', { name: vi_.startVoiceCall }))
    fireEvent.click(screen.getByRole('button', { name: vi_.startVideoCall }))

    expect(source.start.mock.calls).toEqual([
      [ROOM, 'audio'],
      [ROOM, 'video']
    ])
  })

  it('keeps calls-off buttons disabled and offers "Turn on calls" only to someone who may', () => {
    const { set, source } = fakeCallSource({ rooms: { [ROOM]: { availability: { kind: 'calls_off' } } } })
    renderCalls(<CallHeaderControls roomId={ROOM} />, { source })

    expect(screen.getByRole('button', { name: en.startVoiceCall }).hasAttribute('disabled')).toBe(true)
    expect(screen.queryByRole('button', { name: en.turnOnCalls })).toBeNull()

    set({ rooms: { [ROOM]: { availability: { kind: 'calls_off', reason: 'can_turn_on' } } } })
    fireEvent.click(screen.getByRole('button', { name: en.turnOnCalls }))
    expect(source.turnOnCalls).toHaveBeenCalledWith(ROOM)
    expect(source.start).not.toHaveBeenCalled()

    set({ rooms: { [ROOM]: { availability: { kind: 'calls_off', reason: 'can_turn_on' }, turningOn: true } } })
    const turning = screen.getByRole('button', { name: en.turningOnCalls })
    expect(turning.hasAttribute('disabled')).toBe(true)

    set({ rooms: { [ROOM]: eligibleRoom } })
    expect(screen.getByRole('button', { name: en.startVoiceCall }).hasAttribute('disabled')).toBe(false)
    expect(screen.queryByRole('button', { name: en.turnOnCalls })).toBeNull()
  })

  it('disables starting a second call while one runs elsewhere, and hides itself in the call’s own chat', () => {
    const { set, source } = fakeCallSource({
      rooms: { [ROOM]: eligibleRoom },
      call: activeCall({ roomId: OTHER_ROOM })
    })

    renderCalls(<CallHeaderControls roomId={ROOM} />, { source })

    expect(screen.getByRole('button', { name: en.startVoiceCall }).hasAttribute('disabled')).toBe(true)

    set({ rooms: { [ROOM]: eligibleRoom }, call: activeCall() })
    expect(screen.queryByRole('button', { name: en.startVoiceCall })).toBeNull()
  })
})

describe('incoming ring', () => {
  it('accepts with video, accepts audio only, or declines', () => {
    const ring = incomingRing({ intent: 'video', caller: { name: 'Lan', avatarUrl: 'blob:lan' } })
    const { source } = fakeCallSource({ rooms: { [ROOM]: eligibleRoom }, ring })
    renderCalls(<CallExperienceHost currentRoomId={OTHER_ROOM} />, { source, locale: 'vi' })

    const panel = screen.getByRole('alertdialog', { name: vi_.incomingVideoCall })
    expect(within(panel).getByText('Lan')).toBeTruthy()
    expect(panel.querySelector('img')?.getAttribute('src')).toBe('blob:lan')

    fireEvent.click(within(panel).getByRole('button', { name: vi_.accept }))
    fireEvent.click(within(panel).getByRole('button', { name: vi_.acceptVoiceOnly }))
    fireEvent.click(within(panel).getByRole('button', { name: vi_.decline }))

    expect(source.accept.mock.calls).toEqual([
      [ring, 'video'],
      [ring, 'audio']
    ])
    expect(source.decline).toHaveBeenCalledWith(ring)
  })

  it('offers no audio-only choice for a voice ring', () => {
    const { source } = fakeCallSource({ ring: incomingRing() })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    expect(screen.getByRole('alertdialog', { name: en.incomingVoiceCall })).toBeTruthy()
    expect(screen.queryByRole('button', { name: en.acceptVoiceOnly })).toBeNull()
  })

  it('goes away when the call is answered or declined on another device', () => {
    const { set, source } = fakeCallSource({ ring: incomingRing() })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    set({})
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('active call', () => {
  it('mutes, turns the camera on and ends the call', () => {
    const { set, source } = fakeCallSource({ call: activeCall() })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    fireEvent.click(screen.getByRole('button', { name: en.mute }))
    expect(source.setMicrophone).toHaveBeenCalledWith(false)
    fireEvent.click(screen.getByRole('button', { name: en.cameraOn }))
    expect(source.setCamera).toHaveBeenCalledWith(true)

    set({ call: activeCall({ microphone: false, camera: true }) })
    const unmute = screen.getByRole('button', { name: en.unmute })
    expect(unmute.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(unmute)
    expect(source.setMicrophone).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: en.cameraOff }))
    expect(source.setCamera).toHaveBeenLastCalledWith(false)

    fireEvent.click(screen.getByRole('button', { name: en.hangUp }))
    expect(source.hangUp).toHaveBeenCalledWith(ROOM)
  })

  it('says "Leave call" in a group call', () => {
    const { source } = fakeCallSource({
      call: activeCall({ participants: [peer, { ...peer, id: '@ha:atum.test|MAC', name: 'Hà' }] })
    })

    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source, locale: 'vi' })

    expect(screen.getByRole('button', { name: vi_.leaveCall })).toBeTruthy()
    expect(screen.queryByRole('button', { name: vi_.hangUp })).toBeNull()
  })

  it('plays a participant’s camera into its tile and detaches on unmount', () => {
    const detach = vi.fn()
    const attachVideo = vi.fn(() => detach)
    const { source } = fakeCallSource({ call: activeCall({ participants: [{ ...peer, camera: true, attachVideo }] }) })
    const { unmount } = renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    expect(attachVideo).toHaveBeenCalledWith(expect.any(HTMLVideoElement))
    unmount()
    expect(detach).toHaveBeenCalled()
  })

  it('never attaches media for a device still waiting for keys', () => {
    const attachVideo = vi.fn(() => () => undefined)

    const { source } = fakeCallSource({
      call: activeCall({
        encrypted: false,
        kind: 'waiting_for_keys',
        participants: [{ ...peer, camera: true, status: 'waiting_for_keys', attachVideo }]
      })
    })

    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    expect(attachVideo).not.toHaveBeenCalled()
    expect(screen.getAllByText(en.waitingForKeys).length).toBeGreaterThan(0)
  })

  it('joins listen-only when the microphone is refused, with a System Settings link', () => {
    const { source } = fakeCallSource({ call: activeCall({ microphone: false, denied: { microphone: true } }) })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source, locale: 'vi' })

    expect(screen.getByRole('button', { name: vi_.unmute }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: vi_.openSystemSettings }))
    expect(source.openSystemSettings).toHaveBeenCalledWith('microphone')
  })

  it('shows connectTimedOut after 20 s of connecting, with retry', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const { source } = fakeCallSource({ call: activeCall({ kind: 'connecting', since: 1_000_000, participants: [] }) })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    expect(screen.getByText(en.connecting)).toBeTruthy()
    expect(screen.queryByText(en.connectTimedOut)).toBeNull()

    act(() => vi.advanceTimersByTime(20_000))
    expect(screen.getByText(en.connectTimedOut)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: en.retry }))
    expect(source.retry).toHaveBeenCalledWith({ roomId: ROOM, kind: 'connect_timed_out', intent: 'audio' })
    fireEvent.click(screen.getByRole('button', { name: en.dismiss }))
    expect(source.hangUp).toHaveBeenCalledWith(ROOM)
  })
})

describe('device menus', () => {
  it('lists the system default first and switches devices', () => {
    const { source } = fakeCallSource({
      call: activeCall({
        devices: {
          audioinput: {
            options: [
              { deviceId: 'default', label: 'Default' },
              { deviceId: 'mic-2', label: 'USB Mic' }
            ]
          },
          videoinput: { options: [] },
          audiooutput: { options: [{ deviceId: 'spk-1', label: 'Headphones' }], active: 'spk-1' }
        }
      })
    })

    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source, locale: 'vi' })

    fireEvent.pointerDown(screen.getByRole('button', { name: vi_.microphoneLabel }), pointerOpen)
    const items = screen.getAllByRole('menuitemradio')
    expect(items.map(item => item.textContent)).toEqual([vi_.systemDefaultDevice, 'USB Mic'])
    expect(items[0].getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'USB Mic' }))
    expect(source.selectDevice).toHaveBeenCalledWith('audioinput', 'mic-2')
  })

  it('says when there is no camera', () => {
    const { source } = fakeCallSource({ call: activeCall({ devices: { videoinput: { options: [] } } }) })
    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    fireEvent.pointerDown(screen.getByRole('button', { name: en.cameraLabel }), pointerOpen)
    expect(screen.getByRole('menuitem', { name: en.noDeviceFound }).getAttribute('aria-disabled')).toBe('true')
  })

  it('marks the speaker in use', () => {
    const { source } = fakeCallSource({
      call: activeCall({
        devices: { audiooutput: { options: [{ deviceId: 'spk-1', label: 'Headphones' }], active: 'spk-1' } }
      })
    })

    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    fireEvent.pointerDown(screen.getByRole('button', { name: en.speakerLabel }), pointerOpen)
    expect(screen.getByRole('menuitemradio', { name: 'Headphones' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('menuitemradio', { name: en.systemDefaultDevice }))
    expect(source.selectDevice).toHaveBeenCalledWith('audiooutput', '')
  })
})

describe('mini view', () => {
  it('collapses when another chat opens and returns to the call’s chat on Return to call', () => {
    const onOpenRoom = vi.fn()
    const { source } = fakeCallSource({ rooms: { [ROOM]: eligibleRoom }, call: activeCall() })
    const { container, rerender } = renderCalls(<Shell onOpenRoom={onOpenRoom} />, { source })

    expect(container.querySelector('[data-call-layer="full"]')).not.toBeNull()

    rerender(<Shell onOpenRoom={onOpenRoom} roomId={OTHER_ROOM} />)
    expect(container.querySelector('[data-call-layer="full"]')).toBeNull()
    const mini = container.querySelector('[data-call-layer="mini"]') as HTMLElement
    expect(within(mini).getByRole('button', { name: en.mute })).toBeTruthy()

    fireEvent.click(within(mini).getByRole('button', { name: en.returnToCall }))
    expect(onOpenRoom).toHaveBeenCalledWith(ROOM)

    rerender(<Shell onOpenRoom={onOpenRoom} roomId={ROOM} />)
    expect(container.querySelector('[data-call-layer="full"]')).not.toBeNull()
  })

  it('minimizes in the call’s own chat and expands again', () => {
    const onOpenRoom = vi.fn()
    const { source } = fakeCallSource({ call: activeCall() })
    const { container } = renderCalls(<CallExperienceHost currentRoomId={ROOM} onOpenRoom={onOpenRoom} />, { source })

    fireEvent.click(screen.getByRole('button', { name: en.minimizeCallView }))
    expect(container.querySelector('[data-call-layer="mini"]')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: en.expandCallView }))
    expect(container.querySelector('[data-call-layer="full"]')).not.toBeNull()
    expect(onOpenRoom).not.toHaveBeenCalled()
  })

  it('ends the call from the mini view', () => {
    const { source } = fakeCallSource({ call: activeCall() })
    renderCalls(<CallExperienceHost currentRoomId={OTHER_ROOM} />, { source })

    fireEvent.click(screen.getByRole('button', { name: en.hangUp }))
    expect(source.hangUp).toHaveBeenCalledWith(ROOM)
  })
})

describe('join banner and timeline', () => {
  it('offers Join for a call already running in an eligible room', () => {
    const { set, source } = fakeCallSource({
      rooms: { [ROOM]: { availability: null, ongoing: { participants: 3, intent: 'video' } } }
    })

    renderCalls(<CallJoinBanner roomId={ROOM} />, { source, locale: 'vi' })

    expect(screen.getByRole('region', { name: vi_.joinActiveCallBanner })).toBeTruthy()
    expect(screen.getByText('3 người đang trong cuộc gọi')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: vi_.joinCall }))
    expect(source.start).toHaveBeenCalledWith(ROOM, 'video')

    // Already in it: no banner.
    set({ rooms: { [ROOM]: { availability: null, ongoing: { participants: 3 } } }, call: activeCall() })
    expect(screen.queryByRole('region', { name: vi_.joinActiveCallBanner })).toBeNull()
  })

  it.each<[string, Parameters<typeof CallTimelineCard>[0]['entry'], string[]]>([
    ['active', { intent: 'audio', outcome: 'active' }, [vi_.timelineActiveCall, vi_.timelineVoiceCall]],
    ['missed video', { intent: 'video', outcome: 'missed' }, [vi_.timelineMissedVideoCall]],
    [
      'declined here',
      { intent: 'audio', outcome: 'declined_by_me' },
      [vi_.timelineVoiceCall, vi_.timelineDeclinedCall]
    ],
    [
      'ended with length',
      { intent: 'video', outcome: 'hung_up', durationMs: 125_000 },
      [vi_.timelineVideoCall, 'Cuộc gọi · 2:05']
    ],
    ['ended without connecting', { intent: 'audio', outcome: 'hung_up' }, [vi_.timelineVoiceCall, vi_.endedHungUp]],
    ['declined by them', { intent: 'audio', outcome: 'declined' }, [vi_.timelineVoiceCall, vi_.endedDeclined]],
    ['unanswered', { intent: 'audio', outcome: 'no_answer' }, [vi_.timelineVoiceCall, vi_.endedNoAnswer]],
    [
      'dropped',
      { intent: 'audio', outcome: 'connection_lost', durationMs: 61_000 },
      [vi_.endedConnectionLost, 'Cuộc gọi · 1:01']
    ],
    ['unsecured', { intent: 'video', outcome: 'secure_call_failed' }, [vi_.endedSecureCallFailed]]
  ])('shows the %s timeline item in Vietnamese', (_label, entry, lines) => {
    const { source } = fakeCallSource({ rooms: { [ROOM]: eligibleRoom } })
    renderCalls(<CallTimelineCard entry={entry} roomId={ROOM} />, { source, locale: 'vi' })

    for (const line of lines) {
      expect(screen.getByText(line)).toBeTruthy()
    }

    expect(screen.queryAllByRole('button').length).toBe(entry.outcome === 'active' ? 1 : 0)
  })
})

describe('single microphone (D4)', () => {
  it('explains a call refused because a recording holds the microphone, without starting anything', () => {
    const { source } = fakeCallSource({
      rooms: { [ROOM]: eligibleRoom },
      notice: { roomId: ROOM, kind: 'assistant_mic_active', intent: 'audio' }
    })

    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source, locale: 'vi' })

    expect(screen.getByRole('alert').textContent).toContain(vi_.assistantMicActive)
    expect(screen.queryByRole('region')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: vi_.retry }))
    expect(source.retry).toHaveBeenCalledWith({ roomId: ROOM, kind: 'assistant_mic_active', intent: 'audio' })
    fireEvent.click(screen.getByRole('button', { name: vi_.dismiss }))
    expect(source.dismiss).toHaveBeenCalled()
    expect(source.setMicrophone).not.toHaveBeenCalled()
    expect(source.start).not.toHaveBeenCalled()
  })

  it('offers "Turn on calls" from the calls-off notice', () => {
    const { source } = fakeCallSource({
      rooms: { [ROOM]: { availability: { kind: 'calls_off', reason: 'can_turn_on' } } },
      notice: { roomId: ROOM, kind: 'calls_off', reason: 'can_turn_on' }
    })

    renderCalls(<CallExperienceHost currentRoomId={ROOM} />, { source })

    fireEvent.click(screen.getByRole('button', { name: en.turnOnCalls }))
    expect(source.turnOnCalls).toHaveBeenCalledWith(ROOM)
  })
})
