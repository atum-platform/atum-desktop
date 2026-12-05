import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ContentHelpers, EventType, LocationAssetType, MsgType } from 'matrix-js-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixMessage, MatrixRoom, MatrixUiBridge } from '../../shared/matrix'
import type { MatrixPoll } from '../../shared/matrix-rich-content'

import {
  MATRIX_THUMBNAIL_CACHE_CHARS,
  matrixThumbnailCacheCharsForTest,
  readThumbnail,
  resetMatrixRoomSharedThumbnailsForTest
} from './person-info-model'
import { richContentCopy } from './rich-content-copy'
import { matrixRichMedia } from './rich-media'
import { MatrixRichRow, mediaFrame } from './rich-row'
import { readMatrixRoomSharedThumbnail } from './room-shared'

const room: MatrixRoom = { id: '!room:test', membership: 'join', name: 'Room', encrypted: false }

const base: MatrixMessage = {
  body: '',
  attachment: false,
  id: '$event',
  sender: '@sender:test',
  timestamp: 1,
  own: false,
  encrypted: false,
  decryptionFailed: false,
  pending: false,
  failed: false
}

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'atumMatrix')
  resetMatrixRoomSharedThumbnailsForTest()
})

it('requests a map only when opening the received point', () => {
  const openLink = vi.fn(async () => {})
  window.atumMatrix = { openLink } as unknown as MatrixUiBridge
  render(<MatrixRichRow message={{ ...base, body: 'Meet here', rich: { kind: 'location', geoUri: 'geo:10.5,106.4' } }} room={room} />)

  expect(openLink).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Meet here' }))
  expect(openLink).toHaveBeenCalledExactlyOnceWith('geo:10.5,106.4')
})

it('uses the sticker body as alt text and loads bytes by event ID', async () => {
  const command = vi.fn(async () => new Uint8Array([1, 2, 3]))
  window.atumMatrix = { command } as unknown as MatrixUiBridge
  render(<MatrixRichRow message={{
    ...base, attachment: true, body: 'A waving hand', rich: { kind: 'sticker', mimeType: 'image/png' }
  }} room={room} />)
  const image = await screen.findByRole('img', { name: 'A waving hand' })
  expect(command).toHaveBeenCalledExactlyOnceWith({ kind: 'download', inline: true, roomId: room.id, eventId: base.id })
  expect(image.getAttribute('src')).toBe('data:image/png;base64,AQID')
})

function renderIn(locale: Locale, message: MatrixMessage, inRoom: MatrixRoom = room) {
  return render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <MatrixRichRow message={message} room={inRoom} />
    </I18nProvider>
  )
}

const poll = (extra: Partial<MatrixPoll> = {}): MatrixPoll => ({
  question: 'Lunch?',
  answers: [{ id: 'a', text: 'Pho', votes: 1 }, { id: 'b', text: 'Bun', votes: 3 }],
  selected: [],
  maxSelections: 1,
  ended: false,
  undisclosed: false,
  ready: true,
  canVote: true,
  ...extra
})

describe.each(['en', 'vi'] as const)('a shared place in %s', locale => {
  const copy = richContentCopy(locale)

  it('names an unnamed place, and says when the map could not open', async () => {
    const openLink = vi.fn(async () => { throw new Error('no handler') })
    window.atumMatrix = { openLink } as unknown as MatrixUiBridge
    renderIn(locale, { ...base, rich: { kind: 'location', geoUri: 'geo:10.5,106.4' } })

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: copy.openLocation })) })

    expect(screen.getByRole('status').textContent).toBe(copy.mapOpenFailed)
  })
})

// The content the desktop's own locationSend builds (sdk.ts): an English `Location: lat,lon` body.
function sentLocation(geoUri = 'geo:10.5,106.4') {
  const content = {
    ...ContentHelpers.makeLocationContent(`Location: ${geoUri.slice(4)}`, geoUri, undefined, undefined, LocationAssetType.Pin),
    msgtype: MsgType.Location,
    info: {}
  }
  const rich = matrixRichMedia(EventType.RoomMessage, content)
  if (rich?.kind !== 'location') {
    throw new Error('not a location')
  }
  return { ...base, body: content.body, rich }
}

it('keeps a Vietnamese reader’s caption with coordinates and "at …" intact, but localizes the SDK fallback', () => {
  const copy = richContentCopy('vi')
  window.atumMatrix = { openLink: vi.fn() } as unknown as MatrixUiBridge
  const caption = renderIn('vi', { ...sentLocation(), body: '10.5,106.4 at the main entrance' })
  expect(screen.getByRole('button').textContent).toBe('10.5,106.4 at the main entrance')
  caption.unmount()

  renderIn('vi', sentLocation())
  expect(screen.getByRole('button').textContent).toBe('Vị trí: 10.5, 106.4')
  expect(copy.place('10.5, 106.4')).toBe('Vị trí: 10.5, 106.4')
})

describe.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)('a place sent from Atum, read in %s', locale => {
  const copy = richContentCopy(locale)

  it('shows localized words around the coordinates, never the sender’s English fallback', () => {
    const message = sentLocation()
    expect(message.body).toBe('Location: 10.5,106.4')
    const openLink = vi.fn(async () => {})
    window.atumMatrix = { openLink } as unknown as MatrixUiBridge
    renderIn(locale, message)

    const button = screen.getByRole('button', { name: copy.place('10.5, 106.4') })
    if (locale !== 'en') {
      expect(button.textContent).not.toContain('Location')
    }
    fireEvent.click(button)
    expect(openLink).toHaveBeenCalledExactlyOnceWith('geo:10.5,106.4')
  })

  it('keeps a sender’s own caption as written', () => {
    window.atumMatrix = { openLink: vi.fn() } as unknown as MatrixUiBridge
    const { unmount } = renderIn(locale, { ...sentLocation(), body: 'Meet here' })
    expect(screen.getByRole('button', { name: 'Meet here' })).toBeTruthy()
    unmount()

    for (const caption of [
      'Location: Cà phê Giảng',
      '10.5,106.4 at the main entrance',
      'Location: 10.5,106.4 near the gate',
      'Location geo:10.5,106.4 at the main entrance',
      'geo:10.5,106.4 is the side door'
    ]) {
      const view = renderIn(locale, { ...sentLocation(), body: caption })
      expect(screen.getByRole('button', { name: caption })).toBeTruthy()
      expect(screen.queryByRole('button', { name: copy.place('10.5, 106.4') })).toBeNull()
      view.unmount()
    }
  })

  it('also localizes the bare-coordinate and `Location geo:… at …` fallbacks other clients send', () => {
    window.atumMatrix = { openLink: vi.fn() } as unknown as MatrixUiBridge
    for (const body of ['geo:10.5,106.4', '10.5, 106.4', 'Location geo:10.5,106.4;u=35 at 2026-12-05T01:00:00Z']) {
      const { unmount } = renderIn(locale, { ...sentLocation(), body })
      expect(screen.getByRole('button', { name: copy.place('10.5, 106.4') })).toBeTruthy()
      unmount()
    }
  })
})

describe.each(['en', 'vi'] as const)('a poll in %s', locale => {
  const copy = richContentCopy(locale)

  it('counts votes and offers to end it', () => {
    window.atumMatrix = { command: vi.fn() } as unknown as MatrixUiBridge
    renderIn(locale, { ...base, rich: { kind: 'poll', poll: poll({ canEnd: true }) } })

    expect(screen.getByText(copy.votes(1))).toBeTruthy()
    expect(screen.getByText(copy.votes(3))).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.endPoll })).toBeTruthy()
  })

  it('says when it closed, and when results wait for the close', () => {
    window.atumMatrix = { command: vi.fn() } as unknown as MatrixUiBridge
    const { unmount } = renderIn(locale, { ...base, rich: { kind: 'poll', poll: poll({ ended: true }) } })
    expect(screen.getByText(copy.pollClosed)).toBeTruthy()
    unmount()

    renderIn(locale, { ...base, rich: { kind: 'poll', poll: poll({ undisclosed: true }) } })
    expect(screen.getByText(copy.pollResultsWhenClosed)).toBeTruthy()
  })

  it('says a vote that did not go through', async () => {
    window.atumMatrix = { command: vi.fn(async () => { throw new Error('offline') }) } as unknown as MatrixUiBridge
    renderIn(locale, { ...base, rich: { kind: 'poll', poll: poll() } })

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Pho/ })) })

    expect(screen.getByRole('status').textContent).toBe(copy.pollUpdateFailed)
  })

  it('says a poll that could not load, and loads again on Try again', async () => {
    const command = vi.fn(async () => { throw new Error('offline') })
    window.atumMatrix = { command } as unknown as MatrixUiBridge
    renderIn(locale, { ...base, rich: { kind: 'poll', poll: { ...poll(), ready: undefined } } })

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(copy.pollLoadFailed))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: copy.tryAgain })) })

    expect(command).toHaveBeenCalledTimes(2)
  })
})

it('keeps the English words for English', () => {
  const copy = richContentCopy('en')
  expect([copy.openLocation, copy.mapOpenFailed, copy.votes(1), copy.votes(2), copy.pollClosed, copy.endPoll]).toEqual([
    'Open location', 'Could not open the map.', '1 vote', '2 votes', 'Poll closed', 'End poll'
  ])
})

function deferred<T>() {
  let resolve: (value: T) => void = () => {}

  let reject: (error: unknown) => void = () => {}
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })

  return { promise, resolve, reject }
}

type Command = Parameters<MatrixUiBridge['command']>[0]

const photo: MatrixMessage = {
  ...base,
  attachment: true,
  attachmentSize: 2048,
  body: 'beach.jpg',
  rich: { kind: 'image', mimeType: 'image/jpeg', width: 1600, height: 1200, hasThumbnail: true }
}

const video: MatrixMessage = {
  ...base,
  attachment: true,
  body: 'trip.mp4',
  rich: { kind: 'video', mimeType: 'video/mp4', width: 1280, height: 720, duration: 65_000, hasThumbnail: true }
}

/** Every picture the row paints is a `data:` URL: the window's CSP has no `blob:` in img-src. */
function expectNoBlobImages() {
  for (const image of window.document.querySelectorAll('img')) {
    expect(image.getAttribute('src') ?? '').toMatch(/^data:image\//)
  }
}

/** The lightbox swaps to a new picture only once it decodes: jsdom loads no images, so a test says when it did. */
function pendingImage(dialog: HTMLElement) {
  return dialog.querySelector<HTMLImageElement>('img[data-image-lightbox-pending]')
}

function shownImage(dialog: HTMLElement) {
  return within(dialog).getByRole('img', { name: 'beach.jpg' })
}

describe('a photo in the chat', () => {
  it('holds its frame while loading, shows the thumbnail, and opens the full picture in the lightbox with Save and Close', async () => {
    const thumbnail = deferred<unknown>()

    const command = vi.fn(async (request: Command) => {
      if (request.kind === 'roomSharedThumbnail') {
        return thumbnail.promise
      }

      return new Uint8Array([4, 5, 6])
    })

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const save = vi.fn()
    const view = render(<MatrixRichRow message={photo} room={room} save={save} />)

    const skeleton = view.container.querySelector<HTMLElement>('[data-matrix-photo="loading"]')!
    expect(skeleton).not.toBeNull()
    // The event's own size reserves the space, so nothing moves when the picture arrives.
    expect(skeleton.style.aspectRatio).toBe('1600 / 1200')
    expect(skeleton.style.width).toBe('320px')

    await act(async () => thumbnail.resolve('data:image/jpeg;base64,AQID'))
    const inline = await screen.findByRole('img', { name: 'beach.jpg' })
    expect(inline.getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
    expect(command).toHaveBeenCalledExactlyOnceWith({
      kind: 'roomSharedThumbnail',
      roomId: room.id,
      eventId: base.id,
      thumbnailOnly: true
    })

    fireEvent.click(screen.getByRole('button', { name: 'Open photo' }))
    const dialog = await screen.findByRole('dialog', { name: 'beach.jpg' })
    // The thumbnail shows at once while the original downloads.
    expect(shownImage(dialog).getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
    await waitFor(() => expect(pendingImage(dialog)?.getAttribute('src')).toBe('data:image/jpeg;base64,BAUG'))
    expect(command).toHaveBeenLastCalledWith({ kind: 'download', inline: true, roomId: room.id, eventId: base.id })
    fireEvent.load(pendingImage(dialog)!)
    expect(shownImage(dialog).getAttribute('src')).toBe('data:image/jpeg;base64,BAUG')
    expect(pendingImage(dialog)).toBeNull()
    expectNoBlobImages()

    // Download and Close are two separate corner targets, both reachable from the keyboard.
    const download = within(dialog).getByRole('button', { name: 'Download image' })
    const close = within(dialog).getByRole('button', { name: 'Close' })
    expect(download.className).toContain('right-12')
    expect(close.className).toContain('right-2')
    expect(close.className).not.toContain('right-12')
    expect(download.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    for (const control of [download, close]) {
      expect((control as HTMLButtonElement).disabled).toBe(false)
      control.focus()
      expect(window.document.activeElement).toBe(control)
    }

    fireEvent.click(download)
    expect(save).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog')).toBeTruthy()

    fireEvent.click(close)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // The original was let go on close: opening again reads it again.
    fireEvent.click(screen.getByRole('button', { name: 'Open photo' }))
    await waitFor(() => expect(command.mock.calls.filter(([request]) => request.kind === 'download')).toHaveLength(2))
  })

  it('downloads nothing for an encrypted photo with no thumbnail (even <8 MiB) via the real thumbnail reader until opened', async () => {
    // Exercise the real unstubbed readMatrixRoomSharedThumbnail path on an encrypted original (<8 MiB)
    // with no thumbnail_file descriptor: timeline preview must not download or decrypt the original.
    const authedRequest = vi.fn(async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]))
    const encryptedPhotoWithoutThumb = {
      msgtype: 'm.image',
      body: 'beach.jpg',
      file: { url: 'mxc://test/encrypted-original', v: 'v2' },
      info: { mimetype: 'image/jpeg', size: 2048, w: 1600, h: 1200 }
    }

    const command = vi.fn(async (request: Command) => {
      if (request.kind === 'roomSharedThumbnail') {
        return readMatrixRoomSharedThumbnail(
          { http: { authedRequest } } as never,
          encryptedPhotoWithoutThumb,
          false,
          { thumbnailOnly: request.thumbnailOnly }
        )
      }

      return new Uint8Array([1, 2, 3])
    })

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const save = vi.fn()
    const encryptedPhoto: MatrixMessage = {
      ...photo,
      encrypted: true,
      rich: { kind: 'image', mimeType: 'image/jpeg', width: 1600, height: 1200 }
    }
    const view = render(<MatrixRichRow message={encryptedPhoto} room={{ ...room, encrypted: true }} save={save} />)

    const open = await screen.findByRole('button', { name: 'Open photo' })
    expect(view.container.querySelector('[data-matrix-photo="none"]')).not.toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
    expect(authedRequest).not.toHaveBeenCalled()
    expect(command).toHaveBeenCalledExactlyOnceWith({
      kind: 'roomSharedThumbnail',
      roomId: room.id,
      eventId: base.id,
      thumbnailOnly: true
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save beach.jpg' }))
    expect(save).toHaveBeenCalledOnce()

    fireEvent.click(open)
    const dialog = await screen.findByRole('dialog')
    expect(dialog.querySelector('[data-image-lightbox-placeholder]')).not.toBeNull()
    await waitFor(() => expect(pendingImage(dialog)?.getAttribute('src')).toBe('data:image/jpeg;base64,AQID'))
    expect(command).toHaveBeenLastCalledWith({ kind: 'download', inline: true, roomId: room.id, eventId: base.id })
    fireEvent.load(pendingImage(dialog)!)
    expect(shownImage(dialog).getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
  })

  it('evicts a cached thumbnail rejected by the browser so Try again re-fetches instead of reading stale cache', async () => {
    let calls = 0
    const command = vi.fn(async (request: Command) => {
      if (request.kind === 'roomSharedThumbnail') {
        calls++

        return calls === 1 ? 'data:image/jpeg;base64,BAD1' : 'data:image/jpeg;base64,AQID'
      }

      return new Uint8Array([4, 5, 6])
    })

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    render(<MatrixRichRow message={photo} room={room} save={vi.fn()} />)

    const firstImg = await screen.findByRole('img', { name: 'beach.jpg' })
    expect(firstImg.getAttribute('src')).toBe('data:image/jpeg;base64,BAD1')
    expect(calls).toBe(1)

    // Browser rejects the cached data URL: must show Preview unavailable and evict cache.
    fireEvent.error(firstImg)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Preview unavailable'))

    // Try again must actually re-fetch from the SDK instead of reusing the evicted cache entry.
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    const retriedImg = await screen.findByRole('img', { name: 'beach.jpg' })
    expect(retriedImg.getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
    expect(calls).toBe(2)
  })

  it('reads no thumbnail until the photo is near view', async () => {
    const watching: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = []

    class Observer {
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
        watching.push(callback)
      }

      observe() {}

      disconnect() {}
    }

    vi.stubGlobal('IntersectionObserver', Observer)

    try {
      const command = vi.fn(async () => 'data:image/jpeg;base64,AQID')
      window.atumMatrix = { command } as unknown as MatrixUiBridge
      render(<MatrixRichRow message={photo} room={room} />)

      expect(command).not.toHaveBeenCalled()
      await act(async () => watching.at(-1)!([{ isIntersecting: true }]))
      expect((await screen.findByRole('img', { name: 'beach.jpg' })).getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
      expect(command).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('says a thumbnail that failed, still opens the original, and reads the thumbnail again on Try again', async () => {
    let fail = true

    const command = vi.fn(async (request: Command) => {
      if (request.kind === 'roomSharedThumbnail') {
        if (fail) {
          throw new Error('thumbnail 404')
        }

        return 'data:image/jpeg;base64,AQID'
      }

      return new Uint8Array([4, 5, 6])
    })

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const save = vi.fn()
    render(<MatrixRichRow message={photo} room={room} save={save} />)

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Preview unavailable'))
    fireEvent.click(screen.getByRole('button', { name: 'Save beach.jpg' }))
    expect(save).toHaveBeenCalledOnce()

    // Recovery from the original, not a dead end.
    fireEvent.click(screen.getByRole('button', { name: 'Open photo' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(pendingImage(dialog)?.getAttribute('src')).toBe('data:image/jpeg;base64,BAUG'))
    fireEvent.load(pendingImage(dialog)!)
    expect(shownImage(dialog).getAttribute('src')).toBe('data:image/jpeg;base64,BAUG')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect((await screen.findByRole('img', { name: 'beach.jpg' })).getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('keeps the thumbnail in the lightbox when the full picture fails to download, with Try again', async () => {
    let full = 0

    const command = vi.fn(async (request: Command) => {
      if (request.kind === 'roomSharedThumbnail') {
        return 'data:image/jpeg;base64,AQID'
      }

      full++

      if (full === 1) {
        throw new Error('offline')
      }

      return new Uint8Array([4, 5, 6])
    })

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    render(<MatrixRichRow message={photo} room={room} save={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open photo' }))
    const dialog = await screen.findByRole('dialog')

    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toBe('Photo unavailable'))
    expect(shownImage(dialog).getAttribute('src')).toBe('data:image/jpeg;base64,AQID')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(pendingImage(dialog)?.getAttribute('src')).toBe('data:image/jpeg;base64,BAUG'))
    fireEvent.load(pendingImage(dialog)!)
    expect(shownImage(dialog).getAttribute('src')).toBe('data:image/jpeg;base64,BAUG')
    expect(within(dialog).queryByRole('status')).toBeNull()
  })

  it('keeps the good thumbnail when the full picture does not decode, and decodes it again on Try again', async () => {
    const command = vi.fn(async (request: Command) =>
      request.kind === 'roomSharedThumbnail' ? 'data:image/jpeg;base64,AQID' : new Uint8Array([4, 5, 6])
    )

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    render(<MatrixRichRow message={photo} room={room} save={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open photo' }))
    const dialog = await screen.findByRole('dialog')

    await waitFor(() => expect(pendingImage(dialog)).not.toBeNull())
    fireEvent.error(pendingImage(dialog)!)

    expect(shownImage(dialog).getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toBe('Photo unavailable'))
    expect(pendingImage(dialog)).toBeNull()

    // The same bytes again are tried again, not remembered as broken.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(pendingImage(dialog)?.getAttribute('src')).toBe('data:image/jpeg;base64,BAUG'))
    fireEvent.load(pendingImage(dialog)!)
    expect(shownImage(dialog).getAttribute('src')).toBe('data:image/jpeg;base64,BAUG')
  })
})

describe('the media frame', () => {
  it('keeps both sides within 320 px, the tallest portrait included', () => {
    const portrait = mediaFrame(100, 1000, '4 / 3')
    expect(portrait.width).toBe(32)
    expect(portrait.maxHeight).toBe(320)
    expect(portrait.aspectRatio).toBe('100 / 1000')

    expect(mediaFrame(1600, 1200, '4 / 3').width).toBe(320)
    expect(mediaFrame(4000, 100, '4 / 3').width).toBe(320)
    // A tiny picture still gets a tappable frame, and a square one stays square.
    expect(mediaFrame(10, 10, '4 / 3').width).toBe(120)
    expect(mediaFrame(undefined, undefined, '16 / 9')).toMatchObject({ aspectRatio: '16 / 9', width: 320, maxHeight: 320 })
  })
})

describe('the thumbnail cache', () => {
  it('keeps no more than its byte budget, dropping the oldest first', async () => {
    const big = `data:image/jpeg;base64,${'A'.repeat(Math.floor(MATRIX_THUMBNAIL_CACHE_CHARS / 3))}`
    const command = vi.fn(async () => big)
    window.atumMatrix = { command } as unknown as MatrixUiBridge

    for (const eventId of ['$1', '$2', '$3', '$4', '$5']) {
      await readThumbnail(room.id, eventId)
    }

    expect(matrixThumbnailCacheCharsForTest()).toBeLessThanOrEqual(MATRIX_THUMBNAIL_CACHE_CHARS)
    expect(matrixThumbnailCacheCharsForTest()).toBe(big.length * 2)
    // The newest stays cached, the oldest was dropped and is read again.
    await readThumbnail(room.id, '$5')
    expect(command).toHaveBeenCalledTimes(5)
    await readThumbnail(room.id, '$1')
    expect(command).toHaveBeenCalledTimes(6)
  })

  it('never lets an older overlapping retry response overwrite a newer cached thumbnail', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    let calls = 0
    const command = vi.fn(() => {
      calls++

      return calls === 1 ? first.promise : second.promise
    })
    window.atumMatrix = { command } as unknown as MatrixUiBridge

    const staleRead = readThumbnail(room.id, '$race', { thumbnailOnly: true })
    const freshRead = readThumbnail(room.id, '$race', { thumbnailOnly: true, bypassCache: true })

    // Newer retry settles first and populates the cache.
    second.resolve('data:image/jpeg;base64,FRESH')
    await expect(freshRead).resolves.toBe('data:image/jpeg;base64,FRESH')

    // Older overlapping read settles late with stale bytes: must not overwrite the cache.
    first.resolve('data:image/jpeg;base64,STALE')
    await expect(staleRead).resolves.toBe('data:image/jpeg;base64,STALE')

    await expect(readThumbnail(room.id, '$race', { thumbnailOnly: true })).resolves.toBe('data:image/jpeg;base64,FRESH')
    expect(command).toHaveBeenCalledTimes(2)
  })
})

describe('a video in the chat', () => {
  const createObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
  const revokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
  let created: ReturnType<typeof vi.fn<(blob: Blob) => string>>
  let revoked: ReturnType<typeof vi.fn<(url: string) => void>>

  beforeEach(() => {
    let count = 0
    created = vi.fn((_blob: Blob) => `blob:video-${++count}`)
    revoked = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: created })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoked })
  })

  afterEach(() => {
    for (const [name, descriptor] of [['createObjectURL', createObjectURL], ['revokeObjectURL', revokeObjectURL]] as const) {
      if (descriptor) {
        Object.defineProperty(URL, name, descriptor)
      } else {
        Reflect.deleteProperty(URL, name)
      }
    }
  })

  it('shows its poster and fetches nothing more until Play, then plays from an object URL revoked on unmount', async () => {
    const command = vi.fn(async (request: Command) =>
      request.kind === 'roomSharedThumbnail' ? 'data:image/jpeg;base64,AQID' : new Uint8Array([7, 8, 9])
    )

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const save = vi.fn()
    const view = render(<MatrixRichRow message={video} room={room} save={save} />)

    const poster = await waitFor(() => {
      const image = view.container.querySelector<HTMLImageElement>('img[data-matrix-video-poster]')
      expect(image).not.toBeNull()

      return image!
    })

    expect(poster.getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
    expect(screen.getByText('1:05')).toBeTruthy()
    // No eager download: only the poster was read.
    expect(command).toHaveBeenCalledExactlyOnceWith({
      kind: 'roomSharedThumbnail',
      roomId: room.id,
      eventId: base.id,
      thumbnailOnly: true
    })

    fireEvent.click(screen.getByRole('button', { name: 'Play video' }))

    const player = await waitFor(() => {
      const element = view.container.querySelector('video')
      expect(element).not.toBeNull()

      return element!
    })

    expect(player.getAttribute('src')).toBe('blob:video-1')
    expect(player.hasAttribute('controls')).toBe(true)
    expect(command).toHaveBeenLastCalledWith({ kind: 'download', inline: true, roomId: room.id, eventId: base.id })
    expect(created.mock.calls[0]![0].type).toBe('video/mp4')
    expectNoBlobImages()

    fireEvent.click(screen.getByRole('button', { name: 'Save trip.mp4' }))
    expect(save).toHaveBeenCalledOnce()

    view.unmount()
    expect(revoked).toHaveBeenCalledExactlyOnceWith('blob:video-1')
  })

  it('draws a plain surface with Play when the video has no poster', async () => {
    const command = vi.fn(async () => new Uint8Array([7]))
    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const view = render(<MatrixRichRow message={{ ...video, rich: { kind: 'video', mimeType: 'video/mp4' } }} room={room} />)

    expect(screen.getByRole('button', { name: 'Play video' })).toBeTruthy()
    expect(view.container.querySelector('[data-matrix-video-poster]')).toBeNull()
    expect(view.container.querySelector<HTMLElement>('[data-matrix-video]')!.firstElementChild!.getAttribute('style')).toContain('16 / 9')
    expect(command).not.toHaveBeenCalled()
  })

  it('says a video that could not load, keeps Save, and plays it on Try again', async () => {
    let fail = true

    const command = vi.fn(async (request: Command) => {
      if (request.kind === 'download' && fail) {
        throw new Error('offline')
      }

      return request.kind === 'roomSharedThumbnail' ? null : new Uint8Array([7, 8, 9])
    })

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const save = vi.fn()
    const view = render(<MatrixRichRow message={video} room={room} save={save} />)

    fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Video unavailable'))
    // Never a stuck Play button.
    expect(screen.queryByRole('button', { name: 'Play video' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save trip.mp4' }))
    expect(save).toHaveBeenCalledOnce()

    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(view.container.querySelector('video')?.getAttribute('src')).toBe('blob:video-1'))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says a video the player could not decode, and releases its object URL', async () => {
    const command = vi.fn(async (request: Command) => (request.kind === 'roomSharedThumbnail' ? null : new Uint8Array([7])))
    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const view = render(<MatrixRichRow message={video} room={room} save={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: 'Play video' }))

    const player = await waitFor(() => {
      const element = view.container.querySelector('video')
      expect(element).not.toBeNull()

      return element!
    })

    fireEvent.error(player)

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Video unavailable'))
    expect(revoked).toHaveBeenCalledExactlyOnceWith('blob:video-1')
    expect(view.container.querySelector('video')).toBeNull()
  })
})

describe.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)('photo and video words in %s', locale => {
  const copy = richContentCopy(locale)

  it('says an unavailable photo and video in the reader’s language', async () => {
    const command = vi.fn(async () => { throw new Error('offline') })
    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const view = renderIn(locale, photo)

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(copy.previewUnavailable))
    expect(screen.getByRole('button', { name: copy.mediaRetry })).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.openPhoto })).toBeTruthy()
    view.unmount()

    renderIn(locale, { ...video, rich: { kind: 'video', mimeType: 'video/mp4' } })
    fireEvent.click(screen.getByRole('button', { name: copy.playVideo }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(copy.videoUnavailable))
  })

  it('has every photo, video and staging word, apart from English where it is not English', () => {
    const english = richContentCopy('en')
    const keys = ['openPhoto', 'photoUnavailable', 'previewUnavailable', 'playVideo', 'videoUnavailable', 'mediaRetry', 'loadingMedia', 'preparingMedia', 'mediaUnreadable'] as const

    for (const key of keys) {
      expect(copy[key].trim()).not.toBe('')

      if (locale !== 'en') {
        expect(copy[key]).not.toBe(english[key])
      }
    }
  })
})
