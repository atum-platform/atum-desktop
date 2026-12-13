import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

import type { CallIntent } from '../../shared/matrix-call'

import { useCallExperience } from './context'
import { useCallCopy } from './copy'
import { PhoneIcon, VideoIcon } from './icons'

/**
 * The open chat's Voice call and Video call buttons. Nothing at all unless calls are on for this
 * device and `D1` judged the room eligible: assistant, bot and app rooms, Team Space channels, rooms
 * with a guest or without another joined person show no call control. In a room whose calls are off
 * the buttons stay visible but disabled, and a person allowed to change the room also gets the
 * explicit "Turn on calls" action (the server's conditional write; the client never edits power levels).
 */
export function CallHeaderControls({ roomId }: { roomId: string | undefined }) {
  const calls = useCallExperience()
  const copy = useCallCopy()
  const room = roomId ? calls?.snapshot.rooms[roomId] : undefined

  if (!calls || !roomId || !room) {
    return null
  }

  const { availability } = room

  if (availability !== null && availability.kind !== 'calls_off') {
    return null
  }

  const call = calls.snapshot.call

  // The call view is this room's call control while it runs here.
  if (call?.roomId === roomId) {
    return null
  }

  const off = availability?.kind === 'calls_off'
  // One call at a time: starting another would end the running one without asking.
  const disabled = off || Boolean(call)

  const start = (intent: CallIntent) => calls.source.start(roomId, intent)

  const button = (intent: CallIntent) => {
    const label = intent === 'video' ? copy.startVideoCall : copy.startVoiceCall

    const control = (
      <button
        aria-label={label}
        className={cn('atum-icon-btn size-7 text-[1rem]', disabled && 'cursor-default opacity-45')}
        data-call-start={intent}
        disabled={disabled}
        onClick={() => start(intent)}
        type="button"
      >
        {intent === 'video' ? <VideoIcon /> : <PhoneIcon />}
      </button>
    )

    return (
      <Tip key={intent} label={off ? copy.callsOffTitle : label}>
        {disabled ? <span className="inline-flex">{control}</span> : control}
      </Tip>
    )
  }

  return (
    <div className="flex items-center gap-0.5" data-call-header-controls={off ? 'off' : 'on'}>
      {off && availability.reason === 'can_turn_on' && (
        <Button
          className="mr-1"
          data-call-turn-on
          disabled={room.turningOn}
          onClick={() => calls.source.turnOnCalls(roomId)}
          size="sm"
          variant="secondary"
        >
          {room.turningOn ? copy.turningOnCalls : copy.turnOnCalls}
        </Button>
      )}
      {button('audio')}
      {button('video')}
    </div>
  )
}
