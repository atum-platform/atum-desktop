import { createClient, MatrixEvent, Room } from 'matrix-js-sdk'
import { expect, it } from 'vitest'

import { matrixOpenLink, parseMatrixCommand } from '../../electron/matrix/ipc-policy'
import { matrixGeoPoint } from '../../shared/matrix-rich-content'

import { matrixMessage } from './message'
import { matrixRichMedia } from './rich-media'

const user = '@reader:test'
const roomId = '!test:test'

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

it('projects m.image and m.video with allowlisted MIME types, safe dimensions, duration, and thumbnail presence', () => {
  const image = project('m.room.message', {
    msgtype: 'm.image',
    body: 'sunset.jpg',
    url: 'mxc://test/photo',
    info: { mimetype: 'image/jpeg', w: 1600, h: 1200, thumbnail_url: 'mxc://test/thumb' }
  })

  expect(image).toMatchObject({
    attachment: true,
    body: 'sunset.jpg',
    rich: { kind: 'image', mimeType: 'image/jpeg', width: 1600, height: 1200, hasThumbnail: true }
  })

  const video = project('m.room.message', {
    msgtype: 'm.video',
    body: 'demo.mov',
    url: 'mxc://test/video',
    info: { mimetype: 'video/quicktime', w: 1920, h: 1080, duration: 9500, thumbnail_url: 'mxc://test/poster' }
  })

  expect(video).toMatchObject({
    attachment: true,
    body: 'demo.mov',
    rich: { kind: 'video', mimeType: 'video/quicktime', width: 1920, height: 1080, duration: 9500, hasThumbnail: true }
  })

  // Disallowed MIME types are clamped and invalid/unsafe dimensions or durations are dropped.
  expect(
    matrixRichMedia('m.room.message', {
      msgtype: 'm.image',
      info: { mimetype: 'image/svg+xml', w: -1, h: 99_999, thumbnail_url: 'https://evil.test/t.jpg' }
    })
  ).toEqual({ kind: 'image', mimeType: 'image/png' })

  expect(
    matrixRichMedia(
      'm.room.message',
      {
        msgtype: 'm.video',
        info: { mimetype: 'video/x-matroska', w: 12.5, h: 0, duration: -5, thumbnail_url: 'mxc://test/plain-only' }
      },
      { plain: false }
    )
  ).toEqual({ kind: 'video', mimeType: 'video/mp4' })

  expect(
    matrixRichMedia(
      'm.room.message',
      {
        msgtype: 'm.video',
        info: { mimetype: 'video/webm', w: 640, h: 360, duration: 0, thumbnail_file: { url: 'mxc://test/enc-thumb' } }
      },
      { plain: false }
    )
  ).toEqual({ kind: 'video', mimeType: 'video/webm', width: 640, height: 360, duration: 0, hasThumbnail: true })
})
