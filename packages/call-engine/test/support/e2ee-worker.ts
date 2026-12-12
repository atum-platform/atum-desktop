/**
 * Test support: a Web `Worker`-shaped handle around livekit-client's real E2EE worker running in
 * a Node worker thread (e2ee-worker-host.mjs). livekit-client's own E2EEManager drives it exactly
 * as in a browser (init, enable, setKey); `encode`/`decode` push frames through its FrameCryptor
 * the way WebRTC's encoded-stream transform would.
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker as ThreadWorker } from 'node:worker_threads'

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const workerPath = path.join(path.dirname(require.resolve('livekit-client')), 'livekit-client.e2ee.worker.mjs')

export interface TestFrame {
  data: Uint8Array
  key?: boolean
  timestamp: number
  video?: boolean
}

export class NodeE2EEWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  /** Every error the worker reported, as livekit-client would surface it. */
  readonly errors: Array<{ message: string; participantIdentity?: string }> = []
  terminated = false
  private readonly eventListeners = new Map<string, Set<(event: unknown) => void>>()
  private seq = 0
  private readonly pending = new Map<number, (frames: Uint8Array[]) => void>()

  private constructor(private readonly thread: ThreadWorker) {
    thread.on('message', (message: { frames?: Uint8Array[]; from: string; id?: number; message?: { data?: { error?: { message: string }; participantIdentity?: string }; kind?: string } }) => {
      if (message.from === 'host' && message.id !== undefined) {
        this.pending.get(message.id)?.(message.frames ?? [])
        this.pending.delete(message.id)
      } else if (message.from === 'worker') {
        if (message.message?.kind === 'error') {
          this.errors.push({ message: message.message.data?.error?.message ?? '', participantIdentity: message.message.data?.participantIdentity })
        }

        this.dispatch('message', { data: message.message })
      }
    })
    // A crashed worker thread is the browser Worker's `error` event.
    thread.on('error', error => this.dispatch('error', { error, type: 'error' }))
  }

  /** Delivers to `onmessage`/`onerror` and to every added listener, as a browser Worker does. */
  dispatch(type: 'error' | 'message', event: unknown) {
    ;(type === 'message' ? this.onmessage : this.onerror)?.(event as { data: unknown })

    for (const listener of this.eventListeners.get(type) ?? []) {
      listener(event)
    }
  }

  listenerCount() {
    return [...this.eventListeners.values()].reduce((sum, set) => sum + set.size, 0)
  }

  static async start(): Promise<NodeE2EEWorker> {
    const thread = new ThreadWorker(path.join(here, 'e2ee-worker-host.mjs'), { workerData: { workerPath } })
    await new Promise((resolve, reject) => {
      thread.on('message', (message: { ready?: boolean }) => message.ready && resolve(undefined))
      thread.once('error', reject)
    })

    return new NodeE2EEWorker(thread)
  }

  /** The Web Worker contract livekit-client relies on. */
  postMessage(message: unknown) {
    if (!this.terminated) {
      this.thread.postMessage(message)
    }
  }

  terminate() {
    this.terminated = true
    void this.thread.terminate()

    // Frames still in the pipeline never come back from a terminated worker.
    for (const resolve of this.pending.values()) {
      resolve([])
    }

    this.pending.clear()
  }

  addEventListener(type: string, listener: (event: unknown) => void) {
    this.eventListeners.set(type, (this.eventListeners.get(type) ?? new Set()).add(listener))
  }

  removeEventListener(type: string, listener: (event: unknown) => void) {
    this.eventListeners.get(type)?.delete(listener)
  }

  /** Sends the worker a raw message (e.g. one that crashes it). */
  raw(message: unknown) {
    this.thread.postMessage(message)
  }

  private run(op: 'decode' | 'encode', participantIdentity: string, frames: TestFrame[], trackId: string, encrypted = true) {
    const id = ++this.seq

    return new Promise<Uint8Array[]>(resolve => {
      this.pending.set(id, resolve)
      this.thread.postMessage({ encrypted, frames, id, kind: '__frames', op, participantIdentity, trackId })
    })
  }

  encode(identity: string, frames: TestFrame[], trackId = `TX_${identity}_${++this.seq}`) {
    return this.run('encode', identity, frames, trackId)
  }

  decode(identity: string, frames: TestFrame[], trackId = `RX_${identity}_${++this.seq}`, encrypted = true) {
    return this.run('decode', identity, frames, trackId, encrypted)
  }

  /** Lets queued setKey/enable messages land before the next frames. */
  settle(ms = 40) {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  asWorker(): Worker {
    return this as unknown as Worker
  }
}

export const testFrames = (count: number, seed = 0): TestFrame[] =>
  Array.from({ length: count }, (_, i) => ({
    data: Uint8Array.from({ length: 64 }, (_, j) => (seed * 31 + i * 7 + j) & 0xff),
    key: i === 0,
    timestamp: 1000 + i * 3000 + seed,
    video: true
  }))

/** Pairs ciphertext with the frame metadata it was produced from, as an SFU would forward it. */
export const onWire = (wire: Uint8Array[], plain: TestFrame[]): TestFrame[] => wire.map((data, i) => ({ ...plain[i], data }))

export const sameBytes = (a: Uint8Array[], b: Uint8Array[]) =>
  a.length === b.length && a.every((x, i) => Buffer.from(x).equals(Buffer.from(b[i])))
