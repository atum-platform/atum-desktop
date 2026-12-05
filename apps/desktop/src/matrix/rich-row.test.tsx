import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ContentHelpers, EventType, LocationAssetType, MsgType } from 'matrix-js-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixMessage, MatrixRoom, MatrixUiBridge } from '../../shared/matrix'
import type { MatrixPoll } from '../../shared/matrix-rich-content'

import { resetMatrixRoomSharedThumbnailsForTest } from './person-info-model'
import { richContentCopy } from './rich-content-copy'
import { matrixRichMedia } from './rich-media'
import { MatrixRichRow } from './rich-row'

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

describe('a photo in the chat', () => {
  it('holds its frame while loading, shows the thumbnail, and opens the full picture in the lightbox with Save', async () => {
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
    expect(command).toHaveBeenCalledExactlyOnceWith({ kind: 'roomSharedThumbnail', roomId: room.id, eventId: base.id })

    fireEvent.click(screen.getByRole('button', { name: 'Open photo' }))
    const dialog = await screen.findByRole('dialog', { name: 'beach.jpg' })
    await waitFor(() =>
      expect(within(dialog).getByRole('img', { name: 'beach.jpg' }).getAttribute('src')).toBe('data:image/jpeg;base64,BAUG')
    )
    expect(command).toHaveBeenLastCalledWith({ kind: 'download', inline: true, roomId: room.id, eventId: base.id })
    expectNoBlobImages()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Download image' }))
    expect(save).toHaveBeenCalledOnce()
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy()
  })

  it('shows the full picture in place when the photo has no thumbnail', async () => {
    const command = vi.fn(async (request: Command) => (request.kind === 'roomSharedThumbnail' ? null : new Uint8Array([1, 2, 3])))
    window.atumMatrix = { command } as unknown as MatrixUiBridge
    render(<MatrixRichRow message={photo} room={room} />)

    expect((await screen.findByRole('img', { name: 'beach.jpg' })).getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
    expect(command).toHaveBeenCalledWith({ kind: 'download', inline: true, roomId: room.id, eventId: base.id })
  })

  it('says a photo that could not load, keeps Save, and loads it on Try again', async () => {
    let fail = true

    const command = vi.fn(async (request: Command) => {
      if (fail) {
        throw new Error('offline')
      }

      return request.kind === 'roomSharedThumbnail' ? 'data:image/jpeg;base64,AQID' : null
    })

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const save = vi.fn()
    render(<MatrixRichRow message={photo} room={room} save={save} />)

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Photo unavailable'))
    expect(screen.queryByRole('img')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save beach.jpg' }))
    expect(save).toHaveBeenCalledOnce()

    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect((await screen.findByRole('img', { name: 'beach.jpg' })).getAttribute('src')).toBe('data:image/jpeg;base64,AQID')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('keeps the thumbnail in the lightbox when the full picture fails, with Try again', async () => {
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
    expect(within(dialog).getByRole('img', { name: 'beach.jpg' }).getAttribute('src')).toBe('data:image/jpeg;base64,AQID')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }))
    await waitFor(() =>
      expect(within(dialog).getByRole('img', { name: 'beach.jpg' }).getAttribute('src')).toBe('data:image/jpeg;base64,BAUG')
    )
    expect(within(dialog).queryByRole('status')).toBeNull()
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
    expect(command).toHaveBeenCalledExactlyOnceWith({ kind: 'roomSharedThumbnail', roomId: room.id, eventId: base.id })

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

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(copy.photoUnavailable))
    expect(screen.getByRole('button', { name: copy.mediaRetry })).toBeTruthy()
    view.unmount()

    renderIn(locale, { ...video, rich: { kind: 'video', mimeType: 'video/mp4' } })
    fireEvent.click(screen.getByRole('button', { name: copy.playVideo }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(copy.videoUnavailable))
  })

  it('has every photo, video and staging word, apart from English where it is not English', () => {
    const english = richContentCopy('en')
    const keys = ['openPhoto', 'photoUnavailable', 'playVideo', 'videoUnavailable', 'mediaRetry', 'loadingMedia', 'preparingMedia', 'mediaUnreadable'] as const

    for (const key of keys) {
      expect(copy[key].trim()).not.toBe('')

      if (locale !== 'en') {
        expect(copy[key]).not.toBe(english[key])
      }
    }
  })
})
