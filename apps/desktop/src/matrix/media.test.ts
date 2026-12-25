// @vitest-environment node
import { Attachment, initAsync } from '@matrix-org/matrix-sdk-crypto-wasm'
import type { MatrixClient } from 'matrix-js-sdk'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { MATRIX_MAX_FILE_BYTES } from '../../shared/matrix'
import { MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES } from '../../shared/matrix-room-shared'

import { boundedMatrixFetch, downloadMatrixAttachment } from './media'

beforeAll(() => initAsync())

it('never lets SDK backup creation delete a version that appeared after the absence check', async () => {
  const fetcher = vi.fn(async () => new Response('{}'))
  const request = boundedMatrixFetch(fetcher)
  const url = 'https://matrix.test/prefix/_matrix/client/v3/room_keys/version/1'

  await expect(request(url, { method: 'DELETE' })).rejects.toThrow('matrix_recovery_exists')
  await expect(request(new Request(url, { method: 'DELETE' }))).rejects.toThrow('matrix_recovery_exists')
  expect(fetcher).not.toHaveBeenCalled()
  await request(url)
  expect(fetcher).toHaveBeenCalledOnce()
})

describe('one download path for an encrypted file and, in a room without encryption, a plain one', () => {
  const bytes = new TextEncoder().encode('Atum file fixture')

  function server(body: Uint8Array<ArrayBuffer>) {
    const request = vi.fn(async () => new Blob([body]))

    return { client: { http: { authedRequest: request } } as unknown as MatrixClient, request }
  }

  it('takes a plain file as downloaded when the caller says it came from a room without encryption', async () => {
    const { client, request } = server(bytes)
    const content = { msgtype: 'm.file', body: 'ghi-chu.txt', url: 'mxc://test/plain-id' }

    await expect(downloadMatrixAttachment(client, content, { plain: true })).resolves.toEqual({
      name: 'ghi-chu.txt',
      bytes
    })
    expect(request).toHaveBeenCalledWith(
      'GET',
      '/media/download/test/plain-id',
      undefined,
      undefined,
      expect.objectContaining({ prefix: '/_matrix/client/v1', rawResponseBody: true })
    )
  })

  it('downloads m.image and m.video in plain and encrypted rooms while enforcing no plaintext downgrade and refusing non-voice audio', async () => {
    const { client, request } = server(bytes)

    await expect(
      downloadMatrixAttachment(
        client,
        { msgtype: 'm.image', body: 'IMG_1.jpg', url: 'mxc://test/plain-img' },
        { plain: true }
      )
    ).resolves.toEqual({ name: 'IMG_1.jpg', bytes })

    await expect(
      downloadMatrixAttachment(
        client,
        { msgtype: 'm.video', body: 'clip.mp4', url: 'mxc://test/plain-vid', info: { mimetype: 'video/mp4' } },
        { plain: true }
      )
    ).resolves.toEqual({ name: 'clip.mp4', bytes })
    expect(request).toHaveBeenCalledTimes(2)

    // Plain m.video / m.image URLs are still refused in encrypted rooms (no downgrade).
    await expect(
      downloadMatrixAttachment(
        client,
        { msgtype: 'm.video', body: 'clip.mp4', url: 'mxc://test/plain-vid' }
      )
    ).rejects.toThrow('matrix_file_unavailable')
    await expect(
      downloadMatrixAttachment(
        client,
        { msgtype: 'm.audio', body: 'song.mp3', url: 'mxc://test/plain-audio' },
        { plain: true }
      )
    ).rejects.toThrow('matrix_file_unavailable')
    expect(request).toHaveBeenCalledTimes(2)

    const encrypted = Attachment.encrypt(bytes)
    const videoFile = { ...JSON.parse(encrypted.mediaEncryptionInfo!), url: 'mxc://test/enc-vid' }
    const encryptedServer = server(new Uint8Array(encrypted.encryptedData))
    encrypted.free()

    await expect(
      downloadMatrixAttachment(
        encryptedServer.client,
        { msgtype: 'm.video', body: 'secret.mp4', file: videoFile, info: { mimetype: 'video/mp4' } }
      )
    ).resolves.toEqual({ name: 'secret.mp4', bytes })
  })

  it('aligns Save filename extension with decrypted media bytes and MIME in both plain and encrypted rooms', async () => {
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32])

    // Plain room: mismatched .png extension and extensionless caption both resolve to .jpg from JPEG bytes.
    const plainServer = server(jpegBytes)
    await expect(
      downloadMatrixAttachment(
        plainServer.client,
        { msgtype: 'm.image', body: 'camera.png', url: 'mxc://test/plain-jpeg', info: { mimetype: 'image/jpeg' } },
        { plain: true }
      )
    ).resolves.toEqual({ name: 'camera.jpg', bytes: jpegBytes })
    await expect(
      downloadMatrixAttachment(
        plainServer.client,
        { msgtype: 'm.image', body: 'Sunset over Hue', url: 'mxc://test/plain-jpeg', info: { mimetype: 'image/jpeg' } },
        { plain: true }
      )
    ).resolves.toEqual({ name: 'Sunset over Hue.jpg', bytes: jpegBytes })

    // Encrypted room: decrypted JPEG bytes override stale .png filename/info.mimetype.
    const encImage = Attachment.encrypt(jpegBytes)
    const imageFile = { ...JSON.parse(encImage.mediaEncryptionInfo!), url: 'mxc://test/enc-jpeg' }
    const encImageServer = server(new Uint8Array(encImage.encryptedData))
    encImage.free()
    await expect(
      downloadMatrixAttachment(
        encImageServer.client,
        { msgtype: 'm.image', body: 'camera.png', file: imageFile, info: { mimetype: 'image/png' } }
      )
    ).resolves.toEqual({ name: 'camera.jpg', bytes: jpegBytes })

    // Encrypted room: decrypted MP4 bytes align .mov filename to .mp4.
    const encVideo = Attachment.encrypt(mp4Bytes)
    const videoFile = { ...JSON.parse(encVideo.mediaEncryptionInfo!), url: 'mxc://test/enc-mp4' }
    const encVideoServer = server(new Uint8Array(encVideo.encryptedData))
    encVideo.free()
    await expect(
      downloadMatrixAttachment(
        encVideoServer.client,
        { msgtype: 'm.video', body: 'clip.mov', file: videoFile, info: { mimetype: 'video/mp4' } }
      )
    ).resolves.toEqual({ name: 'clip.mp4', bytes: mp4Bytes })
  })

  it('never takes a plain URL otherwise, so an encrypted room keeps encrypted files only', async () => {
    const { client, request } = server(bytes)

    await expect(
      downloadMatrixAttachment(client, { msgtype: 'm.file', body: 'file', url: 'mxc://test/plain-id' })
    ).rejects.toThrow('matrix_file_unavailable')
    expect(request).not.toHaveBeenCalled()
  })

  it('still decrypts an encrypted file, in either kind of room', async () => {
    const encrypted = Attachment.encrypt(bytes)
    const file = { ...JSON.parse(encrypted.mediaEncryptionInfo!), url: 'mxc://test/encrypted-id' }
    const { client } = server(new Uint8Array(encrypted.encryptedData))
    encrypted.free()

    for (const plain of [false, true]) {
      await expect(
        downloadMatrixAttachment(client, { msgtype: 'm.file', body: 'secret.txt', file }, { plain })
      ).resolves.toEqual({ name: 'secret.txt', bytes })
    }
  })

  it('refuses a plain URL that is not the homeserver’s media, before any request', async () => {
    const { client, request } = server(bytes)

    await expect(
      downloadMatrixAttachment(
        client,
        { msgtype: 'm.file', body: 'file', url: 'https://elsewhere.test/x' },
        { plain: true }
      )
    ).rejects.toThrow('matrix_file_unavailable')
    expect(request).not.toHaveBeenCalled()
  })

  it('bounds a plain download like an encrypted one', async () => {
    const { client } = server(new Uint8Array(MATRIX_MAX_FILE_BYTES + 1))

    await expect(
      downloadMatrixAttachment(client, { msgtype: 'm.file', body: 'big', url: 'mxc://test/big' }, { plain: true })
    ).rejects.toThrow('matrix_file_invalid')
  })
})

describe('SDK media fetch boundary', () => {
  const url = 'https://matrix.test/_matrix/client/v1/media/download/server/id'
  it('leaves long-poll sync deadlines with the SDK', async () => {
    const signal = new AbortController().signal
    const fetcher = vi.fn(async () => new Response('{}'))
    const sync = 'https://matrix.test/_matrix/client/v3/sync?timeout=30000'
    await boundedMatrixFetch(fetcher)(sync, { signal })
    expect(fetcher).toHaveBeenCalledWith(sync, { signal, redirect: 'error' })
  })
  it.each([
    '/user/%40alice%3Atest/account_data/m.ignored_user_list',
    '/rooms/!room%3Atest/ban',
    '/rooms/!room%3Atest/unban',
    '/rooms/!room%3Atest/report/%24event'
  ])('bounds explicit moderation requests without replacing SDK cancellation: %s', async path => {
    const abort = new AbortController()

    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.signal).not.toBe(abort.signal)
      expect(init?.signal?.aborted).toBe(false)
      abort.abort()
      expect(init?.signal?.aborted).toBe(true)

      return new Response('{}')
    })

    const timeout = vi.spyOn(AbortSignal, 'timeout')

    try {
      await boundedMatrixFetch(fetcher)(`https://matrix.test/tenant/_matrix/client/v3${path}`, { signal: abort.signal })
      expect(timeout).toHaveBeenCalledWith(10000)
    } finally {
      timeout.mockRestore()
    }
  })
  it('keeps SDK-owned headers and refuses redirects while returning identical bounded bytes', async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])))

    const response = await boundedMatrixFetch(fetcher)(url, {
      headers: { Authorization: 'Bearer synthetic' },
      redirect: 'follow'
    })

    expect(fetcher).toHaveBeenCalledWith(url, {
      headers: { Authorization: 'Bearer synthetic' },
      redirect: 'error',
      signal: expect.any(AbortSignal)
    })
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })
  it.each([url, 'https://matrix.test/tenant/_matrix/client/v1/media/download/server/id'])(
    'rejects an advertised oversized body without buffering it: %s',
    async mediaUrl => {
      const cancel = vi.fn()

      const fetcher = vi.fn(
        async () =>
          new Response(new ReadableStream({ cancel }), {
            headers: { 'content-length': String(MATRIX_MAX_FILE_BYTES + 1) }
          })
      )

      await expect(boundedMatrixFetch(fetcher)(mediaUrl)).rejects.toThrow('matrix_file_invalid')
      expect(cancel).toHaveBeenCalledTimes(1)
    }
  )
  it('caps streamed bytes even when Content-Length is absent or misleading', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(MATRIX_MAX_FILE_BYTES))
              controller.enqueue(new Uint8Array(1))
              controller.close()
            }
          }),
          { headers: { 'content-length': '1' } }
        )
    )

    const response = await boundedMatrixFetch(fetcher)(url)
    await expect(response.blob()).rejects.toThrow('matrix_file_invalid')
  })
  describe('a thumbnail is held to the 8 MB thumbnail cap while it streams', () => {
    const thumbnailUrl =
      'https://matrix.test/tenant/_matrix/client/v1/media/thumbnail/server/id?width=320&height=320&method=scale'

    function streamed(sizes: number[], headers: Record<string, string> = {}) {
      const cancel = vi.fn()
      let sent = 0

      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          const size = sizes[sent++]

          if (size === undefined) {
            controller.close()
          } else {
            controller.enqueue(new Uint8Array(size))
          }
        },
        cancel
      })

      return { fetcher: vi.fn(async () => new Response(body, { headers })), cancel, pulled: () => sent }
    }

    it('stops a body with no Content-Length as soon as it passes 8 MB, without reading the rest', async () => {
      const chunk = 1024 * 1024
      const { fetcher, cancel, pulled } = streamed(Array.from({ length: 20 }, () => chunk))

      const response = await boundedMatrixFetch(fetcher)(thumbnailUrl)

      expect(response.headers.get('content-length')).toBeNull()
      await expect(response.blob()).rejects.toThrow('matrix_file_invalid')
      expect(cancel).toHaveBeenCalledTimes(1)
      expect(pulled()).toBeLessThanOrEqual(MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES / chunk + 2)
    })

    it('refuses an advertised oversized thumbnail before reading it', async () => {
      const { fetcher, cancel, pulled } = streamed([1], {
        'content-length': String(MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES + 1)
      })

      await expect(boundedMatrixFetch(fetcher)(thumbnailUrl)).rejects.toThrow('matrix_file_invalid')
      expect(cancel).toHaveBeenCalledTimes(1)
      // A stream may pre-pull one chunk on construction; nothing past that is read.
      expect(pulled()).toBeLessThanOrEqual(1)
    })

    it('passes a thumbnail of exactly 8 MB, and leaves downloads at the larger file cap', async () => {
      const exact = streamed([MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES])
      const thumbnail = await boundedMatrixFetch(exact.fetcher)(thumbnailUrl)
      expect((await thumbnail.arrayBuffer()).byteLength).toBe(MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES)

      const download = streamed([MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES, 1])
      const file = await boundedMatrixFetch(download.fetcher)(url)
      expect((await file.arrayBuffer()).byteLength).toBe(MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES + 1)
    })
  })
  it('preserves Matrix token errors for the maintained SDK refresh handler', async () => {
    const response = new Response(JSON.stringify({ errcode: 'M_UNKNOWN_TOKEN' }), { status: 401 })
    expect(await boundedMatrixFetch(async () => response)(url)).toBe(response)
  })

  it.each([
    '/_matrix/client/v3/rooms/!room%3Atest/send/m.room.message/txn-1',
    '/tenant/_matrix/client/r0/rooms/!room%3Atest/send/m.room.encrypted/txn-2',
    '/_matrix/client/v3/rooms/!room%3Atest/redact/%24ev1/txn-3'
  ])('bounds room write requests with a per-attempt abort timeout: %s', async path => {
    const abort = new AbortController()

    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.signal).not.toBe(abort.signal)
      expect(init?.signal?.aborted).toBe(false)
      abort.abort()
      expect(init?.signal?.aborted).toBe(true)

      return new Response('{"event_id":"$ok"}')
    })

    const timeout = vi.spyOn(AbortSignal, 'timeout')

    try {
      await boundedMatrixFetch(fetcher)(`https://matrix.test${path}`, { method: 'PUT', signal: abort.signal })
      expect(timeout).toHaveBeenCalledWith(10_000)
    } finally {
      timeout.mockRestore()
    }
  })

  it('aborts a hung /send/ request when its per-attempt timeout expires', async () => {
    const fetcher = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        })
    )

    const sendUrl = 'https://matrix.test/_matrix/client/v3/rooms/!room%3Atest/send/m.room.message/txn-hang'
    await expect(
      boundedMatrixFetch(fetcher, { sendTimeoutMs: 30 })(sendUrl, { method: 'PUT' })
    ).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('rejects /send/ and /redact/ immediately without calling fetch when canSend is false', async () => {
    const fetcher = vi.fn(async () => new Response('{}'))
    const guarded = boundedMatrixFetch(fetcher, { canSend: () => false })

    await expect(
      guarded('https://matrix.test/_matrix/client/v3/rooms/!room%3Atest/send/m.room.message/txn-off', { method: 'PUT' })
    ).rejects.toMatchObject({ name: 'AbortError' })
    await expect(
      guarded('https://matrix.test/_matrix/client/v3/rooms/!room%3Atest/redact/%24e1/txn-off', { method: 'PUT' })
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()

    // Non-send requests such as /sync are not blocked by canSend.
    await guarded('https://matrix.test/_matrix/client/v3/sync?timeout=30000')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('clamps dynamic per-URL sendTimeoutMs and fails fast with TimeoutError when remaining budget is exhausted', async () => {
    const fetcher = vi.fn(async () => new Response('{"event_id":"$ok"}'))
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')

    try {
      const guarded = boundedMatrixFetch(fetcher, {
        sendTimeoutMs: requestUrl => (requestUrl.pathname.endsWith('/txn-clamped') ? 1_900 : 0)
      })

      await guarded('https://matrix.test/_matrix/client/v3/rooms/!room%3Atest/send/m.room.message/txn-clamped', {
        method: 'PUT'
      })
      expect(timeoutSpy).toHaveBeenCalledWith(1_900)
      expect(fetcher).toHaveBeenCalledTimes(1)

      await expect(
        guarded('https://matrix.test/_matrix/client/v3/rooms/!room%3Atest/send/m.room.message/txn-expired', {
          method: 'PUT'
        })
      ).rejects.toMatchObject({ name: 'TimeoutError' })
      // Exhausted budget fails fast before invoking fetch.
      expect(fetcher).toHaveBeenCalledTimes(1)
    } finally {
      timeoutSpy.mockRestore()
    }
  })

  it.each([
    '/_matrix/client/v3/keys/query',
    '/_matrix/client/v3/sendToDevice/m.room_key/txn-1',
    '/_matrix/client/v3/room_keys/version',
    '/tenant/_matrix/client/v3/profile/%40alice%3Atest'
  ])('bounds non-/sync Matrix CS API calls with a 30s default timeout: %s', async path => {
    const abort = new AbortController()
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      expect(init?.signal).not.toBe(abort.signal)

      return new Response('{}')
    })
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')

    try {
      await boundedMatrixFetch(fetcher)(`https://matrix.test${path}`, { signal: abort.signal })
      expect(timeoutSpy).toHaveBeenCalledWith(30_000)
    } finally {
      timeoutSpy.mockRestore()
    }
  })

  it('does not clamp media uploads to the 30s default CS API timeout', async () => {
    const signal = new AbortController().signal
    const fetcher = vi.fn(async () => new Response('{"content_uri":"mxc://test/1"}'))
    const uploadUrl = 'https://matrix.test/_matrix/media/v3/upload?filename=a.bin'
    await boundedMatrixFetch(fetcher)(uploadUrl, { method: 'POST', signal })
    expect(fetcher).toHaveBeenCalledWith(uploadUrl, { method: 'POST', signal, redirect: 'error' })
  })
})
