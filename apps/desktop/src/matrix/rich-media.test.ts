import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createClient, MatrixEvent, Room } from 'matrix-js-sdk'
import { createElement } from 'react'
import { afterEach, assert, expect, it, vi } from 'vitest'

import { matrixOpenLink, parseMatrixCommand } from '../../electron/matrix/ipc-policy'
import { matrixGeoPoint } from '../../shared/matrix-rich-content'

import { matrixMessage } from './message'
import { MatrixRichRow } from './rich-row'

const user = '@reader:test'
const roomId = '!test:test'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function project(type: string, content: object) {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: user })
  const room = new Room(roomId, client, user)
  const event = new MatrixEvent({ type, room_id: roomId, sender: '@sender:test', content, event_id: '$rich' })

  return matrixMessage(event, user, new Set(), room, false, true)
}

it('keeps sticker alt text and uses authenticated attachment rendering', () => {
  const sticker = project('m.sticker', {
    body: 'A waving hand', url: 'mxc://test/image', info: { mimetype: 'image/webp' }
  })

  expect(sticker).toMatchObject({
    attachment: true, body: 'A waving hand', rich: { kind: 'sticker', mimeType: 'image/webp' }
  })
})

it('reads legacy and extensible locations and rejects coordinates with URL syntax', () => {
  expect(project('m.room.message', {
    msgtype: 'm.location', geo_uri: 'geo:10.5,106.7', body: 'Meet here'
  })).toMatchObject({ body: 'Meet here', rich: { kind: 'location', geoUri: 'geo:10.5,106.7' } })
  expect(project('m.room.message', {
    msgtype: 'm.location', 'org.matrix.msc3488.location': { uri: 'geo:10.5,106.7;u=10' }, body: 'Meet here'
  })?.rich).toEqual({ kind: 'location', geoUri: 'geo:10.5,106.7' })
  expect(matrixGeoPoint('geo:91,180')).toBeUndefined()
  expect(() => matrixOpenLink('geo:10.5,106.7&url=script')).toThrow('matrix_link_invalid')
  expect(matrixOpenLink('geo:10.5,106.7')).toMatch(/^(maps:\/\/|https:\/\/www\.openstreetmap\.org\/)/u)
  expect(parseMatrixCommand({ kind: 'locationSend', roomId, geoUri: ' 10.5, 106.7 ' })).toMatchObject({
    geoUri: 'geo:10.5,106.7'
  })
})

it('plays a received 600-second iPhone voice capture all the way to the end', async () => {
  const duration = 600_000
  const waveform = [20, 240, 35]
  const client = createClient({ baseUrl: 'https://matrix.test', userId: user })
  const event = new MatrixEvent({
    type: 'm.room.encrypted', room_id: roomId, sender: user, content: {}, event_id: '$capture'
  })
  const decrypted = event as unknown as { setClearData(result: unknown): void }
  decrypted.setClearData({
    clearEvent: {
      type: 'm.room.message',
      content: {
        msgtype: 'm.audio',
        body: 'capture-20261201-073205.ogg',
        file: { url: 'mxc://test/capture' },
        info: { duration, mimetype: 'audio/ogg' },
        'org.matrix.msc1767.audio': { duration, waveform },
        'org.matrix.msc3245.voice': {},
        'io.atum.capture': {
          v: 1,
          id: '07960018-6e45-4f38-b3e7-6fa8240f7f8d',
          recorded_at: '2026-12-01T07:32:05Z',
          source: 'control',
          tz: 'Asia/Ho_Chi_Minh',
          device_id: 'IPHONE'
        }
      }
    }
  })

  const message = matrixMessage(event, user, new Set(), new Room(roomId, client, user))
  assert(message, 'Expected a projected capture')
  expect(message).toMatchObject({
    attachment: true,
    encrypted: true,
    rich: { kind: 'voice', mimeType: 'audio/ogg', duration: 600_000, waveform }
  })

  const bytes = new Uint8Array([1, 2, 3])
  const command = vi.fn(async () => bytes)
  vi.stubGlobal('atumMatrix', { command })

  // jsdom has no media decoder. Supply the browser's media events and clock,
  // while leaving the receive row, download command, and player wired together.
  const createObjectURL = vi.fn(() => 'blob:https://matrix.test/capture')
  vi.stubGlobal('URL', class extends URL {
    static override createObjectURL = createObjectURL
    static override revokeObjectURL = vi.fn()
  })
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
    fireEvent.loadedMetadata(this)
    fireEvent.play(this)
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})

  const room = { id: roomId, name: 'Voice capture', membership: 'join', encrypted: true }
  const { container } = render(createElement(MatrixRichRow, { message, room }))
  const audio = container.querySelector('audio')
  assert(audio, 'Expected a voice player')
  vi.spyOn(audio, 'duration', 'get').mockReturnValue(600)

  const seek = screen.getByRole<HTMLInputElement>('slider', { name: 'Voice note playback position' })
  expect(screen.getByText('10:00')).toBeTruthy()
  expect(seek.disabled).toBe(true)
  expect(command).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Play voice note' }))
  await screen.findByRole('button', { name: 'Pause voice note' })
  expect(command).toHaveBeenCalledExactlyOnceWith({ kind: 'download', roomId, eventId: '$capture', inline: true })
  expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ size: bytes.length, type: 'audio/ogg' }))
  expect(play).toHaveBeenCalledOnce()
  expect(seek.disabled).toBe(false)
  expect(seek.max).toBe('600')

  audio.currentTime = 121
  fireEvent.timeUpdate(audio)
  expect(seek.valueAsNumber).toBe(121)
  expect(screen.getByText('2:01')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Pause voice note' })).toBeTruthy()

  fireEvent.change(seek, { target: { value: '599.9' } })
  expect(audio.currentTime).toBe(599.9)
  expect(screen.getByText('9:59')).toBeTruthy()

  audio.currentTime = 600
  fireEvent.timeUpdate(audio)
  fireEvent.ended(audio)
  expect(seek.valueAsNumber).toBe(600)
  expect(screen.getByText('10:00')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Play voice note' })).toBeTruthy()
})
