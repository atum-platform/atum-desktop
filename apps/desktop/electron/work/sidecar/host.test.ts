import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'

import type { IpcMainInvokeEvent, WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MATRIX_WORK_IPC } from '../../../shared/matrix-work'
import { WORK_LEARNING_CHANNEL } from '../../../shared/work-question'
import { workSessionPaths } from '../session/paths'

import { WORK_DELIVERABLE_OPEN_CHANNEL, WORK_DELIVERABLE_STATUS_CHANNEL } from './deliverable-contract'
import {
  isWorkSettingsUrl,
  WORK_ASSERTION_CHANNEL,
  WORK_OPEN_HOST_SETTINGS_CHANNEL,
  WORK_OPEN_PROTONS_CHANNEL,
  WORK_PET_GET_CHANNEL,
  WORK_PET_OPEN_OVERLAY_CHANNEL,
  WORK_PET_OPEN_STORE_CHANNEL,
  WORK_PET_WRITE_CHANNEL,
  WORK_SETTINGS_CLOSE_SCRIPT,
  WORK_SETTINGS_CLOSED_CHANNEL,
  WORK_VIEW_STATE_CONFIRM_CHANNEL,
  WORK_VIEW_STATE_GET_CHANNEL,
  WORK_VIEW_STATE_MIRROR_CHANNEL,
  workEntryReturnScript,
  WorkHost,
  workSettingsRouteScript
} from './host'
import type * as WorkProcess from './process'
import { WORK_ANTIGRAVITY_SIGN_IN_COPY_CHANNEL, WORK_PROVIDER_SIGN_IN_CHANNEL } from './provider-sign-in'

const { handlers, openExternal, starts, writeClipboard } = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, value?: unknown) => Promise<unknown>>(),
  openExternal: vi.fn(async (_url: string) => {}),
  starts: vi.fn(),
  writeClipboard: vi.fn<(url: string) => void>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: IpcMainInvokeEvent, value?: unknown) => Promise<unknown>) => {
      if (handlers.has(channel)) {
        throw new Error('duplicate channel')
      }

      handlers.set(channel, handler)
    }
  },
  clipboard: { writeText: writeClipboard },
  shell: { openExternal }
}))

vi.mock('./process', async importOriginal => {
  const original = await importOriginal<typeof WorkProcess>()

  return {
    ...original,
    WorkSidecar: class {
      private live = false

      constructor(private options: { resources: string }) {}

      private incarnation = {
        origin: 'http://127.0.0.1:12345',
        exited: new Promise<void>(() => {})
      }

      current() {
        return this.live ? this.incarnation : undefined
      }

      async start() {
        starts(this.options.resources)
        this.live = true

        return this.incarnation
      }

      async stop() {
        this.live = false
      }
    }
  }
})

const account = { key: 'owner', generation: 1, root: '/account-fixture' }

const deliverablePorts = {
  deliverableMessage: async () => undefined,
  deliverableStatus: async () => null,
  openDeliverable: async () => false
}

function lab() {
  const peerEnvironments = vi.fn(async (_refresh: boolean) => ({ revision: 3, peers: [] }))
  const connectAssertion = vi.fn<() => Promise<string>>().mockResolvedValue('signed-assertion')
  const openProtons = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const getPet = vi.fn().mockResolvedValue({
    enabled: true,
    status: 'ready' as const,
    revision: 3,
    roaming: true,
    canEdit: true,
    sprite: { enabled: true, slug: 'gigi', spritesheetBase64: 'UklGRg==' }
  })
  const writePet = vi.fn().mockResolvedValue({ enabled: false, status: 'hidden' as const, revision: 4 })
  const openPetStore = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const openPetOverlay = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const attentionChanged = vi.fn()

  const surfaceModeChanged = vi.fn()
  const sidebarChanged = vi.fn()
  const settingsRouteChanged = vi.fn()
  const settingsExitChanged = vi.fn()
  const settingsClosed = vi.fn()
  const openHostSettings = vi.fn()
  const deliverableStatus = vi.fn(deliverablePorts.deliverableStatus)
  const openDeliverable = vi.fn(deliverablePorts.openDeliverable)
  const submitLearning = vi.fn(async () => ({ status: 'started', threadId: 'unexpected' }))
  const getViewStateImport = vi.fn(async () => ({
    version: 1 as const,
    candidates: [{ origin: 'http://127.0.0.1:54300', lastModifiedMs: 1_765_300_000_000, rightPanelState: '{"version":2}' }]
  }))
  const confirmViewStateImport = vi.fn(async () => true)
  const saveViewStateMirror = vi.fn(async () => true)

  const log = vi.fn()
  let active = account

  const host = new WorkHost({
    ...deliverablePorts,
    deliverableStatus,
    openDeliverable,
    getViewStateImport,
    confirmViewStateImport,
    saveViewStateMirror,
    submitLearning,
    peerEnvironments,
    connectAssertion,
    log,
    surfaceModeChanged,
    sidebarChanged,
    attentionChanged,
    settingsRouteChanged,
    settingsExitChanged,
    settingsClosed,
    openHostSettings,
    resources: '/bundled',
    account: () => active,
    openProtons,
    getPet,
    writePet,
    openPetStore,
    openPetOverlay,
    readAccess: async () => 'unavailable',
    gatewayEnvironment: () => ({}),
    revokeCredentials: () => undefined
  })

  host.registerOwnerPreload()

  return {
    host, peerEnvironments, log, openProtons, getPet, writePet, openPetStore, openPetOverlay, attentionChanged,
    sidebarChanged, surfaceModeChanged, settingsRouteChanged, settingsExitChanged, settingsClosed, openHostSettings, connectAssertion, deliverableStatus, openDeliverable, getViewStateImport, confirmViewStateImport, saveViewStateMirror, submitLearning,
    changeGeneration: () => { active = { ...account, generation: 2 } }
  }
}

function sender() {
  return Object.assign(new EventEmitter(), { isDestroyed: () => false, setBackgroundThrottling: vi.fn() }) as unknown as WebContents
}

describe.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')('Work owner preload', () => {
  it('only returns peer snapshots to the current top-level owner, including after an async refresh', async () => {
    const { host, peerEnvironments, changeGeneration } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin } } as unknown as IpcMainInvokeEvent
    const get = handlers.get('atum:work:peer-environments')!
    const refresh = handlers.get('atum:work:peer-environments-refresh')!
    const empty = { revision: 0, peers: [] }

    expect(await get({ ...event, sender: sender() })).toEqual(empty)
    expect(await refresh({ ...event, senderFrame: { ...event.senderFrame, parent: {} } } as IpcMainInvokeEvent)).toEqual(empty)
    expect(peerEnvironments).not.toHaveBeenCalled()
    expect(await get(event)).toEqual({ revision: 3, peers: [] })
    const pending = refresh(event)
    changeGeneration()
    expect(await pending).toEqual(empty)
    expect(peerEnvironments.mock.calls).toEqual([[false], [true]])
  })

  it('fetches a fresh assertion only for the current owner frame and discards late replies', async () => {
    const { host, connectAssertion } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin + '/' } } as unknown as IpcMainInvokeEvent
    const read = handlers.get(WORK_ASSERTION_CHANNEL)!
    await expect(read({ ...event, sender: sender() })).rejects.toThrow('work_unavailable')
    await expect(read({ ...event, senderFrame: { ...event.senderFrame, parent: {} } } as IpcMainInvokeEvent)).rejects.toThrow('work_unavailable')
    expect(connectAssertion).not.toHaveBeenCalled()
    await expect(read(event)).resolves.toBe('signed-assertion')
    await expect(read(event)).resolves.toBe('signed-assertion')
    expect(connectAssertion).toHaveBeenCalledTimes(2)
    let finish!: (assertion: string) => void
    connectAssertion.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const pending = read(event)
    await host.stop()
    finish('old-owner-assertion')
    await expect(pending).rejects.toThrow('work_unavailable')
  })

  it('W1a Step 4: serves view-state import and mirror save only to the bound top-level owner origin and validates payloads', async () => {
    const { host, getViewStateImport, confirmViewStateImport, saveViewStateMirror, changeGeneration } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin + '/' } } as unknown as IpcMainInvokeEvent
    const getImport = handlers.get(WORK_VIEW_STATE_GET_CHANNEL)!
    const confirmImport = handlers.get(WORK_VIEW_STATE_CONFIRM_CHANNEL)!
    const saveMirror = handlers.get(WORK_VIEW_STATE_MIRROR_CHANNEL)!

    // Foreign frame or wrong origin is denied cleanly.
    await expect(getImport({ ...event, sender: sender() })).resolves.toEqual({ version: 1, candidates: [] })
    await expect(getImport({ ...event, senderFrame: { ...event.senderFrame, url: 'http://127.0.0.1:9999/' } } as IpcMainInvokeEvent))
      .resolves.toEqual({ version: 1, candidates: [] })
    await expect(confirmImport({ ...event, senderFrame: { ...event.senderFrame, parent: {} } } as IpcMainInvokeEvent, ['http://127.0.0.1:54300']))
      .resolves.toBe(false)
    await expect(saveMirror({ ...event, senderFrame: { ...event.senderFrame, parent: {} } } as IpcMainInvokeEvent, { rightPanelState: '{"v":2}' }))
      .resolves.toBe(false)
    expect(getViewStateImport).not.toHaveBeenCalled()
    expect(confirmViewStateImport).not.toHaveBeenCalled()
    expect(saveViewStateMirror).not.toHaveBeenCalled()

    // Bound top-level owner receives candidates and can confirm valid loopback origins.
    await expect(getImport(event)).resolves.toEqual({
      version: 1,
      candidates: [{ origin: 'http://127.0.0.1:54300', lastModifiedMs: 1_765_300_000_000, rightPanelState: '{"version":2}' }]
    })
    expect(getViewStateImport).toHaveBeenCalledExactlyOnceWith(account, incarnation.origin)

    // Invalid confirm or mirror payload is rejected before reaching main handler.
    await expect(confirmImport(event, ['https://evil.example'])).resolves.toBe(false)
    expect(confirmViewStateImport).not.toHaveBeenCalled()
    await expect(saveMirror(event, { unknownKey: '{"v":1}' })).resolves.toBe(false)
    await expect(saveMirror(event, { rightPanelState: '[1,2,3]' })).resolves.toBe(false)
    expect(saveViewStateMirror).not.toHaveBeenCalled()

    await expect(confirmImport(event, ['http://127.0.0.1:54300'])).resolves.toBe(true)
    expect(confirmViewStateImport).toHaveBeenCalledExactlyOnceWith(account, incarnation.origin, ['http://127.0.0.1:54300'])

    await expect(saveMirror(event, { rightPanelState: '{"version":2}', presentationSlideState: null })).resolves.toBe(true)
    expect(saveViewStateMirror).toHaveBeenCalledExactlyOnceWith(account, incarnation.origin, {
      rightPanelState: '{"version":2}',
      presentationSlideState: null
    })

    // Account switch immediately blocks further access.
    changeGeneration()
    await expect(getImport(event)).resolves.toEqual({ version: 1, candidates: [] })
    await expect(confirmImport(event, ['http://127.0.0.1:54300'])).resolves.toBe(false)
    await expect(saveMirror(event, { rightPanelState: '{"version":2}' })).resolves.toBe(false)
  })
  beforeEach(() => {
    handlers.clear()
    openExternal.mockReset()
    writeClipboard.mockReset()
    starts.mockClear()
  })

  it('confines deliverable status and opening to the current embedded owner', async () => {
    const { host, deliverableStatus, openDeliverable, changeGeneration } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin + '/' } } as unknown as IpcMainInvokeEvent
    const getStatus = handlers.get(WORK_DELIVERABLE_STATUS_CHANNEL)!
    const open = handlers.get(WORK_DELIVERABLE_OPEN_CHANNEL)!
    const identity = { threadId: 'thread', runId: 'run', artifactId: 'fixture' }

    await getStatus({ ...event, sender: sender() }, identity)
    await open({ ...event, senderFrame: { ...event.senderFrame, url: 'http://127.0.0.1:12346/' } } as IpcMainInvokeEvent, identity)
    expect(deliverableStatus).not.toHaveBeenCalled()
    expect(openDeliverable).not.toHaveBeenCalled()

    await getStatus(event, identity)
    await open(event, identity)
    expect(deliverableStatus).toHaveBeenCalledExactlyOnceWith(account, identity)
    expect(openDeliverable).toHaveBeenCalledExactlyOnceWith(account, identity, expect.any(Function))
    changeGeneration()
    await expect(getStatus(event, identity)).resolves.toBeNull()
  })

  it('fences getPet, writePet, openPetStore, and openPetOverlay to the current owner top-frame and generation', async () => {
    const { host, getPet, writePet, openPetStore, openPetOverlay, changeGeneration } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin + '/' } } as unknown as IpcMainInvokeEvent

    const readPet = handlers.get(WORK_PET_GET_CHANNEL)!
    const putPet = handlers.get(WORK_PET_WRITE_CHANNEL)!
    const store = handlers.get(WORK_PET_OPEN_STORE_CHANNEL)!
    const overlay = handlers.get(WORK_PET_OPEN_OVERLAY_CHANNEL)!

    // Foreign sender or iframe is refused fail-closed without calling host callbacks.
    await expect(readPet({ ...event, sender: sender() })).resolves.toEqual({ enabled: false, status: 'unavailable' })
    await expect(putPet({ ...event, senderFrame: { ...event.senderFrame, parent: {} } } as IpcMainInvokeEvent, { enabled: false })).resolves.toEqual({ enabled: false, status: 'unavailable' })
    await store({ ...event, sender: sender() })
    await overlay({ ...event, sender: sender() })
    expect(getPet).not.toHaveBeenCalled()
    expect(writePet).not.toHaveBeenCalled()
    expect(openPetStore).not.toHaveBeenCalled()
    expect(openPetOverlay).not.toHaveBeenCalled()

    // Malformed writePet payload is rejected before calling host.
    await expect(putPet(event, { enabled: false, extra: 1 })).resolves.toEqual({ enabled: false, status: 'unavailable' })
    expect(writePet).not.toHaveBeenCalled()

    // Valid owner calls succeed.
    await expect(readPet(event)).resolves.toMatchObject({ enabled: true, status: 'ready', revision: 3 })
    await expect(putPet(event, { enabled: false, expectedRevision: 3 })).resolves.toEqual({ enabled: false, status: 'hidden', revision: 4 })
    expect(writePet).toHaveBeenCalledExactlyOnceWith(
      { enabled: false, expectedRevision: 3 },
      { key: 'owner', generation: 1 }
    )
    await store(event)
    await overlay(event)
    expect(openPetStore).toHaveBeenCalledOnce()
    expect(openPetOverlay).toHaveBeenCalledOnce()

    // 409 conflict surfaces cleanly without replay.
    writePet.mockRejectedValueOnce(Object.assign(new Error('conflict'), { status: 409 }))
    await expect(putPet(event, { enabled: false, expectedRevision: 2 })).resolves.toEqual({
      enabled: false,
      status: 'unavailable',
      conflict: true
    })

    // Late replies after account generation change are discarded.
    let finish!: (value: unknown) => void
    getPet.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const pending = readPet(event)
    changeGeneration()
    finish({ enabled: true, status: 'ready', revision: 9 })
    await expect(pending).resolves.toEqual({ enabled: false, status: 'unavailable' })
  })

  it('P1-4: notifies an already-mounted Work guest via visibilitychange on external pet writes and ignores stale accounts', async () => {
    const { host, changeGeneration } = lab()
    const incarnation = await host.start({ continuation: false })
    const executeJavaScript = vi.fn(async () => true)
    const contents = Object.assign(sender(), { executeJavaScript })
    host.bindOwnerView(incarnation, contents)

    await expect(host.notifyPetChanged()).resolves.toBe(true)
    expect(executeJavaScript).toHaveBeenCalledWith(expect.stringContaining("new Event('visibilitychange')"))

    // Account switch fences out any subsequent pet-changed refresh on the old view.
    executeJavaScript.mockClear()
    changeGeneration()
    await expect(host.notifyPetChanged()).resolves.toBe(false)
    expect(executeJavaScript).not.toHaveBeenCalled()

    await host.stop()
  })

  it('forwards optional working count in reportAttention and defaults it to 0 for older Work runtimes', async () => {
    const { host, attentionChanged } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin + '/' } } as unknown as IpcMainInvokeEvent
    const report = handlers.get(MATRIX_WORK_IPC.attentionChanged)!

    await report(event, { waiting: 1, finished: 2 })
    expect(host.attention()).toEqual({ waiting: 1, finished: 2, working: 0 })
    expect(attentionChanged).toHaveBeenLastCalledWith({ waiting: 1, finished: 2, working: 0 })

    await report(event, { waiting: 0, finished: 1, working: 3 })
    expect(host.attention()).toEqual({ waiting: 0, finished: 1, working: 3 })
    expect(attentionChanged).toHaveBeenLastCalledWith({ waiting: 0, finished: 1, working: 3 })

    // Invalid working count is ignored without clobbering the previous snapshot.
    await report(event, { waiting: 0, finished: 0, working: -1 })
    expect(host.attention()).toEqual({ waiting: 0, finished: 1, working: 3 })
    await host.stop()
  })

  it('accepts only fixed startup phases from the owner and reports each once', async () => {
    const { host, log } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin + '/' } } as unknown as IpcMainInvokeEvent
    const report = handlers.get('atum:work:startup-phase')! as (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>
    await report({ ...event, sender: sender() }, 'ws-connected')
    await report(event, 'token=private')
    expect(log).not.toHaveBeenCalled()
    await report(event, 'ws-connected')
    await report(event, 'ws-connected')
    expect(log).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('ws-connected', expect.any(Number))
    await report(event, 'threads-painted')
    expect(contents.setBackgroundThrottling).toHaveBeenCalledWith(true)
    expect(log).toHaveBeenCalledTimes(2)
    await host.stop()
    await report(event, 'providers-ready')
    expect(log).toHaveBeenCalledTimes(2)
  })

  it('only opens top-up for the current bound top-level Work origin', async () => {
    const { host, openProtons } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const invoke = handlers.get(WORK_OPEN_PROTONS_CHANNEL)!
    const frame = { parent: null, detached: false, url: incarnation.origin + '/' }
    const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent

    expect(await invoke(event)).toBe(true)
    expect(await invoke({ ...event, sender: sender() })).toBe(false)

    frame.url = 'https://example.test'
    expect(await invoke(event)).toBe(false)
    frame.url = incarnation.origin + '/'
    frame.detached = true
    expect(await invoke(event)).toBe(false)
    frame.detached = false

    expect(await invoke({
      ...event,
      senderFrame: { ...frame, parent: {} } as unknown as IpcMainInvokeEvent['senderFrame']
    })).toBe(false)
    await host.stop()
    expect(await invoke(event)).toBe(false)
    expect(openProtons).toHaveBeenCalledOnce()
  })

  it('opens native provider sign-in from the bound Work owner view', async () => {
    const { host, changeGeneration } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const frame = { parent: null, detached: false, url: incarnation.origin + '/settings' }
    const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent
    const invoke = handlers.get(WORK_PROVIDER_SIGN_IN_CHANNEL)!
    const antigravity = 'https://accounts.google.com/o/oauth2/auth?redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&state=fixture'
    const request = { provider: 'antigravity', url: antigravity }

    expect(await invoke(event, request)).toBe(true)
    expect(openExternal).toHaveBeenCalledWith(antigravity)
    expect(await invoke({ ...event, sender: sender() }, request)).toBe(false)
    frame.url = 'https://accounts.google.com'
    expect(await invoke(event, request)).toBe(false)
    frame.url = incarnation.origin + '/settings'
    expect(await invoke(event, { ...request, url: 'https://accounts.google.com.example.test/o/oauth2/auth' })).toBe(false)
    expect(await invoke(event, { ...request, url: 'https://accounts.google.com/o/oauth2/auth?redirect_uri=https://example.test' })).toBe(false)
    expect(await invoke(event, { ...request, provider: 'codex' })).toBe(false)
    expect(await invoke(event, { ...request, url: 'file:///tmp/sign-in' })).toBe(false)
    changeGeneration()
    expect(await invoke(event, request)).toBe(false)
    expect(openExternal).toHaveBeenCalledOnce()
    await host.stop()
  })

  it.each([
    ['antigravity', 'https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=http%3A%2F%2F127.0.0.1%3A49200%2F&response_type=code&state=fixture'],
    ['codex', 'https://auth.openai.com/oauth/authorize?state=fixture'],
    ['codex', 'https://auth.openai.com/codex/device'],
    ['claudeAgent', 'https://claude.com/cai/oauth/authorize?state=fixture']
  ])('keeps the explicit native browser handoff available for %s', async (provider, url) => {
    const { host } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin } } as unknown as IpcMainInvokeEvent

    expect(await handlers.get(WORK_PROVIDER_SIGN_IN_CHANNEL)!(event, { provider, url })).toBe(true)
    expect(openExternal).toHaveBeenCalledExactlyOnceWith(url)
    await host.stop()
  })

  it('copies only a validated Antigravity sign-in page for the current owner frame', async () => {
    const { host, changeGeneration } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const frame = { parent: null, detached: false, url: incarnation.origin + '/settings' }
    const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent
    const invoke = handlers.get(WORK_ANTIGRAVITY_SIGN_IN_COPY_CHANNEL)!
    const url = new URL('https://accounts.google.com/o/oauth2/auth')
    url.search = new URLSearchParams({
      redirect_uri: 'https://antigravity.google/oauth-callback',
      response_type: 'code',
      state: 'fixture'
    }).toString()

    expect(await invoke(event, url.href)).toBe(true)
    expect(writeClipboard).toHaveBeenCalledExactlyOnceWith(url.href)
    expect(openExternal).not.toHaveBeenCalled()
    expect(await invoke(event, url.href + '&state=duplicate')).toBe(false)
    expect(await invoke(event, 'https://auth.openai.com/oauth/authorize')).toBe(false)
    expect(await invoke({ ...event, sender: sender() }, url.href)).toBe(false)
    frame.url = 'https://accounts.google.com'
    expect(await invoke(event, url.href)).toBe(false)
    frame.url = incarnation.origin
    writeClipboard.mockImplementationOnce(() => { throw new Error('clipboard unavailable') })
    expect(await invoke(event, url.href)).toBe(false)
    changeGeneration()
    expect(await invoke(event, url.href)).toBe(false)
    expect(writeClipboard).toHaveBeenCalledTimes(2)
    await host.stop()
  })

  it('keeps mode and thread-list reports inside the bound owner account and validates snapshots', async () => {
    const { host, sidebarChanged, surfaceModeChanged } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const invoke = handlers.get(MATRIX_WORK_IPC.surfaceModeChanged)! as (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin + '/' } } as unknown as IpcMainInvokeEvent
    const snapshot = { projectId: 'project-a', mode: 'work' }
    await invoke({ ...event, sender: sender() }, snapshot)
    expect(surfaceModeChanged).not.toHaveBeenCalled()
    await invoke(event, snapshot)
    expect(surfaceModeChanged).toHaveBeenLastCalledWith(snapshot)
    await invoke(event, { ...snapshot, mode: 'invalid' })
    expect(surfaceModeChanged).toHaveBeenLastCalledWith(null)

    const report = handlers.get(MATRIX_WORK_IPC.sidebarChanged)! as (event: IpcMainInvokeEvent, value: unknown) => Promise<unknown>
    await report({ ...event, sender: sender() }, { open: true, edge: 300 })
    expect(host.sidebar()).toBeNull()
    await report(event, { open: true, edge: 300.4 })
    expect(sidebarChanged).toHaveBeenLastCalledWith({ open: true, edge: 300 })
    expect(host.sidebar()).toEqual({ open: true, edge: 300 })
    await report(event, { open: true, edge: Number.NaN })
    expect(host.sidebar()).toEqual({ open: true, edge: 300 })
    await host.stop()
    expect(sidebarChanged).toHaveBeenLastCalledWith(null)
    expect(host.sidebar()).toBeNull()
    surfaceModeChanged.mockClear()
    await invoke(event, snapshot)
    expect(surfaceModeChanged).not.toHaveBeenCalled()
    expect(await host.getSurfaceMode()).toBeNull()
    await expect(host.setSurfaceMode('project-a', 'code')).rejects.toThrow('work_unavailable')
  })

  it('gives the owner view keyboard focus before New thread runs in it', async () => {
    const { host } = lab()
    const incarnation = await host.start({ continuation: false })
    const order: string[] = []

    const contents = Object.assign(sender(), {
      focus: vi.fn(() => order.push('focus')),
      executeJavaScript: vi.fn(async () => (order.push('run'), true))
    }) as unknown as WebContents

    host.bindOwnerView(incarnation, contents)

    expect(await host.runCommand('chat.new')).toBe(true)
    expect(order).toEqual(['focus', 'run'])
    expect(await host.runCommand('sidebar.toggle')).toBe(true)
    expect(order).toEqual(['focus', 'run', 'run'])
    await host.stop()
  })

  it('routes Settings › Work in place inside the bound view, and follows the view onto and off its Settings pages', async () => {
    const { host, settingsRouteChanged } = lab()
    const incarnation = await host.start({ continuation: false })
    const page = workPage({ shell: true })

    const contents = Object.assign(sender(), {
      executeJavaScript: vi.fn(async (script: string) => runInNewContext(script, { window: page.window }))
    }) as unknown as WebContents & EventEmitter

    host.bindOwnerView(incarnation, contents)

    expect(await host.routeSettings('appearance')).toEqual({ entry: 'thread-1', routed: true })
    expect(page.pushed).toEqual(['/settings/appearance'])
    expect(await host.routeSettings('../providers' as never)).toBeNull()
    expect(page.pushed).toHaveLength(1)

    contents.emit('did-navigate-in-page', {}, 'http://127.0.0.1:12345/settings/appearance')
    contents.emit('did-navigate-in-page', {}, 'http://127.0.0.1:12345/thread/abc')
    contents.emit('did-navigate', {}, 'http://example.invalid/settings/appearance')
    expect(settingsRouteChanged.mock.calls).toEqual([[true], [false], [false]])

    expect(await host.returnToEntry('thread-1')).toBe(true)
    expect(page.traversed).toEqual(['thread-1'])

    contents.emit('destroyed')
    expect(settingsRouteChanged).toHaveBeenLastCalledWith(null)
    expect(await host.routeSettings('chat')).toBeNull()
    await host.stop()
  })

  it('S2: a runtime with the guest command routes through it on this Mac; close requests and the exit probe reach only the owned view', async () => {
    const { host, settingsExitChanged } = lab()
    const incarnation = await host.start({ continuation: false })
    const page = workPage({ shell: true, commands: true })

    const contents = Object.assign(sender(), {
      executeJavaScript: vi.fn(async (script: string) => runInNewContext(script, { window: page.window }))
    }) as unknown as WebContents & EventEmitter

    expect(await host.requestSettingsClose()).toBeNull()
    host.bindOwnerView(incarnation, contents)

    expect(await host.routeSettings('providers', { machine: 'local', instance: 'claudeAgent' })).toEqual({ entry: 'thread-1', routed: true })
    expect(page.opened).toEqual([['providers', { machine: 'local', instance: 'claudeAgent' }]])
    expect(page.pushed).toEqual([])
    // An instance only on the Providers page, and only from the closed list.
    expect(await host.routeSettings('chat', { machine: 'local', instance: 'codex' })).toBeNull()
    expect(await host.routeSettings('providers', { machine: 'local', instance: 'evil' as never })).toBeNull()
    expect(page.opened).toHaveLength(1)

    contents.emit('did-navigate-in-page', {}, 'http://127.0.0.1:12345/settings/providers')
    contents.emit('did-navigate-in-page', {}, 'http://127.0.0.1:12345/settings/chat')
    await vi.waitFor(() => expect(settingsExitChanged).toHaveBeenCalledWith('request'))
    // Read once per view.
    expect(settingsExitChanged).toHaveBeenCalledOnce()

    page.answer = 'declined'
    expect(await host.requestSettingsClose()).toBe('declined')
    page.answer = 'closing'
    expect(await host.requestSettingsClose()).toBe('closing')
    page.answer = 'navigate-somewhere'
    expect(await host.requestSettingsClose()).toBeNull()

    contents.emit('destroyed')
    expect(await host.requestSettingsClose()).toBeNull()
    await host.stop()
  })

  it('Sol R1 P1-2: an early legacy read is not kept; once Work installs its commands the view moves to the hosted frame and Back respects declined', async () => {
    vi.useFakeTimers()

    try {
      const { host, settingsExitChanged } = lab()
      const incarnation = await host.start({ continuation: false })
      const page = workPage({ shell: true })

      const contents = Object.assign(sender(), {
        executeJavaScript: vi.fn(async (script: string) => runInNewContext(script, { window: page.window }))
      }) as unknown as WebContents & EventEmitter

      host.bindOwnerView(incarnation, contents)

      // The view lands on a Settings route before Work's root effect installed its commands.
      contents.emit('did-navigate', {}, 'http://127.0.0.1:12345/settings/general')
      await vi.waitFor(() => expect(settingsExitChanged).toHaveBeenLastCalledWith('legacy'))

      // Work finishes starting and installs the S2 commands; the backoff re-read sees them with no navigation.
      const installed = workPage({ shell: true, commands: true })
      page.window.atumWorkCommands = installed.window.atumWorkCommands
      installed.answer = 'declined'
      await vi.advanceTimersByTimeAsync(300)
      expect(settingsExitChanged.mock.calls).toEqual([['legacy'], ['request']])

      // Back asks the guest's dialog and gets its own answer.
      expect(await host.requestSettingsClose()).toBe('declined')
      // `request` is kept: later navigations and timers read nothing more.
      contents.emit('did-navigate-in-page', {}, 'http://127.0.0.1:12345/settings/chat')
      await vi.advanceTimersByTimeAsync(20_000)
      expect(settingsExitChanged).toHaveBeenCalledTimes(2)
      await host.stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('Sol R1 P1-2: a later Settings navigation, or a close request the guest answers, upgrades a provisional legacy read', async () => {
    const { host, settingsExitChanged } = lab()
    const incarnation = await host.start({ continuation: false })
    const page = workPage({ shell: true })

    const contents = Object.assign(sender(), {
      executeJavaScript: vi.fn(async (script: string) => runInNewContext(script, { window: page.window }))
    }) as unknown as WebContents & EventEmitter

    host.bindOwnerView(incarnation, contents)
    contents.emit('did-navigate', {}, 'http://127.0.0.1:12345/settings/general')
    await vi.waitFor(() => expect(settingsExitChanged).toHaveBeenLastCalledWith('legacy'))

    // Commands install; the person's Back reaches the guest before any re-read and the answer settles `request`.
    const installed = workPage({ shell: true, commands: true })
    page.window.atumWorkCommands = installed.window.atumWorkCommands
    installed.answer = 'declined'
    expect(await host.requestSettingsClose()).toBe('declined')
    expect(settingsExitChanged.mock.calls).toEqual([['legacy'], ['request']])
    await host.stop()
  })

  it('S2: Work 0.1.31 (no guest command) reads as legacy, and a provider page with an instance is loaded, not pushed', async () => {
    const { host, settingsExitChanged } = lab()
    const incarnation = await host.start({ continuation: false })
    const page = workPage({ shell: true })

    const contents = Object.assign(sender(), {
      executeJavaScript: vi.fn(async (script: string) => runInNewContext(script, { window: page.window }))
    }) as unknown as WebContents & EventEmitter

    host.bindOwnerView(incarnation, contents)
    expect(await host.routeSettings('providers', { machine: 'local', instance: 'codex' })).toEqual({ entry: 'thread-1', routed: false })
    expect(await host.routeSettings('providers')).toEqual({ entry: 'thread-1', routed: true })
    expect(page.pushed).toEqual(['/settings/providers'])
    contents.emit('did-navigate-in-page', {}, 'http://127.0.0.1:12345/settings/providers')
    await vi.waitFor(() => expect(settingsExitChanged).toHaveBeenCalledWith('legacy'))
    expect(await host.requestSettingsClose()).toBeNull()
    await host.stop()
  })

  it('S1/S2: Work’s gear and its close report are honored only from the owned view, with a known section', async () => {
    const { host, openHostSettings, settingsClosed, changeGeneration } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const frame = { parent: null, detached: false, url: incarnation.origin + '/settings/general' }
    const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent
    const open = handlers.get(WORK_OPEN_HOST_SETTINGS_CHANNEL)!
    const closed = handlers.get(WORK_SETTINGS_CLOSED_CHANNEL)!

    expect(await open(event, 'work')).toBe(true)
    expect(openHostSettings).toHaveBeenCalledExactlyOnceWith('work')
    expect(await open(event, 'devices')).toBe(false)
    expect(await open(event, '/settings')).toBe(false)
    expect(await open({ ...event, sender: sender() }, 'work')).toBe(false)
    expect(await closed({ ...event, sender: sender() })).toBe(false)
    frame.url = 'https://example.test/'
    expect(await open(event, 'work')).toBe(false)
    expect(await closed(event)).toBe(false)
    frame.url = incarnation.origin + '/'
    expect(await closed(event)).toBe(true)
    expect(settingsClosed).toHaveBeenCalledOnce()

    changeGeneration()
    expect(await open(event, 'work')).toBe(false)
    expect(await closed(event)).toBe(false)
    expect(openHostSettings).toHaveBeenCalledOnce()
    expect(settingsClosed).toHaveBeenCalledOnce()
    await host.stop()
  })

  it('opens an exact relay approval only in the current owner guest', async () => {
    const { host } = lab()
    const incarnation = await host.start({ continuation: false })
    const executeJavaScript = vi.fn(async () => true)
    const contents = Object.assign(sender(), { executeJavaScript }) as unknown as WebContents
    const target = { threadId: 'mcp:launch:relay', runId: 'run-1' }

    expect(await host.openRelayApproval(target)).toBe(false)
    host.bindOwnerView(incarnation, contents)
    expect(await host.openRelayApproval(target)).toBe(true)
    expect(executeJavaScript).toHaveBeenCalledExactlyOnceWith(
      'window.atumWorkCommands?.openRelayApproval?.("mcp:launch:relay", "run-1") ?? false'
    )
    await host.stop()
    expect(await host.openRelayApproval(target)).toBe(false)
  })

  it('selects resources for each pin while keeping a single owner IPC registration', async () => {
    const { host } = lab()
    const ownerHandlers = new Map(handlers)
    expect(ownerHandlers.get(WORK_ASSERTION_CHANNEL)).toBeDefined()
    const packaged = host.forResources('/bundled')
    const target = host.forResources('/target')
    await packaged.start({ continuation: false })
    await expect(target.start({ continuation: false })).rejects.toThrow('work_pin_teardown_required')
    await packaged.stop()
    const started = await target.start({ continuation: false })

    expect(host.current()).toBe(started)
    expect(target.current()).toBe(started)
    expect(packaged.current()).toBeUndefined()
    expect(host.authTools(workSessionPaths(account))).toMatchObject({
      executable: '/target/work-runtime/t3',
      environment: { T3CODE_HOME: '/account-fixture/work/server' }
    })
    await target.stop()
    await target.start({ continuation: false })

    expect(starts.mock.calls).toEqual([['/bundled'], ['/target'], ['/target']])
    expect(handlers).toEqual(ownerHandlers)
  })

  it('neutralizes WORK_LEARNING_CHANNEL by returning standalone without invoking submitLearning', async () => {
    const { host, submitLearning } = lab()
    const incarnation = await host.start({ continuation: false })
    const contents = sender()
    host.bindOwnerView(incarnation, contents)
    const event = { sender: contents, senderFrame: { parent: null, detached: false, url: incarnation.origin + '/' } } as unknown as IpcMainInvokeEvent
    const submit = handlers.get(WORK_LEARNING_CHANNEL)!

    await expect(submit(event, { threadId: 't1', requestId: 'r1', text: 'hello' })).resolves.toEqual({ status: 'standalone' })
    expect(submitLearning).not.toHaveBeenCalled()
    await host.stop()
    await expect(submit(event, { threadId: 't1', requestId: 'r1', text: 'hello' })).resolves.toEqual({ status: 'standalone' })
    expect(submitLearning).not.toHaveBeenCalled()
  })
})

describe('Work off marker', () => {
  const roots: string[] = []

  afterEach(() => {
    for (const root of roots.splice(0)) {
      rmSync(root, { force: true, recursive: true })
    }
  })

  function hostFor(root: string | undefined) {
    return new WorkHost({
      ...deliverablePorts,
      resources: '/bundled',
      account: () => (root ? { key: 'owner', generation: 1, root } : undefined),
      openProtons: async () => undefined,
      readAccess: async () => 'unavailable',
      gatewayEnvironment: () => ({}),
      revokeCredentials: () => undefined
    })
  }

  it('reads the owner\'s switch: on by default, off after setEnabled(false), on again after setEnabled(true)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wh-'))
    roots.push(root)
    const host = hostFor(join(root, 'fresh-account'))

    expect(host.enabled()).toBe(true)
    await host.setEnabled(false)
    expect(host.enabled()).toBe(false)
    await host.setEnabled(true)
    expect(host.enabled()).toBe(true)
  })

  it('is off with no signed-in account', () => {
    expect(hostFor(undefined).enabled()).toBe(false)
  })
})

/**
 * A stand-in for the Work page's window: T3's history (`__TSR_index` state), the Navigation API and, for Atum's shell, its
 * commands; `commands` adds the S2 ones (`openSettings`, `requestSettingsClose`).
 */
function workPage({ shell, commands = false }: { shell: boolean; commands?: boolean }) {
  const pushed: string[] = []
  const traversed: string[] = []
  const opened: unknown[][] = []
  const entries = [{ key: 'home' }, { key: 'thread-1' }]
  let current = entries[1]!
  const state = { answer: 'closing' as unknown }

  const s2 = {
    openSettings: async (page: unknown, options: unknown) => { opened.push([page, options]); return true },
    requestSettingsClose: async () => state.answer
  }

  const window = {
    ...(shell ? { atumWorkCommands: { run: () => true, ...(commands ? s2 : {}) } } : {}),
    history: {
      state: { __TSR_index: 3, key: 'k3', __TSR_key: 'k3' } as Record<string, unknown>,
      pushState(state: Record<string, unknown>, _title: string, path: string) {
        window.history.state = state
        pushed.push(path)
        current = { key: `pushed-${pushed.length}` }
        entries.push(current)
      }
    },
    navigation: {
      get currentEntry() { return current },
      entries: () => entries,
      traverseTo(key: string) {
        traversed.push(key)
        current = entries.find(each => each.key === key)!
      }
    }
  }

  return {
    window, pushed, traversed, opened,
    get answer() { return state.answer },
    set answer(value: unknown) { state.answer = value }
  }
}

describe('Settings › Work routing scripts (they run in the Work page)', () => {
  it('routes in place through T3’s history in Atum’s Work shell, after the entry it leaves', async () => {
    const page = workPage({ shell: true })

    expect(await runInNewContext(workSettingsRouteScript('chat'), { window: page.window })).toEqual({ entry: 'thread-1', routed: true })
    expect(page.pushed).toEqual(['/settings/chat'])
    // The next index in T3's own history, so T3's Back reads it as one step.
    expect(page.window.history.state.__TSR_index).toBe(4)
  })

  it('leaves an older or foreign page alone, so the host loads the route instead', async () => {
    const page = workPage({ shell: false })

    expect(await runInNewContext(workSettingsRouteScript('chat'), { window: page.window })).toEqual({ entry: 'thread-1', routed: false })
    expect(page.pushed).toEqual([])
  })

  it('S2/S3: the guest’s own command takes the page with an explicit machine; a declined command lets the host load it', async () => {
    const page = workPage({ shell: true, commands: true })

    expect(await runInNewContext(workSettingsRouteScript('providers', { machine: 'local', instance: 'kiro' }), { window: page.window }))
      .toEqual({ entry: 'thread-1', routed: true })
    expect(page.opened).toEqual([['providers', { machine: 'local', instance: 'kiro' }]])
    expect(page.pushed).toEqual([])

    page.window.atumWorkCommands!.openSettings = async () => false
    expect(await runInNewContext(workSettingsRouteScript('general'), { window: page.window })).toEqual({ entry: 'thread-1', routed: false })
  })

  it('S2: the close request answers only what the guest answers, and nothing on a runtime without it', async () => {
    const page = workPage({ shell: true, commands: true })

    page.answer = 'declined'
    expect(await runInNewContext(WORK_SETTINGS_CLOSE_SCRIPT, { window: page.window })).toBe('declined')
    expect(await runInNewContext(WORK_SETTINGS_CLOSE_SCRIPT, { window: workPage({ shell: true }).window })).toBeNull()
    expect(await runInNewContext(WORK_SETTINGS_CLOSE_SCRIPT, { window: {} })).toBeNull()
  })

  it('returns to the entry while T3’s history still holds it, and only then', async () => {
    const page = workPage({ shell: true })
    await runInNewContext(workSettingsRouteScript('chat'), { window: page.window })

    expect(runInNewContext(workEntryReturnScript('thread-1'), { window: page.window })).toBe(true)
    expect(page.traversed).toEqual(['thread-1'])
    // Already there: nothing more to step.
    expect(runInNewContext(workEntryReturnScript('thread-1'), { window: page.window })).toBe(true)
    expect(page.traversed).toEqual(['thread-1'])
    expect(runInNewContext(workEntryReturnScript('gone'), { window: page.window })).toBe(false)
    expect(runInNewContext(workEntryReturnScript('thread-1'), { window: {} })).toBe(false)
  })

  it('counts only the view’s own origin’s Settings routes', () => {
    const origin = 'http://127.0.0.1:12345'

    expect(isWorkSettingsUrl(`${origin}/settings`, origin)).toBe(true)
    expect(isWorkSettingsUrl(`${origin}/settings/keybindings?x=1`, origin)).toBe(true)
    expect(isWorkSettingsUrl(`${origin}/settingsx`, origin)).toBe(false)
    expect(isWorkSettingsUrl(`${origin}/thread/settings`, origin)).toBe(false)
    expect(isWorkSettingsUrl('http://127.0.0.1:9/settings', origin)).toBe(false)
    expect(isWorkSettingsUrl('not a url', origin)).toBe(false)
  })
})
