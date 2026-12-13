import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { CALL_STATES, type CallStateKind } from '../../shared/matrix-call'

import {
  activeCall,
  eligibleRoom,
  fakeCallSource,
  incomingRing,
  OTHER_ROOM,
  peer,
  renderCalls,
  ROOM
} from './calls-ui.test-support'
import { type CallCopy, callCopy } from './copy'
import { CallHeaderControls } from './header-controls'
import { CallExperienceHost } from './host'
import { CallJoinBanner } from './join-banner'
import { CALL_STATE_SURFACES, type CallExperienceSnapshot, type CallTimelineEntry } from './model'
import { CallTimelineCard } from './timeline-card'

afterEach(cleanup)

interface Scenario {
  snapshot: Partial<CallExperienceSnapshot>
  timeline?: CallTimelineEntry
  /** Lines that must be on screen, exactly. */
  shows(copy: CallCopy): string[]
  /** Buttons (by accessible name) that must be there. */
  buttons?(copy: CallCopy): string[]
  /** Accessible names that must not be there. */
  hidden?(copy: CallCopy): string[]
  /** Nothing at all is drawn. */
  empty?: boolean
}

const notice = (kind: CallStateKind, reason?: NonNullable<CallExperienceSnapshot['notice']>['reason']) => ({
  rooms: { [ROOM]: eligibleRoom },
  notice: { roomId: ROOM, kind, reason }
})

/**
 * One scenario per §5.1 row. The record's type names every `CALL_STATES` kind, so a new row in the
 * shared contract fails to compile here until it has a rendered state and a test.
 */
const SCENARIOS: Record<CallStateKind, Scenario> = {
  not_eligible: {
    snapshot: { rooms: { [ROOM]: { availability: { kind: 'not_eligible' }, ongoing: { participants: 2 } } } },
    shows: () => [],
    empty: true
  },
  not_enabled_for_account: {
    snapshot: {
      rooms: { [ROOM]: { availability: { kind: 'not_enabled_for_account' } } },
      notice: { roomId: ROOM, kind: 'not_enabled_for_account' }
    },
    shows: copy => [copy.callsNotEnabledForAccount],
    hidden: copy => [copy.startVoiceCall, copy.startVideoCall]
  },
  calls_off: {
    snapshot: { rooms: { [ROOM]: { availability: { kind: 'calls_off', reason: 'can_turn_on' } } } },
    shows: copy => [copy.turnOnCalls],
    buttons: copy => [copy.startVoiceCall, copy.startVideoCall, copy.turnOnCalls]
  },
  ringing_out: {
    snapshot: {
      rooms: { [ROOM]: eligibleRoom },
      call: activeCall({ kind: 'ringing_out', callee: { name: 'Lan' }, participants: [] })
    },
    shows: copy => [copy.ringingOutVoice, 'Lan'],
    buttons: copy => [copy.cancel, copy.minimizeCallView]
  },
  ringing_in: {
    snapshot: { rooms: { [ROOM]: eligibleRoom }, ring: incomingRing({ intent: 'video' }) },
    shows: copy => [copy.incomingVideoCall, 'Lan'],
    buttons: copy => [copy.accept, copy.acceptVoiceOnly, copy.decline]
  },
  incoming_unvalidated: {
    snapshot: { rooms: { [ROOM]: eligibleRoom }, ring: incomingRing({ validated: false }) },
    shows: copy => [copy.incomingUnvalidatedNotification],
    hidden: copy => [copy.accept, copy.decline]
  },
  ring_failed_validation: {
    snapshot: { rooms: { [ROOM]: eligibleRoom } },
    timeline: { intent: 'audio', outcome: 'missed' },
    shows: copy => [copy.timelineMissedVoiceCall],
    hidden: copy => [copy.accept, copy.incomingVoiceCall]
  },
  busy: {
    snapshot: {
      rooms: { [ROOM]: eligibleRoom, [OTHER_ROOM]: eligibleRoom },
      call: activeCall({ roomId: OTHER_ROOM, roomName: 'Hà' })
    },
    timeline: { intent: 'video', outcome: 'missed' },
    shows: copy => [copy.timelineMissedVideoCall],
    hidden: copy => [copy.accept, copy.incomingVideoCall]
  },
  connecting: {
    snapshot: { rooms: { [ROOM]: eligibleRoom }, call: activeCall({ kind: 'connecting', participants: [] }) },
    shows: copy => [copy.connecting],
    buttons: copy => [copy.cancel]
  },
  connected: {
    snapshot: { rooms: { [ROOM]: eligibleRoom }, call: activeCall() },
    shows: copy => [copy.encryptedBadge, 'Lan', copy.youLabel],
    buttons: copy => [copy.mute, copy.cameraOn, copy.hangUp, copy.microphoneLabel, copy.cameraLabel, copy.speakerLabel]
  },
  waiting_for_keys: {
    snapshot: {
      rooms: { [ROOM]: eligibleRoom },
      call: activeCall({
        kind: 'waiting_for_keys',
        encrypted: false,
        participants: [{ ...peer, status: 'waiting_for_keys' }]
      })
    },
    shows: copy => [copy.waitingForKeys],
    hidden: copy => [copy.encryptedBadge]
  },
  encryption_error: {
    snapshot: { rooms: { [ROOM]: eligibleRoom }, call: activeCall({ kind: 'encryption_error', encrypted: false }) },
    shows: copy => [copy.encryptionError],
    buttons: copy => [copy.retry, copy.leaveCall]
  },
  reconnecting: {
    snapshot: { rooms: { [ROOM]: eligibleRoom }, call: activeCall({ kind: 'reconnecting' }) },
    shows: copy => [copy.reconnectingBanner],
    // Controls stay usable while reconnecting.
    buttons: copy => [copy.mute, copy.hangUp]
  },
  ended: {
    snapshot: notice('ended', 'connection_lost'),
    shows: copy => [copy.endedConnectionLost],
    buttons: copy => [copy.dismiss]
  },
  removed: {
    snapshot: notice('removed'),
    shows: copy => [copy.removedFromCall]
  },
  microphone_denied: {
    snapshot: { rooms: { [ROOM]: eligibleRoom }, call: activeCall({ denied: { microphone: true } }) },
    shows: copy => [copy.microphoneDeniedDesktop],
    buttons: copy => [copy.openSystemSettings, copy.hangUp]
  },
  camera_denied: {
    snapshot: { rooms: { [ROOM]: eligibleRoom }, call: activeCall({ intent: 'video', denied: { camera: true } }) },
    shows: copy => [copy.cameraDeniedDesktop],
    buttons: copy => [copy.openSystemSettings, copy.mute]
  },
  screen_recording_denied: {
    snapshot: {
      rooms: { [ROOM]: eligibleRoom },
      call: activeCall({ screenShare: { active: false }, denied: { screen: true } })
    },
    shows: copy => [copy.screenRecordingDeniedDesktop],
    buttons: copy => [copy.openSystemSettings, copy.shareScreen]
  },
  token_refused: { snapshot: notice('token_refused'), shows: copy => [copy.tokenRefused] },
  service_unavailable: {
    snapshot: notice('service_unavailable'),
    shows: copy => [copy.serviceUnavailable],
    buttons: copy => [copy.retry]
  },
  turn_on_failed: {
    snapshot: {
      rooms: { [ROOM]: { availability: { kind: 'calls_off', reason: 'can_turn_on' } } },
      notice: { roomId: ROOM, kind: 'turn_on_failed', reason: 'conflict' }
    },
    shows: copy => [copy.turnOnFailedConflict],
    buttons: copy => [copy.retry]
  },
  sfu_unreachable: {
    snapshot: notice('sfu_unreachable'),
    shows: copy => [copy.sfuUnreachable],
    buttons: copy => [copy.retry]
  },
  quota_exhausted: { snapshot: notice('quota_exhausted'), shows: copy => [copy.quotaExhausted] },
  call_full: { snapshot: notice('call_full'), shows: copy => [copy.callFull] }
}

function renderScenario(scenario: Scenario, locale: 'en' | 'vi') {
  const { source } = fakeCallSource(scenario.snapshot)

  return renderCalls(
    <>
      <CallHeaderControls roomId={ROOM} />
      <CallJoinBanner roomId={ROOM} />
      {scenario.timeline && <CallTimelineCard entry={scenario.timeline} roomId={ROOM} />}
      <CallExperienceHost currentRoomId={ROOM} />
    </>,
    { locale, source }
  )
}

describe('§5.1 call state matrix', () => {
  it('has a surface and a scenario for every row of the shared contract', () => {
    expect(Object.keys(SCENARIOS).sort()).toEqual([...CALL_STATES].sort())
    expect(Object.keys(CALL_STATE_SURFACES).sort()).toEqual([...CALL_STATES].sort())
  })

  for (const locale of ['vi', 'en'] as const) {
    describe(locale, () => {
      it.each([...CALL_STATES])('renders %s with its exact words', kind => {
        const copy = callCopy(locale)
        const scenario = SCENARIOS[kind]
        const { container } = renderScenario(scenario, locale)

        if (scenario.empty) {
          expect(container.querySelector('[data-call-host]')?.textContent).toBe('')
          expect(screen.queryAllByRole('button')).toHaveLength(0)
        }

        for (const text of scenario.shows(copy)) {
          expect(screen.getAllByText(text).length, `${kind}: ${text}`).toBeGreaterThan(0)
        }

        for (const name of scenario.buttons?.(copy) ?? []) {
          expect(screen.getAllByRole('button', { name }).length, `${kind}: button ${name}`).toBeGreaterThan(0)
        }

        for (const name of scenario.hidden?.(copy) ?? []) {
          expect(screen.queryByRole('button', { name }), `${kind}: no ${name}`).toBeNull()
          expect(screen.queryByText(name), `${kind}: no ${name}`).toBeNull()
        }

        // An error is never shown as an empty call: every drawn surface carries words.
        for (const surface of container.querySelectorAll('[data-call-notice],[data-call-stage],[data-call-ring]')) {
          expect(surface.textContent?.trim().length, kind).toBeGreaterThan(0)
        }
      })
    })
  }

  it('shows the restricted "Turn on calls" refusal without a retry', () => {
    const copy = callCopy('vi')
    renderScenario({ snapshot: notice('turn_on_failed', 'restricted'), shows: () => [] }, 'vi')

    expect(screen.getByText(copy.turnOnFailedRestricted)).toBeTruthy()
    expect(screen.queryByRole('button', { name: copy.retry })).toBeNull()
  })

  it.each([
    ['hung_up', 'endedHungUp'],
    ['declined', 'endedDeclined'],
    ['no_answer', 'endedNoAnswer'],
    ['connection_lost', 'endedConnectionLost'],
    ['secure_call_failed', 'endedSecureCallFailed']
  ] as const)('ends with reason %s in Vietnamese', (reason, key) => {
    renderScenario({ snapshot: notice('ended', reason), shows: () => [] }, 'vi')

    expect(screen.getByRole('status').textContent).toContain(callCopy('vi')[key])
  })

  it.each(['not_eligible', 'ringing_in', 'busy', 'ring_failed_validation', 'connected'] as const)(
    'draws no notice card for %s, which §5.1 shows elsewhere or not at all',
    kind => {
      const { container } = renderScenario({ snapshot: notice(kind), shows: () => [] }, 'en')

      expect(container.querySelector('[data-call-notice]')).toBeNull()
    }
  )
})
