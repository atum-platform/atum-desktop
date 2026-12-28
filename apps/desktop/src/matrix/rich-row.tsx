import { type CSSProperties, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'

import { ImageActionButton, ImageLightbox, type ImageLightboxStatus } from '@/components/chat/zoomable-image'
import { useI18n } from '@/i18n'
import { ArrowUpRight, Photo, Pin, Play, Spinner } from '@/lib/icons'

import type { MatrixMessage, MatrixRoom } from '../../shared/matrix'
import { isTeamSpaceRoom } from '../../shared/matrix-company-channel-room'
import { matrixGeoPoint, type MatrixRichMessage } from '../../shared/matrix-rich-content'

import { photoFit } from './assistant-card/photo'
import { MatrixFileSave } from './message-actions'
import { evictThumbnail, readThumbnail } from './person-info-model'
import { MatrixPollRow } from './poll/row'
import { type RichContentCopy, useRichContentCopy } from './rich-content-copy'
import { runMatrixCommand } from './text-document-actions'
import { voiceTime } from './voice-note/trigger'

const LazyMatrixVoicePlayer = lazy(() =>
  import('./voice-note/player').then(module => ({ default: module.MatrixVoicePlayer }))
)
const LazyMatrixVoiceTranscriptInline = lazy(() =>
  import('./voice-note/transcript').then(module => ({ default: module.MatrixVoiceTranscriptInline }))
)

async function loadMedia(roomId: string, eventId: string, mime: string) {
  const bytes = await runMatrixCommand({ kind: 'download', roomId, eventId, inline: true })

  if (!(bytes instanceof Uint8Array)) {
    throw new Error('matrix_file_unavailable')
  }

  return new Blob([new Uint8Array(bytes)], { type: mime })
}

function MatrixSticker({ body, eventId, roomId, mime }: {
  body: string
  eventId: string
  roomId: string
  mime: string
}) {
  const [src, setSrc] = useState<string>()

  useEffect(() => {
    const reader = new FileReader()
    let active = true

    reader.onload = () => {
      if (active && typeof reader.result === 'string') {
        setSrc(reader.result)
      }
    }

    void loadMedia(roomId, eventId, mime).then(blob => {
      if (active) {
        reader.readAsDataURL(blob)
      }
    }).catch(() => {})

    return () => {
      active = false
      reader.abort()
    }
  }, [eventId, mime, roomId])

  return src
    ? <img alt={body} className="max-h-40 max-w-40 object-contain" onError={() => setSrc(undefined)} src={src} />
    : <span>{body}</span>
}

/** Decrypted bytes as a `data:` URL: the Matrix window's CSP paints `data:` images, never `blob:`
 * (main.ts `img-src 'self' data: atum-look:`). */
function blobDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () =>
      typeof reader.result === 'string' && reader.result.startsWith('data:')
        ? resolve(reader.result)
        : reject(new Error('matrix_file_unavailable'))
    reader.onerror = () => reject(new Error('matrix_file_unavailable'))
    reader.readAsDataURL(blob)
  })
}

const MEDIA_EDGE = 320
const MEDIA_MIN_WIDTH = 120

/** The frame a photo or video takes before its picture arrives, from the event's own size, so
 * nothing below it moves when it loads. Both sides stay within 320 px: the 120 px minimum width
 * never stretches a tall portrait past that height. */
export function mediaFrame(width: number | undefined, height: number | undefined, fallback: string): CSSProperties {
  if (!width || !height) {
    return { aspectRatio: fallback, maxHeight: MEDIA_EDGE, maxWidth: '100%', width: MEDIA_EDGE }
  }

  const fit = photoFit(width, height, MEDIA_EDGE)
  const widest = Math.max(1, Math.floor((MEDIA_EDGE * width) / height))

  return {
    aspectRatio: `${width} / ${height}`,
    maxHeight: MEDIA_EDGE,
    maxWidth: '100%',
    width: Math.min(Math.max(MEDIA_MIN_WIDTH, fit.width), widest, MEDIA_EDGE)
  }
}

/** True once the element is within a screen or so of view (always, where there is no
 * IntersectionObserver): a long room reads only the pictures someone may see. */
function useNearViewport(): [(element: Element | null) => void, boolean] {
  const [near, setNear] = useState(() => typeof IntersectionObserver !== 'function')
  const observer = useRef<IntersectionObserver | null>(null)

  const ref = useCallback((element: Element | null) => {
    observer.current?.disconnect()
    observer.current = null

    if (!element || typeof IntersectionObserver !== 'function') {
      return
    }

    const watch = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          watch.disconnect()
          setNear(true)
        }
      },
      { rootMargin: '800px 0px' }
    )

    watch.observe(element)
    observer.current = watch
  }, [])

  useEffect(() => () => observer.current?.disconnect(), [])

  return [ref, near]
}

type PhotoThumb = { state: 'loading' } | { state: 'ready'; url: string } | { state: 'none' } | { state: 'error' }
type PhotoFull = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; url: string } | { state: 'error' }

const FULL_IDLE: PhotoFull = { state: 'idle' }

/** One photo in the chat: its thumbnail in a frame sized from the event, opening the full picture
 * in the shared lightbox. The row only ever holds a thumbnail (read through the shared, bounded
 * cache, once the row is near view); the original is fetched when the lightbox opens and let go
 * when it closes. With no thumbnail, or one that failed, the frame still opens the original. Every
 * picture is a decrypted `data:` URL. */
function MatrixPhotoBubble({
  message,
  rich,
  roomId,
  save
}: {
  message: MatrixMessage
  rich: Extract<MatrixRichMessage, { kind: 'image' }>
  roomId: string
  save?: () => void
}) {
  const copy = useRichContentCopy()
  const imageCopy = useI18n().t.desktop
  const [nearRef, near] = useNearViewport()
  const [attempt, setAttempt] = useState(0)
  const [thumb, setThumb] = useState<PhotoThumb>({ state: 'loading' })
  const [full, setFull] = useState<PhotoFull>(FULL_IDLE)
  const [fullAttempt, setFullAttempt] = useState(0)
  const [open, setOpen] = useState(false)
  const label = message.body.trim() || copy.openPhoto

  useEffect(() => {
    if (!near) {
      return
    }

    let live = true

    setThumb({ state: 'loading' })
    readThumbnail(roomId, message.id, { thumbnailOnly: true, bypassCache: attempt > 0 }).then(
      url => live && setThumb(url ? { state: 'ready', url } : { state: 'none' }),
      () => live && setThumb({ state: 'error' })
    )

    return () => {
      live = false
    }
  }, [attempt, message.id, near, roomId])

  // The original, only while the lightbox is open; closing it lets the bytes go.
  useEffect(() => {
    if (!open) {
      setFull(current => (current.state === 'idle' ? current : FULL_IDLE))

      return
    }

    let live = true

    setFull({ state: 'loading' })
    loadMedia(roomId, message.id, rich.mimeType)
      .then(blobDataUrl)
      .then(
        url => live && setFull({ state: 'ready', url }),
        () => live && setFull({ state: 'error' })
      )

    return () => {
      live = false
    }
  }, [fullAttempt, message.id, open, rich.mimeType, roomId])

  const frame = mediaFrame(rich.width, rich.height, '4 / 3')

  if (thumb.state === 'loading') {
    return (
      <span
        aria-hidden
        className="block animate-pulse rounded-(--atum-r-card) bg-(--atum-sunk)"
        data-matrix-photo="loading"
        ref={nearRef}
        style={frame}
      />
    )
  }

  const status: ImageLightboxStatus | undefined =
    full.state === 'loading'
      ? { state: 'loading', label: copy.loadingMedia }
      : full.state === 'error'
        ? {
            state: 'error',
            label: copy.photoUnavailable,
            retry: { label: copy.mediaRetry, onRetry: () => setFullAttempt(count => count + 1) }
          }
        : undefined

  const lightbox = (
    <ImageLightbox
      alt={label}
      copy={imageCopy}
      onClick={() => save?.()}
      onDecodeError={() => setFull({ state: 'error' })}
      onOpenChange={setOpen}
      open={open}
      saving={false}
      showCloseButton
      src={full.state === 'ready' ? full.url : thumb.state === 'ready' ? thumb.url : undefined}
      status={status}
      title={label}
    />
  )

  if (thumb.state === 'ready') {
    return (
      <figure className="group/image relative m-0 max-w-full" data-matrix-photo style={frame}>
        <button
          aria-label={copy.openPhoto}
          className="block size-full overflow-hidden rounded-(--atum-r-card) border border-(--atum-border) bg-(--atum-sunk) focus-visible:outline-2 focus-visible:outline-(--atum-accent)"
          onClick={() => setOpen(true)}
          type="button"
        >
          <img
            alt={label}
            className="block size-full object-cover"
            onError={() => {
              evictThumbnail(roomId, message.id, { thumbnailOnly: true })
              setThumb({ state: 'error' })
            }}
            src={thumb.url}
          />
        </button>
        {save && (
          <ImageActionButton className="group-hover/image:opacity-100" copy={imageCopy} onClick={save} saving={false} />
        )}
        {lightbox}
      </figure>
    )
  }

  // No thumbnail, or it failed: the frame opens the original on demand, never a dead end.
  return (
    <figure className="m-0 flex max-w-full flex-col gap-1" data-matrix-photo={thumb.state}>
      <button
        aria-label={copy.openPhoto}
        className="grid place-items-center gap-1 overflow-hidden rounded-(--atum-r-card) border border-(--atum-border) bg-(--atum-sunk) text-(--atum-ink-muted) hover:text-(--atum-ink) focus-visible:outline-2 focus-visible:outline-(--atum-accent)"
        onClick={() => setOpen(true)}
        style={frame}
        type="button"
      >
        <span className="flex flex-col items-center gap-1 text-(length:--atum-t-label)">
          <Photo aria-hidden className="size-6" />
          {copy.openPhoto}
        </span>
      </button>
      <figcaption className="flex max-w-80 items-center gap-2 px-1 text-(length:--atum-t-label) text-(--atum-ink-muted)">
        {thumb.state === 'error' ? (
          <>
            <span className="min-w-0 flex-1" role="status">{copy.previewUnavailable}</span>
            <button
              className="shrink-0 rounded-(--ak-r-md) px-2 py-0.5 font-medium text-(--atum-ink) hover:bg-(--atum-sunk) focus-visible:outline-2 focus-visible:outline-(--atum-accent)"
              onClick={() => setAttempt(count => count + 1)}
              type="button"
            >
              {copy.mediaRetry}
            </button>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate">{message.body}</span>
        )}
        {save && <MatrixFileSave name={message.body} onSave={save} />}
      </figcaption>
      {lightbox}
    </figure>
  )
}

type VideoPlayback = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; src: string } | { state: 'error' }

/** One video in the chat: its poster (or a plain surface) with Play. The bytes are fetched only
 * when Play is pressed, then played from an object URL (`media-src` allows `blob:`) that is
 * revoked when it is replaced or the row goes, as the voice player does. */
function MatrixVideoBubble({
  message,
  rich,
  roomId,
  save
}: {
  message: MatrixMessage
  rich: Extract<MatrixRichMessage, { kind: 'video' }>
  roomId: string
  save?: () => void
}) {
  const copy = useRichContentCopy()
  const [nearRef, near] = useNearViewport()
  const [poster, setPoster] = useState<string | null | undefined>(rich.hasThumbnail ? undefined : null)
  const [playback, setPlayback] = useState<VideoPlayback>({ state: 'idle' })
  const objectUrl = useRef<string | undefined>(undefined)
  const mounted = useRef(true)

  useEffect(() => {
    if (!rich.hasThumbnail || !near) {
      return
    }

    let live = true

    void readThumbnail(roomId, message.id, { thumbnailOnly: true }).then(
      url => live && setPoster(url),
      () => live && setPoster(null)
    )

    return () => {
      live = false
    }
  }, [message.id, near, rich.hasThumbnail, roomId])

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false

      if (objectUrl.current) {
        URL.revokeObjectURL(objectUrl.current)
        objectUrl.current = undefined
      }
    }
  }, [])

  const release = () => {
    if (objectUrl.current) {
      URL.revokeObjectURL(objectUrl.current)
      objectUrl.current = undefined
    }
  }

  const play = async () => {
    if (playback.state === 'loading') {
      return
    }

    release()
    setPlayback({ state: 'loading' })

    try {
      const blob = await loadMedia(roomId, message.id, rich.mimeType)

      if (!mounted.current) {
        return
      }

      const src = URL.createObjectURL(blob)
      objectUrl.current = src
      setPlayback({ state: 'ready', src })
    } catch {
      if (mounted.current) {
        setPlayback({ state: 'error' })
      }
    }
  }

  const frame = mediaFrame(rich.width, rich.height, '16 / 9')
  const name = message.body.trim() || copy.playVideo

  return (
    <figure className="m-0 flex max-w-full flex-col gap-1" data-matrix-video={playback.state}>
      <div
        className="relative overflow-hidden rounded-(--atum-r-card) border border-(--atum-border) bg-(--atum-sunk)"
        ref={nearRef}
        style={frame}
      >
        {playback.state === 'ready' ? (
          <video
            autoPlay
            className="block size-full bg-black object-contain"
            controls
            onError={() => {
              release()
              setPlayback({ state: 'error' })
            }}
            playsInline
            src={playback.src}
          />
        ) : (
          <>
            {poster === undefined ? (
              <span aria-hidden className="absolute inset-0 animate-pulse bg-(--atum-sunk)" data-matrix-video-poster="loading" />
            ) : poster ? (
              <img
                alt=""
                className="absolute inset-0 block size-full object-cover"
                data-matrix-video-poster
                onError={() => {
                  evictThumbnail(roomId, message.id, { thumbnailOnly: true })
                  setPoster(null)
                }}
                src={poster}
              />
            ) : null}
            {playback.state !== 'error' && (
              <button
                aria-label={copy.playVideo}
                className="absolute inset-0 grid place-items-center focus-visible:outline-2 focus-visible:outline-(--atum-accent)"
                disabled={playback.state === 'loading'}
                onClick={() => void play()}
                type="button"
              >
                <span className="grid size-12 place-items-center rounded-full bg-black/55 text-white shadow-sm backdrop-blur">
                  {playback.state === 'loading' ? (
                    <Spinner className="size-5 animate-spin" label={copy.loadingMedia} />
                  ) : (
                    <Play aria-hidden className="size-5 translate-x-px" />
                  )}
                </span>
              </button>
            )}
            {rich.duration !== undefined && playback.state !== 'error' && (
              <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-full bg-black/55 px-1.5 text-[11px] leading-5 text-white tabular-nums">
                {voiceTime(rich.duration)}
              </span>
            )}
          </>
        )}
      </div>
      <figcaption className="flex max-w-80 items-center gap-2 px-1 text-(length:--atum-t-label) text-(--atum-ink-muted)">
        {playback.state === 'error' ? (
          <>
            <span className="min-w-0 flex-1" role="status">{copy.videoUnavailable}</span>
            <button
              className="shrink-0 rounded-(--ak-r-md) px-2 py-0.5 font-medium text-(--atum-ink) hover:bg-(--atum-sunk) focus-visible:outline-2 focus-visible:outline-(--atum-accent)"
              onClick={() => void play()}
              type="button"
            >
              {copy.mediaRetry}
            </button>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate">{name}</span>
        )}
        {save && <MatrixFileSave name={message.body} onSave={save} />}
      </figcaption>
    </figure>
  )
}

// Coordinates as clients write them (`lat,lon`, optional altitude) and a `geo:` URI with its
// optional uncertainty.
const COORDINATES = String.raw`-?\d{1,3}(?:\.\d+)?,\s*-?\d{1,3}(?:\.\d+)?(?:,-?\d+(?:\.\d+)?)?`
const GEO_URI = String.raw`geo:${COORDINATES}(?:;u=\d+(?:\.\d+)?)?`
// Only the exact text clients generate for a place whose sender wrote no caption: Atum's
// `Location: lat,lon` (the SDK's locationSend), a bare `geo:` URI or coordinate pair, and Element's
// `Location geo:… at <ISO-8601 time>`. Anything else, even prose that holds coordinates or
// "at …", is the sender's own caption and is shown as written.
const LOCATION_FALLBACK_BODIES = [
  new RegExp(String.raw`^Location: (${COORDINATES})$`, 'u'),
  new RegExp(String.raw`^(${GEO_URI})$`, 'iu'),
  new RegExp(String.raw`^(${COORDINATES})$`, 'u'),
  new RegExp(String.raw`^Location (${GEO_URI}) at \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$`, 'u')
]

/** A place's label in the reader's language: its sender's caption when there is one, else
 * localized words around its coordinates (never the sender's English fallback text). */
export function matrixLocationLabel(body: string, geoUri: string, copy: RichContentCopy): string {
  const text = body.trim()
  if (!text) {
    return copy.openLocation
  }
  const fallback = LOCATION_FALLBACK_BODIES.map(shape => shape.exec(text)?.[1]).find(Boolean)
  if (!fallback || !matrixGeoPoint(fallback)) {
    return text
  }
  const [latitude, longitude] = geoUri.slice('geo:'.length).split(',')
  return copy.place(`${latitude}, ${longitude}`)
}

export function MatrixRichRow({ message, room, save }: { message: MatrixMessage; room: MatrixRoom; save?: () => void }) {
  const copy = useRichContentCopy()
  const roomId = room.id
  const [mapError, setMapError] = useState(false)
  const { rich } = message

  switch (rich?.kind) {
    case 'poll':
      return <MatrixPollRow eventId={message.id} poll={rich.poll} readOnly={isTeamSpaceRoom(room)} roomId={roomId} />

    case 'voice':
      return (
        <div
          className={`flex w-72 max-w-full flex-col ${message.own ? 'composer-human-message' : 'matrix-chat-bubble'}`}
          data-matrix-voice-bubble
        >
          <div className="flex items-center gap-1">
            <Suspense fallback={<span className="h-7 flex-1" />}>
              <LazyMatrixVoicePlayer
                duration={rich.duration}
                load={() => loadMedia(roomId, message.id, rich.mimeType)}
                waveform={rich.waveform}
              />
            </Suspense>
            {save && <MatrixFileSave name={message.body} onSave={save} />}
          </div>
          {message.voiceTranscript && (
            <Suspense fallback={null}>
              <LazyMatrixVoiceTranscriptInline key={message.voiceTranscript.eventId} transcript={message.voiceTranscript} />
            </Suspense>
          )}
        </div>
      )

    case 'sticker':
      return <MatrixSticker body={message.body} eventId={message.id} mime={rich.mimeType} roomId={roomId} />

    case 'image':
      return <MatrixPhotoBubble message={message} rich={rich} roomId={roomId} save={save} />

    case 'video':
      return <MatrixVideoBubble message={message} rich={rich} roomId={roomId} save={save} />

    case 'location':
      return (
        <div className="matrix-chat-bubble max-w-full">
          <button
            className="flex w-full items-center gap-2 text-start"
            onClick={() => void window.atumMatrix.openLink(rich.geoUri).catch(() => setMapError(true))}
            type="button"
          >
            <Pin aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 break-words">{matrixLocationLabel(message.body, rich.geoUri, copy)}</span>
            <ArrowUpRight aria-hidden className="size-4 shrink-0" />
          </button>
          {mapError && <span role="status">{copy.mapOpenFailed}</span>}
        </div>
      )

    default:
      return null
  }
}
