import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Lock, Maximize, Mic, MicOff, Minimize, Volume2 } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { CallCopy, CallSettingsPane } from './copy'
import { CallDeviceMenu } from './device-menu'
import { PhoneDownIcon, ScreenShareIcon, VideoIcon, VideoOffIcon } from './icons'
import {
  type ActiveCallView,
  CALL_CONNECT_TIMEOUT_MS,
  type CallExperienceSource,
  type CallParticipantView
} from './model'
import { CallAvatar, CallClock, CallControl, CallNoticeCard, useElapsed } from './parts'

interface CallViewProps {
  call: ActiveCallView
  copy: CallCopy
  source: CallExperienceSource
}

/** §5.1: a connect still pending after 20 s is shown as failed, with retry. */
export function useConnectTimedOut(call: ActiveCallView) {
  const [mountedAt] = useState(Date.now)
  const elapsed = useElapsed(call.kind === 'connecting' ? (call.since ?? mountedAt) : undefined)

  return elapsed !== undefined && elapsed >= CALL_CONNECT_TIMEOUT_MS
}

const remoteCount = (call: ActiveCallView) => call.participants.filter(participant => !participant.self).length

/** A group call is left; a call between two people is ended. */
const endLabel = (call: ActiveCallView, copy: CallCopy) =>
  call.kind === 'ringing_out' || call.kind === 'connecting'
    ? copy.cancel
    : remoteCount(call) > 1
      ? copy.leaveCall
      : copy.hangUp

/** The line under the room name: what the call is doing right now. */
function CallStatusLine({ call, copy }: { call: ActiveCallView; copy: CallCopy }) {
  switch (call.kind) {
    case 'ringing_out':
      return (
        <span className="inline-flex items-center gap-2">
          {call.intent === 'video' ? copy.ringingOutVideo : copy.ringingOutVoice}
          <CallClock since={call.since} />
        </span>
      )

    case 'connecting':
      return <span>{copy.connecting}</span>

    case 'reconnecting':
      return <span>{copy.reconnectingBanner}</span>

    case 'encryption_error':
      return <span>{copy.encryptionError}</span>

    default:
      return call.encrypted ? (
        <span className="inline-flex items-center gap-1.5" data-call-encrypted>
          <Lock aria-hidden className="size-3.5" />
          {copy.encryptedBadge}
          <CallClock className="text-white/60" since={call.since} />
        </span>
      ) : (
        <span data-call-waiting-for-keys>{copy.waitingForKeys}</span>
      )
  }
}

function CallTile({ copy, participant }: { copy: CallCopy; participant: CallParticipantView }) {
  const video = useRef<HTMLVideoElement>(null)
  const showVideo = participant.camera && participant.status === 'ready' && Boolean(participant.attachVideo)
  const attach = participant.attachVideo

  useEffect(() => {
    if (!showVideo || !attach || !video.current) {
      return undefined
    }

    return attach(video.current)
  }, [attach, showVideo])

  const name = participant.self ? copy.youLabel : participant.name

  return (
    <figure
      className="relative flex aspect-video min-h-0 items-center justify-center overflow-hidden rounded-(--atum-r-tile) bg-neutral-800"
      data-call-tile={participant.status}
    >
      {showVideo ? (
        <video
          autoPlay
          className={cn('size-full object-cover', participant.self && '-scale-x-100')}
          muted
          playsInline
          ref={video}
        />
      ) : (
        <CallAvatar className="size-16 text-[1.5rem]" person={participant} />
      )}
      {participant.status !== 'ready' && (
        // Never noise: a device without keys shows this placeholder, not undecodable media.
        <div className="absolute inset-0 flex items-center justify-center bg-neutral-900/70 px-4 text-center text-[0.8125rem] text-white/85">
          {participant.status === 'waiting_for_keys' ? copy.waitingForKeys : copy.encryptionError}
        </div>
      )}
      <figcaption className="absolute bottom-2 left-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[0.75rem] text-white">
        {!participant.microphone && <MicOff aria-label={copy.mute} className="size-3.5 shrink-0" />}
        <span className="truncate">{name}</span>
      </figcaption>
    </figure>
  )
}

const DENIED_COPY: Record<CallSettingsPane, keyof CallCopy> = {
  microphone: 'microphoneDeniedDesktop',
  camera: 'cameraDeniedDesktop',
  screen: 'screenRecordingDeniedDesktop'
}

/** Permission refusals over a running call: the call goes on (listen-only, audio only). */
function DeniedBanners({ call, copy, source }: CallViewProps) {
  const panes = (Object.keys(DENIED_COPY) as CallSettingsPane[]).filter(pane => call.denied?.[pane])

  return panes.length === 0 ? null : (
    <div className="flex flex-col gap-2">
      {panes.map(pane => (
        <div
          className="flex items-center gap-3 rounded-(--atum-r-card) bg-white/10 px-3 py-2 text-[0.8125rem] text-white"
          data-call-denied={pane}
          key={pane}
          role="status"
        >
          <p className="min-w-0 flex-1">{copy[DENIED_COPY[pane]]}</p>
          <Button
            className="bg-white/15 text-white hover:bg-white/25"
            onClick={() => source.openSystemSettings(pane)}
            size="sm"
            variant="secondary"
          >
            {copy.openSystemSettings}
          </Button>
        </div>
      ))}
    </div>
  )
}

function CallControlsBar({ call, compact, copy, source }: CallViewProps & { compact?: boolean }) {
  const micDenied = Boolean(call.denied?.microphone)
  const cameraDenied = Boolean(call.denied?.camera)
  const micLabel = call.microphone ? copy.mute : copy.unmute
  const cameraLabel = call.camera ? copy.cameraOff : copy.cameraOn

  return (
    <div className="flex items-center justify-center gap-2" data-call-controls role="toolbar">
      <div className="flex items-center gap-0.5">
        <CallControl
          disabled={micDenied}
          label={micLabel}
          onClick={() => source.setMicrophone(!call.microphone)}
          pressed={!call.microphone}
          tip={micDenied ? copy.microphoneDeniedDesktop : undefined}
        >
          {call.microphone ? <Mic /> : <MicOff />}
        </CallControl>
        {!compact && <CallDeviceMenu choice={call.devices?.audioinput} copy={copy} kind="audioinput" source={source} />}
      </div>
      {!compact && (
        <div className="flex items-center gap-0.5">
          <CallControl
            disabled={cameraDenied}
            label={cameraLabel}
            onClick={() => source.setCamera(!call.camera)}
            pressed={!call.camera}
            tip={cameraDenied ? copy.cameraDeniedDesktop : undefined}
          >
            {call.camera ? <VideoIcon /> : <VideoOffIcon />}
          </CallControl>
          <CallDeviceMenu choice={call.devices?.videoinput} copy={copy} kind="videoinput" source={source} />
        </div>
      )}
      {!compact && (
        <CallDeviceMenu choice={call.devices?.audiooutput} copy={copy} kind="audiooutput" source={source}>
          <Volume2 aria-hidden />
        </CallDeviceMenu>
      )}
      {!compact && call.screenShare && source.setScreenShare && (
        <CallControl
          disabled={Boolean(call.denied?.screen)}
          label={call.screenShare.active ? copy.stopSharingScreen : copy.shareScreen}
          onClick={() => source.setScreenShare?.(!call.screenShare?.active)}
          pressed={call.screenShare.active}
          tip={call.denied?.screen ? copy.screenRecordingDeniedDesktop : undefined}
        >
          <ScreenShareIcon />
        </CallControl>
      )}
      <CallControl label={endLabel(call, copy)} onClick={() => source.hangUp(call.roomId)} tone="danger">
        <PhoneDownIcon />
      </CallControl>
    </div>
  )
}

function CallSpinner() {
  return (
    <span
      aria-hidden
      className="inline-block size-8 animate-spin rounded-full border-2 border-white/25 border-t-white motion-reduce:animate-none"
    />
  )
}

/** The call's own stage: tiles, the controls and every in-call state of §5.1. */
export function CallStage({ call, copy, onMinimize, source }: CallViewProps & { onMinimize(): void }) {
  const timedOut = useConnectTimedOut(call)
  const callee = call.callee ?? call.participants.find(participant => !participant.self)
  const live = call.kind === 'connected' || call.kind === 'waiting_for_keys' || call.kind === 'reconnecting'

  return (
    <section
      aria-label={call.roomName}
      className="flex size-full flex-col gap-3 rounded-(--atum-r-sheet) bg-neutral-950 p-4 text-white shadow-(--atum-sheet-shadow)"
      data-call-stage={call.kind}
    >
      <header className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-[0.9375rem] font-semibold">{call.roomName}</h2>
          {live && (
            <p className="truncate text-[0.75rem] text-white/70" data-call-status>
              <CallStatusLine call={call} copy={copy} />
            </p>
          )}
        </div>
        <button
          aria-label={copy.minimizeCallView}
          className="inline-flex size-8 items-center justify-center rounded-full text-white/80 outline-none hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
          onClick={onMinimize}
          type="button"
        >
          <Minimize aria-hidden className="size-4" />
        </button>
      </header>
      {call.kind === 'reconnecting' && (
        <div
          className="rounded-(--atum-r-card) bg-white/10 px-3 py-2 text-[0.8125rem]"
          data-call-reconnecting
          role="status"
        >
          {copy.reconnectingBanner}
        </div>
      )}
      <DeniedBanners call={call} copy={copy} source={source} />
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {timedOut ? (
          <CallNoticeCard
            copy={copy}
            notice={{ roomId: call.roomId, kind: 'connect_timed_out', intent: call.intent }}
            source={{ ...source, dismiss: () => source.hangUp(call.roomId) }}
          />
        ) : call.kind === 'encryption_error' ? (
          <div
            className="flex max-w-sm flex-col items-center gap-3 text-center"
            data-call-encryption-error
            role="alert"
          >
            <p className="text-[0.9375rem]">{copy.encryptionError}</p>
            <div className="flex gap-2">
              <Button
                onClick={() => source.retry({ roomId: call.roomId, kind: 'encryption_error', intent: call.intent })}
                size="sm"
                variant="secondary"
              >
                {copy.retry}
              </Button>
              <Button onClick={() => source.hangUp(call.roomId)} size="sm" variant="destructive">
                {copy.leaveCall}
              </Button>
            </div>
          </div>
        ) : live ? (
          <div
            className={cn(
              'grid size-full content-center gap-2',
              call.participants.length <= 1
                ? 'grid-cols-1'
                : call.participants.length <= 4
                  ? 'grid-cols-2'
                  : 'grid-cols-3'
            )}
          >
            {call.participants.map(participant => (
              <CallTile copy={copy} key={participant.id} participant={participant} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            {call.kind === 'connecting' ? (
              <CallSpinner />
            ) : (
              callee && <CallAvatar className="size-20 text-[2rem]" person={callee} />
            )}
            {callee && call.kind === 'ringing_out' && (
              <span className="text-[1.0625rem] font-medium">{callee.name}</span>
            )}
            <span className="text-[0.8125rem] text-white/75">
              <CallStatusLine call={call} copy={copy} />
            </span>
          </div>
        )}
      </div>
      {!timedOut && call.kind !== 'encryption_error' && <CallControlsBar call={call} copy={copy} source={source} />}
    </section>
  )
}

/**
 * The call kept small while the person reads another chat (or after Minimize). Mute and end stay
 * one click away; the expand button returns to the call, opening its chat when that is elsewhere.
 */
export function CallMiniView({
  call,
  copy,
  elsewhere,
  onExpand,
  source
}: CallViewProps & { elsewhere: boolean; onExpand(): void }) {
  const timedOut = useConnectTimedOut(call)
  const face = call.callee ?? call.participants.find(participant => !participant.self)

  return (
    <section
      aria-label={call.roomName}
      className="flex w-80 flex-col gap-3 rounded-(--atum-r-sheet) bg-neutral-900/95 p-3 text-white shadow-(--atum-sheet-shadow) backdrop-blur-xl"
      data-call-mini={call.kind}
    >
      <div className="flex items-center gap-3">
        {face && <CallAvatar className="size-9 text-[0.875rem]" person={face} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[0.8125rem] font-semibold">{call.roomName}</span>
          <span className="truncate text-[0.75rem] text-white/70" data-call-status>
            {timedOut ? copy.connectTimedOut : <CallStatusLine call={call} copy={copy} />}
          </span>
        </div>
        <button
          aria-label={elsewhere ? copy.returnToCall : copy.expandCallView}
          className="inline-flex size-8 items-center justify-center rounded-full text-white/80 outline-none hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
          data-call-expand
          onClick={onExpand}
          type="button"
        >
          <Maximize aria-hidden className="size-4" />
        </button>
      </div>
      {call.kind === 'encryption_error' || timedOut ? (
        <div className="flex justify-end gap-2">
          <Button
            className="bg-white/15 text-white hover:bg-white/25"
            onClick={() =>
              source.retry({
                roomId: call.roomId,
                kind: timedOut ? 'connect_timed_out' : 'encryption_error',
                intent: call.intent
              })
            }
            size="sm"
            variant="secondary"
          >
            {copy.retry}
          </Button>
          <Button onClick={() => source.hangUp(call.roomId)} size="sm" variant="destructive">
            {copy.leaveCall}
          </Button>
        </div>
      ) : (
        <CallControlsBar call={call} compact copy={copy} source={source} />
      )}
    </section>
  )
}
