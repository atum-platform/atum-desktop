import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ContentHelpers, EventType, LocationAssetType, MsgType } from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixMessage, MatrixRoom, MatrixUiBridge } from '../../shared/matrix'
import type { MatrixPoll } from '../../shared/matrix-rich-content'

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
