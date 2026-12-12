// Test support: runs livekit-client's own E2EE worker bundle (dist/livekit-client.e2ee.worker.mjs,
// unmodified) in a Node worker thread. Only browser plumbing is stood in for: the worker globals
// (`self`, `onmessage`, `postMessage`) and the encoded-frame streams WebRTC would hand the worker.
import { parentPort, workerData } from 'node:worker_threads'

globalThis.self = globalThis
globalThis.onmessage = null
globalThis.postMessage = message => {
  try {
    parentPort.postMessage({ from: 'worker', message })
  } catch {
    parentPort.postMessage({ from: 'worker', message: { kind: message?.kind } })
  }
}

await import(workerData.workerPath)

const toFrame = frame => {
  const encoded = {
    data: new Uint8Array(frame.data).buffer,
    getMetadata: () => ({ payloadType: 96, synchronizationSource: 4242 }),
    timestamp: frame.timestamp
  }
  if (frame.video) encoded.type = frame.key ? 'key' : 'delta'
  return encoded
}

parentPort.on('message', request => {
  if (request.kind !== '__frames') {
    globalThis.onmessage({ data: request })
    return
  }

  // One encode/decode pipeline per request: frames in, whatever the cryptor lets through out.
  const out = []
  let finish
  const done = new Promise(resolve => (finish = resolve))
  const readableStream = new ReadableStream({
    start(controller) {
      for (const frame of request.frames) controller.enqueue(toFrame(frame))
      controller.close()
    }
  })
  const writableStream = new WritableStream({
    close: () => finish(),
    write(frame) {
      out.push(new Uint8Array(frame.data).slice())
    }
  })
  globalThis.onmessage({
    data: {
      data: {
        codec: 'vp8',
        encrypted: request.encrypted,
        hasPacketTrailer: false,
        participantIdentity: request.participantIdentity,
        readableStream,
        trackId: request.trackId,
        writableStream
      },
      kind: request.op
    }
  })
  Promise.race([done, new Promise(resolve => setTimeout(resolve, 1500))]).then(() =>
    parentPort.postMessage({ frames: out, from: 'host', id: request.id })
  )
})

parentPort.postMessage({ from: 'host', ready: true })
