import { readFileSync } from 'node:fs'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createKeepAwake, type KeepAwakeType, type PowerSaveBlockerLike } from '../power-save'

import { matrixAppMenuTemplate } from './app-menu'
import { matrixAppMenuCopy } from './app-menu-copy'
import {
  approvedSfuOrigin,
  AssistantMicGate,
  bindMatrixMediaPermissions,
  callFramePermission,
  type CallHold,
  type CallKeyPort,
  type CallWindowContents,
  compiledSfuOrigins,
  MATRIX_CALL_WINDOW_IPC,
  MatrixCallWindowPolicy,
  type MatrixMediaPurpose,
  matrixMediaPurpose,
  type MatrixMediaSession,
  matrixWindowCsp,
  matrixWindowMediaPermission,
  RTC_DEV_SFU_ORIGINS,
  RTC_PRODUCTION_SFU_ORIGINS,
  RTC_PROOF_BUILD_MARKER,
  rtcDevOrProofBuild,
  sfuConnectSources
} from './call-permissions'
import { createMatrixQuitHandler } from './quit'
import type * as VoiceBinding from './voice-binding'
import { matrixVoiceFramePermission } from './voice-binding'

const voiceCalls = vi.hoisted(() => [] as unknown[])

vi.mock('./voice-binding', async importOriginal => {
  const actual = await importOriginal<typeof VoiceBinding>()

  return {
    ...actual,
    matrixVoiceFramePermission: (input: Parameters<typeof actual.matrixVoiceFramePermission>[0]) => {
      voiceCalls.push(input)

      return actual.matrixVoiceFramePermission(input)
    }
  }
})

const UI_URL = 'atum-matrix://ui/matrix.html'
const SDK_URL = 'atum-matrix://sdk/matrix-sdk.html'
const SERVER = 'https://chat.atumplatform.com'
/** A stand-in for the O1 production host: tests never depend on the (still empty) real list. */
const PROD = Object.freeze(['wss://atum-test.livekit.cloud'])
const ROOM = '!room:chat.atumplatform.com'

/** The exact header main.ts served before D4, for both windows. */
function shippedCsp(host: 'ui' | 'sdk', serverOrigin: string) {
  return `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: atum-look:; font-src 'self' data:; media-src ${host === 'ui' ? 'data: blob:' : "'none'"}; connect-src ${host === 'sdk' ? `'self' ${serverOrigin}` : "'none'"}; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-src 'none'`
}

const directive = (csp: string, name: string) =>
  csp
    .split('; ')
    .find(each => each.startsWith(`${name} `))
    ?.slice(name.length + 1)

class FakeBlocker implements PowerSaveBlockerLike {
  next = 1
  readonly live = new Map<number, KeepAwakeType>()
  starts = 0

  start(type: KeepAwakeType) {
    this.starts += 1
    const id = this.next++
    this.live.set(id, type)

    return id
  }

  stop(id: number) {
    this.live.delete(id)
  }

  isStarted(id: number) {
    return this.live.has(id)
  }
}

/** A port that records every property main touches: only `close` is allowed. */
function fakePort(name: string, touched: string[]) {
  const state = { closed: false, name }

  return {
    port: new Proxy(state, {
      get(target, key) {
        touched.push(`${name}.${String(key)}`)

        return key === 'close'
          ? () => {
              target.closed = true
            }
          : undefined
      }
    }) as unknown as CallKeyPort,
    state
  }
}

class FakeContents implements CallWindowContents {
  destroyed = false
  throwOnPost = false
  readonly posts: { channel: string; message: unknown; transfer?: CallKeyPort[] }[] = []

  isDestroyed() {
    return this.destroyed
  }

  postMessage(channel: string, message: unknown, transfer?: CallKeyPort[]) {
    if (this.throwOnPost) {
      throw new Error('gone')
    }

    this.posts.push({ channel, message, transfer })
  }
}

function harness(
  allowlist: readonly string[] = PROD,
  options: { autoReload?: boolean; assistantMicBusy?: () => boolean } = {}
) {
  const blocker = new FakeBlocker()
  const touched: string[] = []
  const channels: { port1: ReturnType<typeof fakePort>; port2: ReturnType<typeof fakePort> }[] = []
  const sdk = new FakeContents()
  const ui = new FakeContents()
  const windows: { sdk?: FakeContents; ui?: FakeContents } = { sdk, ui }
  const log = vi.fn()

  const policy = new MatrixCallWindowPolicy({
    allowlist,
    keepAwake: createKeepAwake(blocker, 'prevent-display-sleep'),
    createChannel: () => {
      const n = channels.length
      const pair = { port1: fakePort(`c${n}.port1`, touched), port2: fakePort(`c${n}.port2`, touched) }
      channels.push(pair)

      return { port1: pair.port1.port, port2: pair.port2.port }
    },
    sdk: () => windows.sdk,
    ui: () => windows.ui,
    assistantMicBusy: options.assistantMicBusy,
    log
  })

  /** What main does for a UI reload: readiness drops, the new document is served, then it loads. */
  const reloadUi = () => {
    policy.navigationStarted(ui, 'ui_reloaded')
    policy.uiDocumentServed(policy.uiConnectSources().join(' '))
    policy.documentLoaded(ui, 'ui')
  }

  // Both windows start loaded, as after startup, with calls off.
  policy.uiDocumentServed('')
  policy.documentLoaded(ui, 'ui')
  policy.documentLoaded(sdk, 'sdk')

  if (options.autoReload !== false) {
    // main.ts refreshUiCallCsp: a stale UI CSP reloads the UI window.
    const setEnabled = policy.setEnabled.bind(policy)

    policy.setEnabled = (enabled: boolean) => {
      const changed = setEnabled(enabled)

      if (policy.uiCspStale()) {
        reloadUi()
      }

      return changed
    }
  }

  return { policy, blocker, touched, channels, sdk, ui, windows, log, reloadUi }
}

/** A fake Electron session: captures both handlers and asks them exactly as Electron does. */
function fakeSession() {
  let request: Parameters<MatrixMediaSession['setPermissionRequestHandler']>[0] | undefined
  let check: Parameters<MatrixMediaSession['setPermissionCheckHandler']>[0] | undefined

  const session: MatrixMediaSession = {
    setPermissionRequestHandler: handler => (request = handler),
    setPermissionCheckHandler: handler => (check = handler)
  }

  const ask = (contents: unknown, media: MediaKind, isMainFrame = true, requestingUrl = UI_URL) => {
    const { permission, ...types } = MEDIA[media]
    const details = { isMainFrame, requestingUrl, ...types }
    let granted: boolean | undefined
    request!(contents, permission, value => (granted = value), details)
    const checked = check!(contents, permission, 'atum-matrix://ui', details)

    // Both Electron handlers always give the same answer.
    expect(checked).toBe(granted)

    return granted
  }

  return { session, ask }
}

/** Binds a fake session exactly as lockWindow binds the UI window's session. */
function boundUi(h: ReturnType<typeof harness>, state: { consent: boolean }) {
  const fake = fakeSession()
  bindMatrixMediaPermissions(fake.session, {
    uiUrl: UI_URL,
    trusted: contents => contents === h.ui,
    purpose: () => matrixMediaPurpose({ callActive: h.policy.callActive(), assistantConsent: state.consent })
  })

  return fake
}

describe('CSP matrix (T9)', () => {
  it('calls off: both windows serve the shipped header byte for byte', () => {
    for (const server of [SERVER, 'http://127.0.0.1:18008']) {
      expect(matrixWindowCsp('ui', server)).toBe(shippedCsp('ui', server))
      expect(matrixWindowCsp('ui', server, [])).toBe(shippedCsp('ui', server))
      expect(matrixWindowCsp('sdk', server)).toBe(shippedCsp('sdk', server))
    }

    expect(directive(matrixWindowCsp('ui', SERVER), 'connect-src')).toBe("'none'")
    const { policy } = harness()
    expect(policy.enabled()).toBe(false)
    expect(policy.uiConnectSources()).toEqual([])
  })

  it('calls on (production): the UI lists only the compiled origins and changes nothing else', () => {
    const { policy } = harness(compiledSfuOrigins(false).length > 0 ? compiledSfuOrigins(false) : PROD)
    policy.setEnabled(true)
    const sources = policy.uiConnectSources()
    const csp = matrixWindowCsp('ui', SERVER, sources)

    expect(sources.length).toBeGreaterThan(0)
    expect(directive(csp, 'connect-src')!.split(' ')).toEqual([...sources])
    expect(csp.replace(/connect-src [^;]+/u, "connect-src 'none'")).toBe(shippedCsp('ui', SERVER))

    for (const source of sources) {
      expect(source).not.toMatch(/\*|127\.0\.0\.1|localhost|\[::1\]/u)
      expect(source).toMatch(/^(wss|https):\/\/[^/*]+$/u)
    }
  })

  it('maps each SFU origin to itself and its HTTP(S) twin, nothing wider', () => {
    expect(sfuConnectSources(PROD)).toEqual(['wss://atum-test.livekit.cloud', 'https://atum-test.livekit.cloud'])
    expect(sfuConnectSources(RTC_DEV_SFU_ORIGINS)).toEqual(['ws://127.0.0.1:7880', 'http://127.0.0.1:7880'])
  })

  it('compiles exact wss origins for production, never a wildcard or a local SFU', () => {
    for (const origin of RTC_PRODUCTION_SFU_ORIGINS) {
      expect(new URL(origin).origin).toBe(origin)
      expect(origin.startsWith('wss://')).toBe(true)
      expect(origin).not.toMatch(/\*|127\.0\.0\.1|localhost|\[::1\]/u)
    }

    expect(compiledSfuOrigins(false)).toEqual(RTC_PRODUCTION_SFU_ORIGINS)
    expect(compiledSfuOrigins(false)).not.toEqual(expect.arrayContaining([...RTC_DEV_SFU_ORIGINS]))
    expect(Object.isFrozen(RTC_PRODUCTION_SFU_ORIGINS)).toBe(true)
  })

  it('with no production origin compiled yet, an eligible production session still keeps connect-src none', () => {
    const { policy } = harness(compiledSfuOrigins(false))

    if (RTC_PRODUCTION_SFU_ORIGINS.length === 0) {
      expect(policy.setEnabled(true)).toBe(false)
      expect(policy.enabled()).toBe(false)
      expect(policy.uiConnectSources()).toEqual([])
    }
  })

  it('calls on (dev/proof): the local SFU is listed only when the dev/proof build flag holds', () => {
    const dev = harness(compiledSfuOrigins(true))
    dev.policy.setEnabled(true)
    expect(dev.policy.uiConnectSources()).toEqual(
      expect.arrayContaining(['ws://127.0.0.1:7880', 'http://127.0.0.1:7880'])
    )

    const prod = harness(compiledSfuOrigins(false))
    prod.policy.setEnabled(true)
    expect(prod.policy.uiConnectSources()).not.toContain('ws://127.0.0.1:7880')
  })

  it.each([
    [{ isPackaged: false, proofMarker: false, proofFlag: undefined, server: SERVER }, true],
    [{ isPackaged: true, proofMarker: true, proofFlag: '1', server: 'http://127.0.0.1:18008' }, true],
    [{ isPackaged: true, proofMarker: true, proofFlag: '1', server: 'http://localhost:8008' }, true],
    // A release package carries no build-time marker: the run-time flag and a loopback server are not enough.
    [{ isPackaged: true, proofMarker: false, proofFlag: '1', server: 'http://127.0.0.1:18008' }, false],
    [{ isPackaged: true, proofMarker: false, proofFlag: '1', server: 'http://localhost:8008' }, false],
    [{ isPackaged: true, proofMarker: true, proofFlag: '1', server: SERVER }, false],
    [{ isPackaged: true, proofMarker: true, proofFlag: undefined, server: 'http://127.0.0.1:18008' }, false],
    [{ isPackaged: true, proofMarker: true, proofFlag: 'true', server: 'http://127.0.0.1:18008' }, false],
    [{ isPackaged: true, proofMarker: true, proofFlag: '1', server: 'http://127.0.0.1.evil.example' }, false],
    [{ isPackaged: true, proofMarker: true, proofFlag: '1', server: 'not a url' }, false]
  ])('dev/proof build %j → %s', (input, expected) => {
    expect(rtcDevOrProofBuild(input)).toBe(expected)
  })

  it('a packaged app without the proof marker refuses the loopback SFU even with the flag and a loopback homeserver', () => {
    const allowlist = compiledSfuOrigins(
      rtcDevOrProofBuild({ isPackaged: true, proofMarker: false, proofFlag: '1', server: 'http://127.0.0.1:18008' })
    )

    const { policy } = harness(allowlist)
    policy.setEnabled(true)

    expect(allowlist).not.toContain('ws://127.0.0.1:7880')
    expect(policy.uiConnectSources()).not.toContain('ws://127.0.0.1:7880')
    expect(approvedSfuOrigin('ws://127.0.0.1:7880/rtc', allowlist)).toBeUndefined()
  })

  it('only a proof build writes the marker; the release builder excludes it and the ship audit refuses it', () => {
    const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
    const build = read('scripts/build-matrix-candidate.mjs')
    const guarded = build.slice(build.indexOf("if (process.env.ATUM_RTC_PROOF_BUILD === '1') {"))

    expect(guarded.length).toBeLessThan(build.length)
    expect(guarded.slice(0, 200)).toContain(`'${RTC_PROOF_BUILD_MARKER}'`)
    expect(build.split(`'${RTC_PROOF_BUILD_MARKER}'`)).toHaveLength(2)
    expect((JSON.parse(read('matrix-release-builder.json')) as { files: string[] }).files).toContain(
      `!${RTC_PROOF_BUILD_MARKER}`
    )
    expect(read('scripts/audit-matrix-ship-artifact.mjs')).toContain(
      `RTC_PROOF_BUILD_MARKER_FILE = '${RTC_PROOF_BUILD_MARKER}'`
    )
  })

  it.each([
    ['wss://atum-test.livekit.cloud', 'wss://atum-test.livekit.cloud'],
    ['wss://atum-test.livekit.cloud/rtc?access_token=x', 'wss://atum-test.livekit.cloud'],
    ['wss://atum-test.livekit.cloud:443', 'wss://atum-test.livekit.cloud'],
    ['wss://other.livekit.cloud', undefined],
    ['wss://evil.atum-test.livekit.cloud', undefined],
    ['wss://atum-test.livekit.cloud.evil.example', undefined],
    ['wss://atum-test.livekit.cloud:7443', undefined],
    ['ws://atum-test.livekit.cloud', undefined],
    ['https://atum-test.livekit.cloud', undefined],
    // Userinfo is built at runtime so the source carries no address-shaped literal.
    [['wss://user:pass', 'atum-test.livekit.cloud'].join('@'), undefined],
    ['wss://*.livekit.cloud', undefined],
    ['', undefined],
    [42, undefined],
    [`wss://atum-test.livekit.cloud/${'a'.repeat(2048)}`, undefined]
  ])('approves a transport only by exact origin: %s', (url, expected) => {
    expect(approvedSfuOrigin(url, PROD)).toBe(expected)
  })

  it('an unapproved homeserver transport turns calls off and the UI back to none', () => {
    const { policy, blocker, sdk } = harness()
    policy.setEnabled(true)
    expect(policy.admitTransport('wss://atum-test.livekit.cloud')).toBe(true)
    expect(policy.begin(ROOM)).toBe(true)

    expect(policy.admitTransport('wss://attacker.livekit.cloud')).toBe(false)
    expect(policy.enabled()).toBe(false)
    expect(policy.callActive()).toBe(false)
    expect(policy.uiConnectSources()).toEqual([])
    expect(blocker.live.size).toBe(0)
    expect(sdk.posts.at(-1)).toEqual({
      channel: MATRIX_CALL_WINDOW_IPC.ended,
      message: { roomId: ROOM, reason: 'transport_refused' },
      transfer: undefined
    })
  })

  it('the SDK window CSP is byte-identical with calls on and off', () => {
    const { policy } = harness(compiledSfuOrigins(true))
    const sdkCsp = (sources: readonly string[]) => matrixWindowCsp('sdk', SERVER, sources)
    const off = sdkCsp([])

    policy.setEnabled(true)
    expect(sdkCsp([])).toBe(off)
    // Even handed the call sources, the SDK window ignores them.
    expect(sdkCsp(policy.uiConnectSources())).toBe(off)
    expect(off).toBe(shippedCsp('sdk', SERVER))
  })
})

type WindowKind = 'uiMainFrame' | 'uiSubframe' | 'sdkWindow' | 'otherWindow'
type MediaKind = 'audio' | 'video' | 'audio+video' | 'other'

const WINDOWS: Record<WindowKind, { host: 'ui' | 'sdk'; isUi: boolean; isMainFrame: boolean; requestingUrl: string }> =
  {
    uiMainFrame: { host: 'ui', isUi: true, isMainFrame: true, requestingUrl: UI_URL },
    uiSubframe: { host: 'ui', isUi: true, isMainFrame: false, requestingUrl: 'atum-matrix://ui/frame.html' },
    sdkWindow: { host: 'sdk', isUi: false, isMainFrame: true, requestingUrl: SDK_URL },
    otherWindow: { host: 'ui', isUi: false, isMainFrame: true, requestingUrl: 'https://work.example/' }
  }

const MEDIA: Record<MediaKind, { permission: string; mediaTypes?: string[]; mediaType?: string }> = {
  audio: { permission: 'media', mediaTypes: ['audio'] },
  video: { permission: 'media', mediaTypes: ['video'] },
  'audio+video': { permission: 'media', mediaTypes: ['audio', 'video'] },
  other: { permission: 'media', mediaType: 'unknown' }
}

/** Exactly what lockWindow computes for one request: one purpose for the UI window, none elsewhere. */
function decide(policy: MatrixCallWindowPolicy, kind: WindowKind, media: MediaKind, consent: boolean) {
  const window = WINDOWS[kind]
  const { permission, ...types } = MEDIA[media]

  return matrixWindowMediaPermission({
    trustedContents: window.host === 'ui' && window.isUi,
    purpose:
      window.host === 'ui'
        ? matrixMediaPurpose({ callActive: policy.callActive(), assistantConsent: consent })
        : 'none',
    permission,
    uiUrl: UI_URL,
    details: { isMainFrame: window.isMainFrame, requestingUrl: window.requestingUrl, ...types }
  })
}

describe('permission truth table (T9, 128 inputs)', () => {
  const combos = (Object.keys(WINDOWS) as WindowKind[]).flatMap(window =>
    (Object.keys(MEDIA) as MediaKind[]).flatMap(media =>
      [true, false].flatMap(callActive =>
        [true, false].flatMap(assistantConsent =>
          [true, false].map(callsEnabled => ({ window, media, callActive, assistantConsent, callsEnabled }))
        )
      )
    )
  )

  beforeEach(() => {
    voiceCalls.length = 0
  })

  it('covers every combination exactly once', () => {
    expect(combos).toHaveLength(128)
    expect(new Set(combos.map(each => JSON.stringify(each))).size).toBe(128)
  })

  it.each(combos)('%j', ({ window, media, callActive, assistantConsent, callsEnabled }) => {
    const { policy } = harness()
    policy.setEnabled(callsEnabled)

    if (callActive) {
      policy.begin(ROOM)
    }

    const live = callsEnabled && callActive
    const purpose: MatrixMediaPurpose = live ? 'call' : assistantConsent ? 'assistant' : 'none'

    const expected =
      window === 'uiMainFrame' &&
      (purpose === 'call' ? media !== 'other' : purpose === 'assistant' && media === 'audio')

    expect(policy.callActive()).toBe(live)
    expect(decide(policy, window, media, assistantConsent)).toBe(expected)

    if (window === 'sdkWindow') {
      expect(decide(policy, window, media, assistantConsent)).toBe(false)
    }

    if (purpose === 'call') {
      // During a call the assistant rule is never consulted, so assistant consent cannot apply.
      expect(voiceCalls).toEqual([])
    }

    // When the assistant rule runs, it sees exactly the pre-D4 inputs and never any call state.
    for (const seen of voiceCalls) {
      expect(seen).not.toHaveProperty('callActive')
      expect(seen).not.toHaveProperty('purpose')
      expect((seen as { currentConsent: boolean }).currentConsent).toBe(true)
    }
  })

  it('one purpose at a time: an active call wins, then assistant consent, else nothing', () => {
    expect(matrixMediaPurpose({ callActive: true, assistantConsent: true })).toBe('call')
    expect(matrixMediaPurpose({ callActive: true, assistantConsent: false })).toBe('call')
    expect(matrixMediaPurpose({ callActive: false, assistantConsent: true })).toBe('assistant')
    expect(matrixMediaPurpose({ callActive: false, assistantConsent: false })).toBe('none')
  })

  it("'none' denies every media request, 'assistant' never grants video, 'call' needs the UI main frame", () => {
    const details = { isMainFrame: true, requestingUrl: UI_URL }

    const ask = (purpose: MatrixMediaPurpose, permission: string, mediaTypes: string[]) =>
      matrixWindowMediaPermission({
        trustedContents: true,
        purpose,
        permission,
        uiUrl: UI_URL,
        details: { ...details, mediaTypes }
      })

    for (const types of [['audio'], ['video'], ['audio', 'video']]) {
      expect(ask('none', 'media', types)).toBe(false)
    }

    expect(ask('assistant', 'media', ['audio'])).toBe(true)
    expect(ask('assistant', 'audioCapture', ['audio'])).toBe(true)
    expect(ask('assistant', 'media', ['video'])).toBe(false)
    expect(ask('assistant', 'media', ['audio', 'video'])).toBe(false)
    expect(ask('call', 'media', ['audio', 'video'])).toBe(true)
    // The assistant's own audioCapture path is not a call permission.
    expect(ask('call', 'audioCapture', ['audio'])).toBe(false)
    expect(
      callFramePermission({
        trustedContents: true,
        callActive: false,
        permission: 'media',
        uiUrl: UI_URL,
        details: { ...details, mediaTypes: ['audio'] }
      })
    ).toBe(false)
  })

  it.each(['notifications', 'display-capture', 'geolocation', 'clipboard-read', 'openExternal'])(
    'never grants %s, even to the UI main frame in an active call',
    permission => {
      expect(
        matrixWindowMediaPermission({
          trustedContents: true,
          purpose: 'call',
          permission,
          uiUrl: UI_URL,
          details: { isMainFrame: true, requestingUrl: UI_URL, mediaTypes: ['audio'] }
        })
      ).toBe(false)
    }
  )

  it.each([
    [{ mediaType: 'audio' }, true],
    [{ mediaType: 'video' }, true],
    [{ mediaType: 'unknown' }, false],
    [{ mediaTypes: [] as string[] }, false],
    [{}, false]
  ])('check-handler form %j during a call → %s', (types, expected) => {
    expect(
      callFramePermission({
        trustedContents: true,
        callActive: true,
        permission: 'media',
        uiUrl: UI_URL,
        details: { isMainFrame: true, requestingUrl: UI_URL, ...types }
      })
    ).toBe(expected)
  })
})

describe('purpose exclusion through the real Electron permission handlers (R10)', () => {
  const ALL_MEDIA = Object.keys(MEDIA) as MediaKind[]

  it('(a) an active call never stands in for assistant consent, and leaves none behind', () => {
    const h = harness()
    const state = { consent: false }
    const ui = boundUi(h, state)
    h.policy.setEnabled(true)
    voiceCalls.length = 0

    expect(h.policy.begin(ROOM)).toBe(true)
    // The call's own media is granted, and the assistant rule is never asked during the call.
    expect(ui.ask(h.ui, 'audio')).toBe(true)
    expect(ui.ask(h.ui, 'audio+video')).toBe(true)
    expect(voiceCalls).toEqual([])

    h.policy.end('hangup')

    // The call grant is gone and was never assistant consent: an assistant capture is refused.
    for (const media of ALL_MEDIA) {
      expect(ui.ask(h.ui, media)).toBe(false)
    }
  })

  it('(b) assistant consent never grants call media, with calls on or off, and yields to a call', () => {
    for (const callsEnabled of [true, false]) {
      const h = harness()
      const state = { consent: true }
      const ui = boundUi(h, state)
      h.policy.setEnabled(callsEnabled)

      expect(ui.ask(h.ui, 'video')).toBe(false)
      expect(ui.ask(h.ui, 'audio+video')).toBe(false)
      expect(ui.ask(h.ui, 'audio')).toBe(true)

      if (callsEnabled) {
        // A call begins (main clears assistant consent then): the purpose becomes the call's alone.
        expect(h.policy.begin(ROOM)).toBe(true)
        state.consent = false
        voiceCalls.length = 0
        expect(ui.ask(h.ui, 'audio+video')).toBe(true)
        expect(voiceCalls).toEqual([])
        h.policy.end('hangup')
        expect(ui.ask(h.ui, 'audio')).toBe(false)
      }
    }
  })

  it('(c) with no call active, assistant microphone answers are unchanged with calls on and off', () => {
    for (const callsEnabled of [true, false]) {
      for (const consent of [true, false]) {
        const h = harness()
        const ui = boundUi(h, { consent })
        h.policy.setEnabled(callsEnabled)

        for (const kind of Object.keys(WINDOWS) as WindowKind[]) {
          const window = WINDOWS[kind]
          const contents = window.isUi ? h.ui : new FakeContents()

          for (const media of ALL_MEDIA) {
            const { permission, ...types } = MEDIA[media]

            const shipped = matrixVoiceFramePermission({
              trustedContents: window.isUi,
              currentConsent: consent,
              permission,
              uiUrl: UI_URL,
              details: { isMainFrame: window.isMainFrame, requestingUrl: window.requestingUrl, ...types }
            })

            expect(ui.ask(contents, media, window.isMainFrame, window.requestingUrl)).toBe(shipped)
          }
        }
      }
    }
  })

  it('the SDK window session grants nothing in any state', () => {
    const h = harness()
    const sdk = fakeSession()
    bindMatrixMediaPermissions(sdk.session, { uiUrl: UI_URL, trusted: () => false, purpose: () => 'none' })
    h.policy.setEnabled(true)
    h.policy.begin(ROOM)

    for (const media of Object.keys(MEDIA) as MediaKind[]) {
      expect(sdk.ask(h.sdk, media, true, SDK_URL)).toBe(false)
    }
  })
})

describe("call admission follows both windows' main documents", () => {
  it('refuses while a UI reload is pending and between its response headers and commit', () => {
    const h = harness(PROD, { autoReload: false })
    h.policy.setEnabled(true)

    // The committed UI document still carries connect-src 'none'.
    expect(h.policy.uiCspStale()).toBe(true)
    expect(h.policy.begin(ROOM)).toBe(false)

    h.policy.navigationStarted(h.ui, 'ui_reloaded')
    expect(h.policy.begin(ROOM)).toBe(false)

    h.policy.uiDocumentServed(h.policy.uiConnectSources().join(' '))
    expect(h.policy.uiCspStale()).toBe(false)
    expect(h.policy.begin(ROOM)).toBe(false)

    h.policy.documentLoaded(h.ui, 'ui')
    expect(h.policy.begin(ROOM)).toBe(true)
  })

  it('refuses while an SDK reload is pending, and for a replacement SDK window not yet loaded', () => {
    const h = harness()
    h.policy.setEnabled(true)

    h.policy.navigationStarted(h.sdk, 'sdk_reloaded')
    expect(h.policy.begin(ROOM)).toBe(false)
    h.policy.documentLoaded(h.sdk, 'sdk')
    expect(h.policy.begin(ROOM)).toBe(true)
    h.policy.end('hangup')

    const replacement = new FakeContents()
    h.windows.sdk = replacement
    expect(h.policy.begin(ROOM)).toBe(false)
    h.policy.documentLoaded(replacement, 'sdk')
    expect(h.policy.begin(ROOM)).toBe(true)
  })

  it('a failed UI load commits nothing it was served, and the next load commits its own CSP', () => {
    const h = harness(PROD, { autoReload: false })
    h.policy.setEnabled(true)
    h.policy.navigationStarted(h.ui, 'ui_reloaded')
    h.policy.uiDocumentServed(h.policy.uiConnectSources().join(' '))
    h.policy.navigationFailed(h.ui, 'ui_reloaded')
    // A late finish for the failed load commits nothing.
    h.policy.documentLoaded(h.ui, 'ui')
    expect(h.policy.begin(ROOM)).toBe(false)

    h.policy.navigationStarted(h.ui, 'ui_reloaded')
    h.policy.uiDocumentServed(h.policy.uiConnectSources().join(' '))
    h.policy.documentLoaded(h.ui, 'ui')
    expect(h.policy.begin(ROOM)).toBe(true)
  })

  it('a response for an older UI navigation can neither commit nor overwrite the current one', () => {
    const h = harness(PROD, { autoReload: false })
    h.policy.navigationStarted(h.ui, 'ui_reloaded')
    // Request A starts while calls are off, and is superseded before its response is recorded.
    const older = h.policy.uiNavigation()
    h.policy.setEnabled(true)
    h.policy.navigationStarted(h.ui, 'ui_reloaded')
    const current = h.policy.uiNavigation()
    h.policy.uiDocumentServed(h.policy.uiConnectSources().join(' '), current)
    // A's stale 'none' arrives late (a redirected or aborted load).
    h.policy.uiDocumentServed('', older)
    expect(h.policy.uiCspStale()).toBe(false)
    h.policy.documentLoaded(h.ui, 'ui')
    expect(h.policy.begin(ROOM)).toBe(true)

    // And a stale response alone, with no current one, commits nothing.
    const fresh = harness(PROD, { autoReload: false })
    fresh.policy.setEnabled(true)
    const stale = fresh.policy.uiNavigation()
    fresh.policy.navigationStarted(fresh.ui, 'ui_reloaded')
    fresh.policy.uiDocumentServed(fresh.policy.uiConnectSources().join(' '), stale)
    fresh.policy.documentLoaded(fresh.ui, 'ui')
    expect(fresh.policy.begin(ROOM)).toBe(false)
  })

  it('refuses a UI document that committed a CSP other than the one calls need', () => {
    const h = harness(PROD, { autoReload: false })
    h.policy.setEnabled(true)
    h.policy.navigationStarted(h.ui, 'ui_reloaded')
    h.policy.uiDocumentServed('')
    h.policy.documentLoaded(h.ui, 'ui')

    expect(h.policy.begin(ROOM)).toBe(false)
  })

  it.each([
    ['UI', 'ui_reloaded'],
    ['SDK', 'sdk_reloaded']
  ] as const)('a %s main-frame navigation ends the call synchronously and closes admission', (which, reason) => {
    const h = harness()
    h.policy.setEnabled(true)
    h.policy.begin(ROOM)
    h.policy.navigationStarted(which === 'UI' ? h.ui : h.sdk, reason)

    expect(h.policy.callActive()).toBe(false)
    expect(h.blocker.live.size).toBe(0)
    expect(h.channels[0].port1.state.closed && h.channels[0].port2.state.closed).toBe(true)
    expect(h.policy.begin(ROOM)).toBe(false)
  })
})

describe('hide, sign-out and quit close admission synchronously', () => {
  it.each([
    ['hidden', 'ui_hidden'],
    ['signing_out', 'sign_out'],
    ['quitting', 'quit']
  ] as [CallHold, string][])('%s: blocker, ports and grant are gone before anything else runs', (hold, reason) => {
    const h = harness()
    const ui = boundUi(h, { consent: false })
    h.policy.setEnabled(true)
    h.policy.begin(ROOM)
    h.policy.hold(hold)

    // Synchronously, in the same tick: nothing awaited.
    expect(h.blocker.live.size).toBe(0)
    expect(h.channels[0].port1.state.closed && h.channels[0].port2.state.closed).toBe(true)
    expect(ui.ask(h.ui, 'video')).toBe(false)
    expect(ui.ask(h.ui, 'audio')).toBe(false)
    expect(h.ui.posts.at(-1)).toEqual({
      channel: MATRIX_CALL_WINDOW_IPC.ended,
      message: { roomId: ROOM, reason },
      transfer: undefined
    })
    expect(h.policy.begin(ROOM)).toBe(false)
    expect(h.blocker.starts).toBe(1)

    h.policy.releaseHold(hold)
    expect(h.policy.begin(ROOM)).toBe(true)
  })

  it('a hold with no call active still refuses admission until it lifts', () => {
    const h = harness()
    h.policy.setEnabled(true)
    h.policy.hold('hidden')
    h.policy.hold('quitting')
    expect(h.policy.begin(ROOM)).toBe(false)
    h.policy.releaseHold('hidden')
    expect(h.policy.begin(ROOM)).toBe(false)
    expect(h.blocker.starts).toBe(0)
  })

  it('the macOS Hide menu item runs main first (⌘H), and keeps the native role without a hide action', () => {
    const hide = vi.fn()
    const base = { packaged: true, updates: false, checkForUpdates: vi.fn(), website: vi.fn() }

    const item = (hideAction?: () => void) =>
      (
        matrixAppMenuTemplate(matrixAppMenuCopy('en'), { ...base, hide: hideAction })[0]!.submenu as {
          id?: string
          role?: string
          accelerator?: string
          click?: () => void
        }[]
      ).find(each => each.id === 'hide' || each.role === 'hide')!

    const wired = item(hide)
    expect(wired.role).toBeUndefined()
    expect(wired.accelerator).toBe('Command+H')
    wired.click!()
    expect(hide).toHaveBeenCalledTimes(1)
    expect(item().role).toBe('hide')
  })
})

describe('assistant microphone vs call start (R10)', () => {
  const MAX = 130_000

  const ROOM_A = '!a:test'
  const ROOM_B = '!b:test'

  function gated() {
    let now = 1_000
    const gate = new AssistantMicGate(MAX, () => now)
    const consent: { current: boolean; room?: string } = { current: false }
    const h = harness(PROD, { assistantMicBusy: () => gate.busy() })
    h.policy.setEnabled(true)

    // What main's microphone IPC does (main.ts MATRIX_VOICE_IPC.microphone).
    const microphone = (mode?: 'release', roomId = ROOM_A) => {
      if (mode === 'release') {
        gate.release(roomId)

        if (consent.room === roomId && !gate.held(roomId)) {
          consent.current = false
        }

        return { done: () => undefined, grant: () => false }
      }

      consent.current = false

      if (h.policy.callActive()) {
        return { done: () => undefined, grant: () => false, refused: true }
      }

      const done = gate.request()

      return {
        done,
        grant: () => {
          if (h.policy.callActive()) {
            done()

            return false
          }

          consent.current = true
          consent.room = roomId
          gate.granted(roomId)
          done()

          return true
        }
      }
    }

    return { gate, consent, h, microphone, advance: (ms: number) => (now += ms) }
  }

  it('(a) refuses to start a call while an assistant consent request is in flight', () => {
    const g = gated()
    const pending = g.microphone()

    expect(g.h.policy.start(ROOM)).toBe('assistant_mic_active')
    pending.done()
    expect(g.h.policy.start(ROOM)).toBe('started')
  })

  it('(b) refuses to start a call while a granted assistant capture is held', () => {
    const g = gated()
    expect(g.microphone().grant()).toBe(true)

    expect(g.h.policy.start(ROOM)).toBe('assistant_mic_active')
    expect(g.h.blocker.starts).toBe(0)
    expect(g.h.channels).toHaveLength(0)
  })

  it('(c) once the capture is released, a call starts cleanly', () => {
    const g = gated()
    g.microphone().grant()
    g.microphone('release')

    expect(g.consent.current).toBe(false)
    expect(g.h.policy.start(ROOM)).toBe('started')
  })

  it('(c) overlapping captures: one release keeps the other held until it is released too', () => {
    const g = gated()
    g.microphone().grant()
    g.microphone().grant()
    g.microphone('release')
    expect(g.h.policy.start(ROOM)).toBe('assistant_mic_active')
    g.microphone('release')
    expect(g.h.policy.start(ROOM)).toBe('started')
  })

  it('(R3 a) a held capture keeps calls out even after its consent goes stale (e.g. an operation starts)', () => {
    const g = gated()
    g.microphone().grant()
    // anyOperation() makes the consent stale: no new assistant access, but the tracks may still be live.
    g.consent.current = false
    expect(g.h.policy.start(ROOM)).toBe('assistant_mic_active')
    g.microphone('release')
    expect(g.h.policy.start(ROOM)).toBe('started')
  })

  it('(R3 b, c) a release only frees a capture held for its own room', () => {
    const g = gated()
    g.microphone(undefined, ROOM_A).grant()

    g.microphone('release', ROOM_B)
    expect(g.gate.held(ROOM_A)).toBe(true)
    expect(g.consent.current).toBe(true)
    expect(g.h.policy.start(ROOM)).toBe('assistant_mic_active')

    g.microphone('release', ROOM_A)
    expect(g.gate.held(ROOM_A)).toBe(false)
    expect(g.consent.current).toBe(false)
    expect(g.h.policy.start(ROOM)).toBe('started')
  })

  it('a release for a room other than the consented one leaves that consent in place', () => {
    const g = gated()
    g.microphone(undefined, ROOM_A).grant()
    g.microphone(undefined, ROOM_B).grant()
    g.microphone('release', ROOM_A)

    expect(g.consent).toMatchObject({ current: true, room: ROOM_B })
    expect(g.h.policy.start(ROOM)).toBe('assistant_mic_active')
    g.microphone('release', ROOM_B)
    expect(g.h.policy.start(ROOM)).toBe('started')
  })

  it('a missed release is bounded: the longest recording, or a reset (UI reload or sign-out)', () => {
    const timed = gated()
    timed.microphone().grant()
    timed.advance(MAX - 1)
    expect(timed.h.policy.start(ROOM)).toBe('assistant_mic_active')
    timed.advance(1)
    expect(timed.h.policy.start(ROOM)).toBe('started')

    const reloaded = gated()
    const pending = reloaded.microphone()
    reloaded.gate.reset()
    expect(reloaded.h.policy.start(ROOM)).toBe('started')
    // A request that settles after the reset cannot drive the count below zero.
    pending.done()
    reloaded.h.policy.end('hangup')
    // So the next request in flight still blocks a call.
    const next = reloaded.microphone()
    expect(reloaded.h.policy.start(ROOM)).toBe('assistant_mic_active')
    next.done()
    expect(reloaded.h.policy.start(ROOM)).toBe('started')
  })

  it('(d) during a call the assistant microphone refuses, and neither handler grants assistant audio', () => {
    const g = gated()

    const ui = boundUi(g.h, {
      get consent() {
        return g.consent.current
      }
    })

    expect(g.h.policy.start(ROOM)).toBe('started')

    const attempt = g.microphone()
    expect(attempt.refused).toBe(true)
    expect(g.consent.current).toBe(false)

    // An in-flight request blocks the call; once it settles the call starts, and a new request is refused.
    g.h.policy.end('hangup')
    const inflight = g.microphone()
    expect(g.h.policy.start(ROOM)).toBe('assistant_mic_active')
    g.consent.current = false
    inflight.done()
    expect(g.h.policy.start(ROOM)).toBe('started')
    const late = g.microphone()
    expect(late.refused).toBe(true)

    // Only the call purpose answers; when the call ends nothing remains for the assistant.
    voiceCalls.length = 0
    expect(ui.ask(g.h.ui, 'audio')).toBe(true)
    expect(voiceCalls).toEqual([])
    g.h.policy.end('hangup')
    expect(ui.ask(g.h.ui, 'audio')).toBe(false)
  })

  it('reports why a start was refused', () => {
    const h = harness()
    expect(h.policy.start(ROOM)).toBe('calls_off')
    h.policy.setEnabled(true)
    expect(h.policy.start('room')).toBe('invalid_room')
    h.policy.hold('hidden')
    expect(h.policy.start(ROOM)).toBe('held')
    h.policy.releaseHold('hidden')
    h.policy.navigationStarted(h.sdk, 'sdk_reloaded')
    expect(h.policy.start(ROOM)).toBe('not_ready')
    h.policy.documentLoaded(h.sdk, 'sdk')
    h.ui.throwOnPost = true
    expect(h.policy.start(ROOM)).toBe('relay_failed')
  })
})

describe('a quit that fails to prepare releases the quit hold', () => {
  /** main.ts wiring: hold at before-quit entry, release only when the app stays open for a retry. */
  function quitting(prepare: () => Promise<void>) {
    const h = harness()
    h.policy.setEnabled(true)
    h.policy.begin(ROOM)
    const quit = vi.fn()
    let disposition: string | undefined

    const handler = createMatrixQuitHandler(
      async () => {
        h.policy.hold('quitting')
      },
      quit,
      success => {
        if (!success) {
          h.policy.releaseHold('quitting')
          disposition = 'retry'

          return 'retry'
        }

        disposition = 'quit'

        return 'quit'
      },
      { prepare }
    )

    const beforeQuit = () => {
      h.policy.hold('quitting')
      handler({ preventDefault: vi.fn() })
    }

    return { h, quit, beforeQuit, disposition: () => disposition }
  }

  it('tears the call down at before-quit, then admits calls again when preparation fails', async () => {
    const q = quitting(async () => {
      throw new Error('Local work started during restart preparation.')
    })

    q.beforeQuit()

    // Synchronous: before preparation settles.
    expect(q.h.policy.callActive()).toBe(false)
    expect(q.h.blocker.live.size).toBe(0)
    expect(q.h.policy.start(ROOM)).toBe('held')

    await vi.waitFor(() => expect(q.disposition()).toBe('retry'))
    expect(q.quit).not.toHaveBeenCalled()
    expect(q.h.policy.start(ROOM)).toBe('started')
  })

  it('keeps admission closed when the quit goes ahead', async () => {
    const q = quitting(async () => undefined)
    q.beforeQuit()

    await vi.waitFor(() => expect(q.quit).toHaveBeenCalledOnce())
    expect(q.disposition()).toBe('quit')
    expect(q.h.policy.start(ROOM)).toBe('held')
  })
})

describe('power-save blocker and key channel lifecycle', () => {
  it('starts one display-sleep blocker per call, idempotent for a duplicate start', () => {
    const { policy, blocker, channels } = harness()
    policy.setEnabled(true)

    expect(policy.begin(ROOM)).toBe(true)
    expect(policy.begin(ROOM)).toBe(true)
    expect(blocker.starts).toBe(1)
    expect([...blocker.live.values()]).toEqual(['prevent-display-sleep'])
    expect(channels).toHaveLength(1)
    expect(policy.callActive()).toBe(true)
    expect(policy.activeRoom()).toBe(ROOM)
  })

  it('relays port1 to the SDK window and port2 to the UI window, and never touches either port', () => {
    const { policy, sdk, ui, channels, touched } = harness()
    policy.setEnabled(true)
    policy.begin(ROOM)
    // Snapshot before any assertion: vitest's own deep-equality walks the ports.
    const touchedByMain = [...touched]

    expect(sdk.posts).toEqual([
      { channel: MATRIX_CALL_WINDOW_IPC.keyPort, message: { roomId: ROOM }, transfer: [channels[0].port1.port] }
    ])
    expect(ui.posts).toEqual([
      { channel: MATRIX_CALL_WINDOW_IPC.keyPort, message: { roomId: ROOM }, transfer: [channels[0].port2.port] }
    ])
    // Main never listens, starts or posts on a port: no on/start/postMessage access at all.
    expect(touchedByMain).toEqual([])
  })

  it.each([
    ['hangup', (h: ReturnType<typeof harness>) => h.policy.end('hangup')],
    ['sign-out', (h: ReturnType<typeof harness>) => (h.policy.end('sign_out'), h.policy.setEnabled(false))],
    ['calls off', (h: ReturnType<typeof harness>) => h.policy.setEnabled(false)],
    ['UI window close', (h: ReturnType<typeof harness>) => h.policy.release(h.ui, 'ui_closed')],
    ['SDK window close', (h: ReturnType<typeof harness>) => h.policy.release(h.sdk, 'sdk_closed')],
    ['UI renderer crash or reload', (h: ReturnType<typeof harness>) => h.policy.release(h.ui, 'ui_reloaded')],
    ['SDK renderer crash or reload', (h: ReturnType<typeof harness>) => h.policy.release(h.sdk, 'sdk_reloaded')],
    ['app quit', (h: ReturnType<typeof harness>) => h.policy.end('quit')]
  ])('%s: revokes the grant, closes the channel and leaks no blocker', (_name, teardown) => {
    const h = harness()
    h.policy.setEnabled(true)
    h.policy.begin(ROOM)
    teardown(h)

    expect(h.blocker.live.size).toBe(0)
    expect(h.policy.callActive()).toBe(false)
    expect(decide(h.policy, 'uiMainFrame', 'video', false)).toBe(false)
    expect(h.channels[0].port1.state.closed).toBe(true)
    expect(h.channels[0].port2.state.closed).toBe(true)
    expect(h.touched.every(each => each.endsWith('.close'))).toBe(true)

    for (const contents of [h.sdk, h.ui]) {
      expect(contents.posts.filter(each => each.channel === MATRIX_CALL_WINDOW_IPC.ended)).toHaveLength(1)
    }

    // A second teardown is a no-op: no second notice, still no blocker.
    h.policy.end('hangup')
    expect(h.sdk.posts.filter(each => each.channel === MATRIX_CALL_WINDOW_IPC.ended)).toHaveLength(1)
    expect(h.blocker.live.size).toBe(0)
  })

  it('ignores a window that is not part of the active call', () => {
    const { policy, blocker } = harness()
    policy.setEnabled(true)
    policy.begin(ROOM)
    policy.release(new FakeContents(), 'ui_closed')

    expect(policy.callActive()).toBe(true)
    expect(blocker.live.size).toBe(1)
  })

  it('re-opening in another room closes the old channel first and still holds one blocker', () => {
    const { policy, blocker, channels, ui } = harness()
    policy.setEnabled(true)
    policy.begin(ROOM)
    expect(policy.begin('!other:chat.atumplatform.com')).toBe(true)

    expect(channels).toHaveLength(2)
    expect(channels[0].port1.state.closed && channels[0].port2.state.closed).toBe(true)
    expect(channels[1].port1.state.closed || channels[1].port2.state.closed).toBe(false)
    expect(blocker.live.size).toBe(1)
    expect(ui.posts.map(each => each.channel)).toEqual([
      MATRIX_CALL_WINDOW_IPC.keyPort,
      MATRIX_CALL_WINDOW_IPC.ended,
      MATRIX_CALL_WINDOW_IPC.keyPort
    ])
  })

  it('a fresh call after teardown gets a fresh channel', () => {
    const { policy, channels } = harness()
    policy.setEnabled(true)
    policy.begin(ROOM)
    policy.end('hangup')
    policy.begin(ROOM)

    expect(channels).toHaveLength(2)
    expect(policy.callActive()).toBe(true)
  })

  it.each([
    ['calls off', (h: ReturnType<typeof harness>) => h.policy.setEnabled(false)],
    ['no SDK window', (h: ReturnType<typeof harness>) => (h.windows.sdk = undefined)],
    ['no UI window', (h: ReturnType<typeof harness>) => (h.windows.ui = undefined)],
    ['destroyed SDK window', (h: ReturnType<typeof harness>) => (h.sdk.destroyed = true)],
    ['destroyed UI window', (h: ReturnType<typeof harness>) => (h.ui.destroyed = true)]
  ])('refuses to begin with %s: no channel, no blocker, no grant', (_name, arrange) => {
    const h = harness()
    h.policy.setEnabled(true)
    arrange(h)

    expect(h.policy.begin(ROOM)).toBe(false)
    expect(h.channels).toHaveLength(0)
    expect(h.blocker.starts).toBe(0)
    expect(h.policy.callActive()).toBe(false)
  })

  it.each([undefined, '', 'room', '#alias:server', '!has space:server', 42, {}])(
    'refuses an invalid room id %j',
    roomId => {
      const { policy, blocker } = harness()
      policy.setEnabled(true)

      expect(policy.begin(roomId)).toBe(false)
      expect(blocker.starts).toBe(0)
    }
  )

  it('accepts a room-version-12 room id with no server part', () => {
    const { policy } = harness()
    policy.setEnabled(true)

    expect(policy.begin('!aGVsbG8td29ybGQtaGFzaA')).toBe(true)
  })

  it('a relay that fails mid-handoff tears down and leaks nothing', () => {
    const { policy, blocker, ui, channels } = harness()
    policy.setEnabled(true)
    ui.throwOnPost = true

    expect(policy.begin(ROOM)).toBe(false)
    expect(blocker.live.size).toBe(0)
    expect(policy.callActive()).toBe(false)
    expect(channels[0].port1.state.closed && channels[0].port2.state.closed).toBe(true)
  })

  it('never logs a key, a port or a room id', () => {
    const { policy, log } = harness()
    policy.setEnabled(true)
    policy.begin(ROOM)
    policy.admitTransport('wss://unlisted.example')

    expect(log).toHaveBeenCalledTimes(1)
    expect(String(log.mock.calls[0][0])).not.toMatch(/!room|unlisted|\bports?\b/u)
  })
})

describe('main.ts wiring', () => {
  const source = readFileSync(new URL('./main.ts', import.meta.url), 'utf8')

  /** The text from `start` up to the first `await` after it. */
  const beforeFirstAwait = (start: string) => {
    const from = source.indexOf(start)
    expect(from).toBeGreaterThan(-1)
    const rest = source.slice(from)

    return rest.slice(0, rest.search(/\bawait\b/u))
  }

  it('serves the CSP through matrixWindowCsp and records the UI main document it served', () => {
    expect(source).toContain("const callSources = host === 'ui' ? callWindow.uiConnectSources() : []")
    expect(source).toContain(
      "headers.set('Content-Security-Policy', matrixWindowCsp(host, new URL(config.server).origin, callSources))"
    )
    expect(source).toMatch(
      /if \(host === 'ui' && target\.endsWith\('\.html'\)\) \{\n\s+callWindow\.uiDocumentServed\(callSources\.join\(' '\), uiNavigation\)/u
    )

    // The sources and the navigation generation are read before the fetch is awaited.
    const handler = source.slice(
      source.indexOf("const callSources = host === 'ui' ? callWindow.uiConnectSources() : []")
    )

    expect(handler.indexOf('const uiNavigation = callWindow.uiNavigation()')).toBeLessThan(
      handler.indexOf('await net.fetch')
    )
    expect(source).toMatch(
      /contents\.on\('did-fail-load', \(_event, _code, _description, _url, isMainFrame\) => \{\n\s+if \(isMainFrame\) \{\n\s+callWindow\.navigationFailed\(contents, reloaded\)/u
    )
    expect(source).not.toMatch(/connect-src \$\{host === 'sdk'/u)
  })

  it('binds both permission handlers through one purpose: the call for the UI window, never for others', () => {
    expect(source).toContain('bindMatrixMediaPermissions(window.webContents.session, {')
    expect(source).toContain(
      "trusted: contents => host === 'ui' && contents === ui?.webContents && contents === window.webContents,"
    )
    expect(source).toMatch(
      /host === 'ui'\s+\? matrixMediaPurpose\(\{\s+callActive: callWindow\.callActive\(\),\s+assistantConsent:\s+Boolean\(microphoneConsent\?\.\(\)\) &&\s+\(process\.platform !== 'darwin' \|\| systemPreferences\.getMediaAccessStatus\('microphone'\) === 'granted'\)\s+\}\)\s+: 'none'/u
    )
    expect(source).not.toContain(
      'setPermissionRequestHandler((contents, permission, callback, details) =>\n    callback(mediaAllowed'
    )
  })

  it('the assistant microphone refuses consent during a call, and a call clears assistant consent', () => {
    const microphone = source.slice(source.indexOf('ipcMain.handle(MATRIX_VOICE_IPC.microphone'))
    const handler = microphone.slice(0, microphone.indexOf('\n  })\n'))
    const consent = microphone.slice(microphone.indexOf('async function requestMicrophoneConsent'))

    // A release frees only that room's capture; consent goes only when the consented room holds none.
    expect(handler).toMatch(
      /if \(mode === 'release'\) \{\n\s+assistantMic\.release\(roomId\)\n\n\s+if \(microphoneConsentRoom === roomId && !assistantMic\.held\(roomId\)\) \{\n\s+microphoneConsent = undefined/u
    )
    // Refused at once during a call, before any request is counted or prompt shown.
    expect(handler.indexOf('if (callWindow.callActive()) {\n      return false')).toBeGreaterThan(-1)
    expect(handler.indexOf('if (callWindow.callActive())')).toBeLessThan(handler.indexOf('assistantMic.request()'))
    // The request stays counted until it settles, whatever the outcome.
    expect(handler).toMatch(
      /const requestDone = assistantMic\.request\(\)\n\n\s+try \{\n\s+return await requestMicrophoneConsent\(roomId, mode\)\n\s+\} finally \{\n\s+requestDone\(\)/u
    )
    expect(consent).toContain('if (!granted || !isCurrent() || callWindow.callActive()) {')
    expect(consent).toMatch(
      /microphoneConsent = isCurrent\n\s+microphoneConsentRoom = String\(roomId\)\n\s+assistantMic\.granted\(String\(roomId\)\)/u
    )
    // Sign-out drops every held capture with the call.
    expect(source).toMatch(/callWindow\.hold\('signing_out'\)\n\s+assistantMic\.reset\(\)/u)
    expect(source).toContain('assistantMicBusy: () => assistantMic.busy(),')
    expect(source).toMatch(/if \(admission === 'started'\) \{\n\s+microphoneConsent = undefined/u)
    // Only the assistant microphone handler ever grants assistant consent.
    expect(source.match(/microphoneConsent = (?!undefined)/gu)).toEqual(['microphoneConsent = '])
  })

  it('uses one display-sleep blocker, a main-created channel and the build-time proof marker', () => {
    expect(source).toContain("keepAwake: createKeepAwake(powerSaveBlocker, 'prevent-display-sleep')")
    expect(source).toContain('createChannel: () => new MessageChannelMain()')
    expect(source).toContain('proofMarker: existsSync(path.join(assets, RTC_PROOF_BUILD_MARKER)),')
  })

  it('tracks both main documents and drops UI readiness before main reloads it', () => {
    expect(source).toContain("watchCallWindow(ui.webContents, 'ui_reloaded')")
    expect(source).toContain("watchCallWindow(target.webContents, 'sdk_reloaded')")
    expect(source).toMatch(
      /details\.isMainFrame && !details\.isSameDocument\) \{\n\s+callWindow\.navigationStarted\(contents, reloaded\)/u
    )
    expect(source).toContain(
      "contents.on('did-finish-load', () => callWindow.documentLoaded(contents, reloaded === 'ui_reloaded' ? 'ui' : 'sdk'))"
    )
    expect(source).toMatch(
      /callWindow\.navigationStarted\(window\.webContents, 'ui_reloaded'\)\n\s+window\.webContents\.reload\(\)/u
    )
  })

  it('hide, sign-out and quit close admission at their first synchronous entry', () => {
    expect(source).toContain("ui.on('hide', () => callWindow.hold('hidden'))")
    expect(source).toContain("ui.on('close', () => callWindow.end('ui_closed'))")
    expect(source).toMatch(/hide: \(\) => \{\n\s+callWindow\.hold\('hidden'\)\n\s+app\.hide\(\)/u)
    expect(beforeFirstAwait("case 'signOut': {")).toMatch(
      /^case 'signOut': \{\n\s+\/\/[^\n]*\n\s+callWindow\.hold\('signing_out'\)/u
    )
    expect(source).toMatch(/\} finally \{\n\s+operation = false\n\s+callWindow\.releaseHold\('signing_out'\)/u)
    expect(source).toMatch(/app\.on\('before-quit', \(\) => \{\n\s+\/\/[^\n]*\n\s+callWindow\.hold\('quitting'\)/u)
    expect(beforeFirstAwait('createMatrixQuitHandler(')).toMatch(/async \(\) => \{\n\s+callWindow\.hold\('quitting'\)/u)
    // A quit that fails to prepare keeps the app open for a retry and admits calls again.
    const failedQuit = source.slice(source.indexOf('if (!success) {', source.indexOf('createMatrixQuitHandler(')))
    const retry = failedQuit.slice(0, failedQuit.indexOf("return 'retry'"))

    expect(retry).toContain('MATRIX_WINDOW_CHANNELS.documentCloseReleased')
    expect(retry).toContain('swap?.refused(updateRefusal.code, updateRefusal.open)')
    expect(retry).toContain("callWindow.releaseHold('quitting')")
    // Sign-out by host stop still ends the call and turns calls off.
    expect(source).toContain("callWindow.end('sign_out')")
  })

  it('authenticates every call IPC: the human SDK window for policy and transport, the UI window to begin', () => {
    for (const channel of ['policy', 'transport']) {
      expect(source).toMatch(
        new RegExp(`MATRIX_CALL_WINDOW_IPC\\.${channel}, \\(event[^)]*\\) => \\{\\n\\s+requireCallSdk\\(event\\)`, 'u')
      )
    }

    expect(source).toMatch(
      /MATRIX_CALL_WINDOW_IPC\.begin, \(event[^)]*\) => \{\n\s+requireMatrixCaller\(event, ui\?\.webContents, UI_URL\)/u
    )
  })
})

describe('macOS entitlements and usage descriptions', () => {
  const desktop = new URL('../../', import.meta.url)
  const read = (file: string) => readFileSync(new URL(file, desktop), 'utf8')

  const entitled = (plist: string, key: string) =>
    new RegExp(`<key>${key.replace(/\./gu, '\\.')}</key>\\s*<true/>`, 'u').test(plist)

  it.each(['electron/entitlements.mac.plist', 'electron/entitlements.mac.inherit.plist'])(
    '%s grants camera and microphone',
    file => {
      const plist = read(file)

      expect(entitled(plist, 'com.apple.security.device.camera')).toBe(true)
      expect(entitled(plist, 'com.apple.security.device.audio-input')).toBe(true)
    }
  )

  it('the release build signs with those entitlement files', () => {
    const release = JSON.parse(read('matrix-release-builder.json')) as {
      mac: { entitlements: string; entitlementsInherit: string }
    }

    expect(release.mac.entitlements).toBe('electron/entitlements.mac.plist')
    expect(release.mac.entitlementsInherit).toBe('electron/entitlements.mac.inherit.plist')
  })

  it.each(['matrix-builder.json', 'matrix-release-builder.json'])(
    '%s explains the camera and microphone for calls and the assistant',
    file => {
      const info = (JSON.parse(read(file)) as { mac: { extendInfo: Record<string, unknown> } }).mac.extendInfo

      for (const key of ['NSCameraUsageDescription', 'NSMicrophoneUsageDescription']) {
        expect(typeof info[key]).toBe('string')
        expect((info[key] as string).trim()).not.toBe('')
        expect(info[key]).toMatch(/video call/u)
        expect(info[key]).toMatch(/assistant/u)
      }
    }
  )
})
