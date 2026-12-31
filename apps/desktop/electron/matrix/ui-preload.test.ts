import { describe, expect, it, vi } from 'vitest'

import { CONSUMER_BROWSER_IPC } from '../../shared/browser/ipc'
import type { MatrixUiBridge } from '../../shared/matrix'
import { MATRIX_AGENT_SOURCES_IPC } from '../../shared/matrix-agent-sources'
import { MATRIX_CLIPBOARD_IPC } from '../../shared/matrix-clipboard'
import { MATRIX_INVITE_LINK_IPC } from '../../shared/matrix-invite-link'
import { MATRIX_KEEP_AWAKE, type MatrixKeepAwakeBridge } from '../../shared/matrix-keep-awake'
import { MATRIX_LOGIN_STARTUP, type MatrixLoginStartupBridge } from '../../shared/matrix-login-startup'
import { MATRIX_MESSAGE_LINK_IPC } from '../../shared/matrix-message-link'
import { MATRIX_NATIVE_APPS } from '../../shared/matrix-native-apps'
import { MATRIX_PAGES_IPC } from '../../shared/matrix-pages'
import { MATRIX_PERMISSIONS_IPC } from '../../shared/matrix-permissions'
import { MATRIX_WINDOW_CHANNELS } from '../../shared/matrix-window'

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}))

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: {
    invoke: electron.invoke,
    on: electron.on,
    removeListener: electron.removeListener
  }
}))

import './ui-preload'

function bridge(): MatrixUiBridge {
  return electron.exposeInMainWorld.mock.calls.find(([name]) => name === 'atumMatrix')?.[1] as MatrixUiBridge
}

describe('Matrix UI preload window appearance', () => {
  it('forwards only the closed window-failure diagnostic', () => {
    electron.invoke.mockClear()
    bridge().windowFailureDiagnostic!({
      source: 'connectHermes',
      code: 'matrix_agent_unavailable',
      retryable: true
    })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', {
      kind: 'windowFailureDiagnostic',
      value: { source: 'connectHermes', code: 'matrix_agent_unavailable', retryable: true }
    })
  })

  it('forwards only the agent principal for the read-only service status', async () => {
    electron.invoke.mockClear()
    const principal = '00000000-0000-4000-8000-11e594f48195'
    await bridge().cloudAgent!({ action: 'serviceStatus', principal })
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'cloudAgent', action: 'serviceStatus', principal }]
    ])
  })

  it('forwards only the chosen room/event Stop target; native owns principal, route and request ID', async () => {
    electron.invoke.mockClear()

    const input = {
      action: 'stopTurn' as const,
      roomId: '!room:test',
      eventId: '$event',
      principal: 'other',
      requestId: 'renderer',
      url: 'https://wrong.test',
      token: 'renderer'
    }

    await bridge().cloudAgent!(input)
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'cloudAgent', action: 'stopTurn', roomId: '!room:test', eventId: '$event' }]
    ])
  })
  it('forwards the exact scheduled Stop without renderer-supplied authority', async () => {
    electron.invoke.mockClear()
    const schedule = { job: 'same-job', execution: 'fire-a' }
    const input = { action: 'stopSchedule' as const, roomId: '!room:test', schedule, principal: 'other', requestId: 'renderer' }
    await bridge().cloudAgent!(input)
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'cloudAgent', action: 'stopSchedule', roomId: '!room:test', schedule }]
    ])
  })
  it('forwards only the trial versions shown; native reads the owner, the offer route and the request ID', async () => {
    electron.invoke.mockClear()

    const input = {
      action: 'trialAccept' as const,
      offerVersion: 4,
      disclosureVersion: 3,
      requestId: 'renderer',
      ownerUserId: '@other:test'
    }

    await bridge().cloudAgent!(input)
    await bridge().cloudAgent!({ action: 'readerEnroll' })
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'cloudAgent', action: 'trialAccept', offerVersion: 4, disclosureVersion: 3 }],
      ['matrix:ui', { kind: 'cloudAgent', action: 'readerEnroll' }]
    ])
  })
  it('omits retired local execution, listening, prompt, and Mac-setup preload members', () => {
    const exposed = bridge() as unknown as Record<string, unknown>

    for (const retired of [
      'listenHermes',
      'setContinuousListening',
      'stopListeningHermes',
      'respondHermes',
      'configureHermes',
      'modelCatalog',
      'selectModelRoute'
    ]) {
      expect(exposed[retired]).toBeUndefined()
    }

    expect((exposed.subscriptions as Record<string, unknown>).catalog).toBeUndefined()
    expect((exposed.agentHome as Record<string, unknown>).prepare).toBeUndefined()
    expect((exposed.executionPolicy as Record<string, unknown>).save).toBeUndefined()
    expect((exposed.executionPolicy as Record<string, unknown>).turnOff).toBeUndefined()
  })
  it('forwards only the agent and the Proton count for a daily cap write', async () => {
    electron.invoke.mockClear()
    // Renderer extras never cross: native main finds the account, the route and the request ID.
    await bridge().modelDestinations!.cap('00000000-0000-4000-8000-11e594f48195', 0)
    expect(electron.invoke.mock.calls).toEqual([
      [
        'matrix:ui',
        {
          kind: 'modelDestinations',
          action: 'cap',
          agentPrincipal: '00000000-0000-4000-8000-11e594f48195',
          dailyProtons: 0
        }
      ]
    ])
  })
  it("forwards only the shell's appearance choice on its own fixed channel", async () => {
    electron.invoke.mockClear()
    await bridge().setWindowAppearance!('dark')
    expect(electron.invoke.mock.calls).toEqual([[MATRIX_WINDOW_CHANNELS.setAppearance, 'dark']])
  })
})

describe('Matrix UI preload app-bot intake', () => {
  it('forwards catalog metadata, draft identity and declared field values on fixed operations', async () => {
    electron.invoke.mockClear()
    const apps = bridge().apps!
    const appId = '00000000-0000-4000-8000-11e594f48195'

    const intakeTarget = {
      appVersionId: appId, profile: 'atum.app-intake-direct/1', locale: 'vi',
      owner: { userId: '@owner:test', deviceId: 'TEST' }
    }

    const intakeDraft = { schemaRevision: 'revision-1', sessionId: appId }
    const intakeLifetime = appId
    await apps.botIntakeSetup(appId, intakeTarget)
    await apps.botIntakeBegin(appId, intakeTarget, intakeLifetime)
    await apps.botIntakeStatus(appId, intakeTarget, intakeLifetime)
    await apps.botIntakeSubmit(appId, { preferred_name: 'Minh' }, intakeTarget, intakeDraft, intakeLifetime)
    await apps.botIntakeCancel(intakeLifetime)

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'appBotIntakeSetup', appId, intakeTarget }],
      ['matrix:ui', { kind: 'appBotIntakeBegin', appId, intakeTarget, intakeLifetime }],
      ['matrix:ui', { kind: 'appBotIntakeStatus', appId, intakeTarget, intakeLifetime }],
      ['matrix:ui', { kind: 'appBotIntakeSubmit', appId, values: { preferred_name: 'Minh' }, intakeTarget, intakeDraft, intakeLifetime }],
      ['matrix:ui', { kind: 'appBotIntakeCancel', intakeLifetime }]
    ])
  })

  it('forwards only the app and exact Matrix event identity for bot-api media', async () => {
    electron.invoke.mockClear()

    const input = {
      appId: '00000000-0000-4000-8000-11e594f48195',
      roomId: '!moon:test',
      eventId: '$photo'
    }

    await bridge().apps!.botApiMedia(input)

    expect(electron.invoke.mock.calls).toEqual([['matrix:ui', { kind: 'appBotMedia', ...input }]])
  })

  // Review R1 P1-5: the management dialog's binding crosses IPC with Disconnect and Withdraw.
  it('carries the dialog binding with Disconnect and Withdraw, and reads the connection on its own kind', async () => {
    electron.invoke.mockClear()
    const appId = '00000000-0000-4000-8000-11e594f48195'
    const expect_ = { scope: 'acct:1', userId: '@o:test', deviceId: 'D', roomId: '!r:test', appVersionId: 'v1' }
    const apps = bridge().apps!

    await apps.connection(appId, 'disconnect', { expect: expect_ })
    await apps.connection(appId, 'confirm', { expect: expect_, panelFlowId: 'first' })
    await apps.botRevoke(appId, expect_)
    await apps.botRevoke(appId)
    await apps.connectionStatus!(appId)

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'appConnection', appId, action: 'disconnect', expect: expect_ }],
      ['matrix:ui', { kind: 'appConnection', appId, action: 'confirm', expect: expect_, panelFlowId: 'first' }],
      ['matrix:ui', { kind: 'appBotRevoke', appId, expect: expect_ }],
      ['matrix:ui', { kind: 'appBotRevoke', appId }],
      ['matrix:ui', { kind: 'appConnectionStatus', appId }]
    ])
  })
})

describe('Matrix UI preload consumer browser bridge', () => {
  it('exposes one fixed clipboard write that carries only the text', async () => {
    electron.invoke.mockClear()
    const clipboard = bridge().clipboard!
    expect(Object.keys(clipboard)).toEqual(['writeText'])
    await clipboard.writeText('Here is a plan.')
    expect(electron.invoke.mock.calls).toEqual([[MATRIX_CLIPBOARD_IPC.write, 'Here is a plan.']])
  })
  it('exposes only pending/live identifier targets for native message links', async () => {
    electron.invoke.mockClear()
    electron.on.mockClear()
    electron.removeListener.mockClear()
    const listener = vi.fn()
    const links = bridge().messageLinks!
    const unsubscribe = links.subscribe(listener)
    const receive = electron.on.mock.calls.find(([name]) => name === MATRIX_MESSAGE_LINK_IPC.opened)?.[1]

    const target = {
      companyId: '00000000-0000-4000-8000-4423c334534f',
      roomId: '!general:atum.example',
      eventId: '$message'
    }

    receive({}, target)
    expect(listener).toHaveBeenCalledExactlyOnceWith(target)
    await links.takePending()
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_MESSAGE_LINK_IPC.pending)
    unsubscribe()
    expect(electron.removeListener).toHaveBeenCalledWith(MATRIX_MESSAGE_LINK_IPC.opened, receive)
  })
  it('hands native invite tokens through the process-local channel only', async () => {
    electron.invoke.mockClear()
    electron.on.mockClear()
    electron.removeListener.mockClear()
    const listener = vi.fn()
    const links = bridge().inviteLinks!
    const unsubscribe = links.subscribe(listener)
    const receive = electron.on.mock.calls.find(([name]) => name === MATRIX_INVITE_LINK_IPC.opened)?.[1]
    const token = 'A'.repeat(43)

    receive({}, token)
    expect(listener).toHaveBeenCalledExactlyOnceWith(token)
    await links.takePending()
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_INVITE_LINK_IPC.pending)
    unsubscribe()
    expect(electron.removeListener).toHaveBeenCalledWith(MATRIX_INVITE_LINK_IPC.opened, receive)
  })
  it('exposes passive local permissions and fixed pane keys without grant or executor authority', async () => {
    electron.invoke.mockClear()
    const permissions = bridge().permissions!
    expect(Object.keys(permissions).sort()).toEqual(['openSettings', 'relaunch', 'status', 'watch'])
    await permissions.status()
    await permissions.openSettings('microphone')
    await permissions.relaunch!()
    expect(electron.invoke.mock.calls).toEqual([
      [MATRIX_PERMISSIONS_IPC.status],
      [MATRIX_PERMISSIONS_IPC.settings, 'microphone'],
      [MATRIX_PERMISSIONS_IPC.relaunch]
    ])
  })
  it('exposes account-wide sources without an account or assistant selector', async () => {
    electron.invoke.mockClear()
    electron.on.mockClear()
    electron.removeListener.mockClear()
    const sources = bridge().agentSources!
    expect(Object.keys(sources).sort()).toEqual(['enable', 'presented', 'read', 'set', 'subscribe'])
    await sources.presented?.()
    await sources.read()
    await sources.set('team_spaces', false)
    await sources.enable?.(['folders', 'messages'])
    expect(electron.invoke.mock.calls).toEqual([
      [MATRIX_AGENT_SOURCES_IPC.presented],
      [MATRIX_AGENT_SOURCES_IPC.read],
      [MATRIX_AGENT_SOURCES_IPC.set, 'team_spaces', false],
      [MATRIX_AGENT_SOURCES_IPC.set, ['folders', 'messages'], true]
    ])

    // A change announcement carries nothing from main; the listener just re-reads.
    const listener = vi.fn()
    const stop = sources.subscribe!(listener)
    const [[channel, receive]] = electron.on.mock.calls as unknown as [[string, (...args: unknown[]) => void]]
    expect(channel).toBe(MATRIX_AGENT_SOURCES_IPC.changed)
    receive({}, { private: 'payload' })
    expect(listener).toHaveBeenCalledExactlyOnceWith()
    stop()
    expect(electron.removeListener).toHaveBeenCalledWith(MATRIX_AGENT_SOURCES_IPC.changed, receive)
  })
  it('removes secret-returning recoveryKey and direct approval routes and exposes only securitySheet open/cancel', async () => {
    electron.invoke.mockClear()
    const b = bridge() as unknown as Record<string, unknown>
    expect(b.recoveryKey).toBeUndefined()
    expect(b.approval).toBeUndefined()

    const sheet = bridge().securitySheet!
    expect(Object.keys(sheet).sort()).toEqual(['cancel', 'open'])
    await sheet.open({ kind: 'recoveryWriteDown' })
    await sheet.cancel()
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'securitySheetOpen', intent: { kind: 'recoveryWriteDown' } }],
      ['matrix:ui', { kind: 'securitySheetCancel' }]
    ])
  })
  it("exposes first learning plus the legacy answers, carrying only the chat and the window's language", async () => {
    electron.invoke.mockClear()
    const firstRun = bridge().firstRun!
    expect(Object.keys(firstRun).sort()).toEqual(['allow', 'decline', 'finish', 'start'])
    await firstRun.start({ roomId: '!atum:test', locale: 'en', ending: 'dismissed' })
    await firstRun.allow({ locale: 'vi' })
    await firstRun.allow({ roomId: '!atum:test', locale: 'en' })
    await firstRun.decline()
    await firstRun.finish()
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'firstRunStart', locale: 'en', ending: 'dismissed', roomId: '!atum:test' }],
      ['matrix:ui', { kind: 'firstRunAllow', locale: 'vi' }],
      ['matrix:ui', { kind: 'firstRunAllow', locale: 'en', roomId: '!atum:test' }],
      ['matrix:ui', { kind: 'firstRunDecline' }],
      ['matrix:ui', { kind: 'firstRunFinish' }]
    ])
  })
  it('tags only explicit first-run Google reads and consent with the account language', async () => {
    electron.invoke.mockClear()
    const google = bridge().googleConnections!
    const context = { origin: 'first_run' as const, locale: 'vi' as const }
    await google.status(context)
    await google.connect('google', context)
    await google.connectReadOnly!({ services: ['gmail', 'drive'], expectedRevision: 4 }, context)
    await google.connectReadOnly!({ services: ['calendar'] })
    await google.disconnectAccount!(4)
    await google.status()
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:google-connections:request', { kind: 'status', context }],
      ['matrix:google-connections:request', { kind: 'connect', grant: 'google', context }],
      ['matrix:google-connections:request', { kind: 'connect-read-only', services: ['gmail', 'drive'], expectedRevision: 4, context }],
      ['matrix:google-connections:request', { kind: 'connect-read-only', services: ['calendar'] }],
      ['matrix:google-connections:request', { kind: 'disconnect-account', expectedRevision: 4 }],
      ['matrix:google-connections:request', { kind: 'status' }]
    ])
  })
  it('reads Google write proposals and sends a card action on their own channel, exactly as given', async () => {
    electron.invoke.mockClear()
    const input = { proposalId: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b', digest: 'd'.repeat(64), action: 'approve' as const }
    await bridge().googleConnections!.writeProposals!()
    await bridge().googleConnections!.writeProposalAction!(input)
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:google-connections:write-proposals', { kind: 'list' }],
      ['matrix:google-connections:write-proposals', { kind: 'action', input }]
    ])
  })
  it('exposes named wallet reads without a principal, URL, credential or purchase method', async () => {
    electron.invoke.mockClear()
    const wallet = bridge().wallet!
    expect(Object.keys(wallet).sort()).toEqual(['history', 'refresh'])
    await wallet.refresh()
    await wallet.history('opaque_cursor')
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'walletRefresh' }],
      ['matrix:ui', { kind: 'walletHistory', before: 'opaque_cursor' }]
    ])
  })
  it('exposes only bound profile read/edit operations, never an SDK command or target user ID', async () => {
    const profiles = bridge().profiles!
    expect(Object.keys(profiles).sort()).toEqual(['change', 'close', 'member', 'open', 'read'])
    await profiles.read({ kind: 'human' })
    await profiles.open({ kind: 'human' })
    await profiles.change('editor', { kind: 'remove' })
    await profiles.close('editor')
    await profiles.member('@linh:test')
    expect(electron.invoke).toHaveBeenCalledWith('matrix:profiles:read', { kind: 'human' })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:profiles:open', { kind: 'human' })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:profiles:change', 'editor', { kind: 'remove' })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:profiles:close', 'editor')
    expect(electron.invoke).toHaveBeenCalledWith('matrix:profiles:member', '@linh:test')
  })
  it('publishes the Company Desktop adapter over one closed request', async () => {
    electron.invoke.mockClear()
    electron.invoke.mockResolvedValue({ ok: true, value: {} })
    const companyDesktop = bridge().companyDesktop as Record<string, (...args: unknown[]) => unknown>

    expect(Object.keys(companyDesktop).sort()).toEqual([
      'commandBoard',
      'configureAI',
      'correctProjectBrain',
      'createOrder',
      'ensurePrivateCos',
      'fundFromMember',
      'listBoard',
      'openBoardAttachment',
      'openCitation',
      'openOrder',
      'readAI',
      'readBoardActivity',
      'readBoardCard',
      'readBoardView',
      'readOrder',
      'readPacks',
      'readPendingFund',
      'readPrivateCos',
      'readPrivateCosCapability',
      'readPrivateCosReceipt',
      'readProjectBrain',
      'readWallet',
      'searchBoard',
      'stopPrivateCos'
    ])
    await companyDesktop.readWallet!('00000000-0000-4000-8000-61b0206ddea9')
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', {
      kind: 'company-desktop',
      companyDesktop: { action: 'read-wallet', companyId: '00000000-0000-4000-8000-61b0206ddea9' }
    })
  })

  it('keeps company avatar media on the closed Company IPC surface', async () => {
    electron.invoke.mockClear()
    const companies = bridge().companies!
    const photo = { type: 'image/png' as const, bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]) }

    expect(Object.keys(companies).sort()).toEqual([
      'avatar', 'boardWaveA', 'native', 'open', 'pending', 'request', 'scheduledPosts', 'search', 'uploadAvatar'
    ])
    await companies.uploadAvatar!(photo)
    await companies.avatar!('!company:matrix.test')
    // Teamspace Wave A board: one fixed kind; main validates the closed command.
    const waveA = { companyId: '00000000-0000-4000-8000-00000000c0de', command: { operation: 'views' as const } }
    await companies.boardWaveA!.call(waveA)
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'company-avatar-upload', photo }],
      ['matrix:ui', { kind: 'company-avatar-read', roomId: '!company:matrix.test' }],
      ['matrix:ui', { kind: 'company-board-wave-a', companyBoardWaveA: waveA }]
    ])
  })
  it('exposes the device-local login choice only through fixed UI preload operations', async () => {
    const startup = electron.exposeInMainWorld.mock.calls.find(([name]) => name === 'atumLoginStartup')?.[1] as
      | MatrixLoginStartupBridge
      | undefined

    expect(startup).toBeDefined()
    await startup!.status()
    await startup!.setEnabled(true)
    await startup!.setEnabled(false)
    await startup!.openSettings()
    await startup!.acknowledge()
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_LOGIN_STARTUP.status)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_LOGIN_STARTUP.enabled, true)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_LOGIN_STARTUP.enabled, false)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_LOGIN_STARTUP.openSettings)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_LOGIN_STARTUP.acknowledge)
  })
  it('exposes the one device-local keep-awake choice on fixed operations', async () => {
    const keepAwake = electron.exposeInMainWorld.mock.calls.find(([name]) => name === 'atumKeepAwake')?.[1] as
      | MatrixKeepAwakeBridge
      | undefined

    expect(keepAwake).toBeDefined()
    await keepAwake!.status()
    await keepAwake!.setEnabled(true)
    await keepAwake!.setEnabled(false)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_KEEP_AWAKE.status)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_KEEP_AWAKE.enabled, true)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_KEEP_AWAKE.enabled, false)
  })
  it('exposes only inventory, opaque launch, cleanup, fixed readiness and arrangement settings', async () => {
    const native = bridge().nativeApps!
    expect(Object.keys(native).sort()).toEqual([
      'end',
      'launch',
      'list',
      'onEnded',
      'openArrangementSettings',
      'readiness'
    ])
    const listener = vi.fn()
    const stop = native.onEnded(listener)
    const handler = electron.on.mock.calls.find(([name]) => name === MATRIX_NATIVE_APPS.ended)?.[1]
    handler({}, 'operation-1')
    expect(listener).toHaveBeenCalledWith('operation-1')
    await native.list(true)
    await native.readiness('!selected:test', true)
    const request = { appId: 'opaque', requestId: 'operation-1', mode: 'normal' as const }
    await native.launch(request)
    await native.end(request.requestId)
    await native.openArrangementSettings()
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_NATIVE_APPS.list, true)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_NATIVE_APPS.readiness, '!selected:test', true)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_NATIVE_APPS.launch, request)
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_NATIVE_APPS.end, 'operation-1')
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_NATIVE_APPS.settings)
    stop()
    expect(electron.removeListener).toHaveBeenCalledWith(MATRIX_NATIVE_APPS.ended, handler)
  })
  it('exposes only scoped pet reads and revision-fenced writes, without credentials or paths', async () => {
    const pets = bridge().pets!
    const target = { scope: 'account:1', agent: 'agent-a' }
    const pet = { ref: { kind: 'bundled' as const, slug: 'gigi' }, enabled: false, scale: 1 }
    expect(Object.keys(pets).sort()).toEqual([
      'adoptPending',
      'beginVisit',
      'cancel',
      'catalog',
      'choosePhoto',
      'diagnostic',
      'discardPending',
      'generate',
      'hatch',
      'onHatchProgress',
      'read',
      'recovery',
      'retryPending',
      'write'
    ])
    await pets.read(target)
    await pets.catalog(target)
    await pets.beginVisit(target)
    await pets.write(target, 4, pet)
    await pets.choosePhoto()
    await pets.generate({ target, operationId: '00000000-0000-4000-8000-232a373eb43a', prompt: 'a dog', count: 1 })
    await pets.hatch({
      target,
      operationId: '00000000-0000-4000-8000-232a373eb43a',
      token: 'drafts',
      index: 0,
      displayName: 'Daisy',
      description: 'A dog',
      quote: {
        kind: 'offer',
        id: '00000000-0000-4000-8000-232a373eb43a',
        version: 1,
        priceMicroProtons: 65_000_000_000
      }
    })
    await pets.adoptPending(target)
    await pets.recovery(target)
    await pets.retryPending(target)
    await pets.discardPending(target)
    await pets.cancel('00000000-0000-4000-8000-232a373eb43a')
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', { kind: 'petRead', target })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', { kind: 'petCatalog', target })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', { kind: 'petVisit', target })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', { kind: 'petRecovery', target })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', { kind: 'petRetryPending', target })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', { kind: 'petDiscardPending', target })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', { kind: 'petWrite', target, revision: 4, pet })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', { kind: 'petPhoto' })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', {
      kind: 'petGenerate',
      input: { target, operationId: '00000000-0000-4000-8000-232a373eb43a', prompt: 'a dog', count: 1 }
    })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', {
      kind: 'petHatch',
      input: {
        target,
        operationId: '00000000-0000-4000-8000-232a373eb43a',
        token: 'drafts',
        index: 0,
        displayName: 'Daisy',
        description: 'A dog',
        quote: {
          kind: 'offer',
          id: '00000000-0000-4000-8000-232a373eb43a',
          version: 1,
          priceMicroProtons: 65_000_000_000
        }
      }
    })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', { kind: 'petAdoptPending', target })
    expect(electron.invoke).toHaveBeenCalledWith('matrix:ui', {
      kind: 'petCancel',
      operationId: '00000000-0000-4000-8000-232a373eb43a'
    })
  })
  it('sends a companion diagnostic as one closed value, and a refused send never reaches the page', async () => {
    const line = {
      event: 'start' as const,
      reason: 'remount' as const,
      restore: 'saved' as const,
      agent: 'agent-a',
      work: 'idle' as const,
      pose: 'idle' as const,
      surface: 'floor' as const,
      x: 3,
      window: 'focused' as const,
      repeats: 0
    }

    electron.invoke.mockClear()
    electron.invoke.mockRejectedValueOnce(new Error('matrix_ipc_denied'))
    expect(bridge().pets!.diagnostic!(line)).toBeUndefined()
    await Promise.resolve()
    expect(electron.invoke.mock.calls).toEqual([['matrix:ui', { kind: 'petDiagnostic', value: line }]])
  })
  it('sends the create sheet’s handle line fire-and-forget, and a refusal never reaches the sheet', async () => {
    const line = { source: 'typed' as const, check: 'taken' as const, outcome: 'claimed_other' as const }

    electron.invoke.mockClear()
    electron.invoke.mockRejectedValueOnce(new Error('matrix_ipc_denied'))
    expect(bridge().aliases!.diagnostic!(line)).toBeUndefined()
    await Promise.resolve()
    expect(electron.invoke.mock.calls).toEqual([['matrix:ui', { kind: 'aliasDiagnostic', value: line }]])
  })
  it('maps only native page view controls, never the scoped pages API', async () => {
    const pages = bridge().pages!
    const onState = vi.fn()
    const stop = pages.onState(onState)
    const stateHandler = electron.on.mock.calls.find(([name]) => name === MATRIX_PAGES_IPC.state)?.[1]

    stateHandler({}, { viewId: 'page-1', status: 'ready' })
    expect(onState).toHaveBeenCalledWith({ viewId: 'page-1', status: 'ready' })

    await pages.open({ page: 'scheduled', locale: 'en', appearance: 'light' })
    await pages.setBounds({ viewId: 'page-1', bounds: { x: 1, y: 2, width: 3, height: 4 } })
    await pages.setVisibility({ viewId: 'page-1', visible: true, overlayActive: false })
    await pages.focus('page-1')
    await pages.close('page-1')

    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_PAGES_IPC.open, {
      page: 'scheduled',
      locale: 'en',
      appearance: 'light'
    })
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_PAGES_IPC.bounds, {
      viewId: 'page-1',
      bounds: { x: 1, y: 2, width: 3, height: 4 }
    })
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_PAGES_IPC.visibility, {
      viewId: 'page-1',
      visible: true,
      overlayActive: false
    })
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_PAGES_IPC.focus, 'page-1')
    expect(electron.invoke).toHaveBeenCalledWith(MATRIX_PAGES_IPC.close, 'page-1')
    expect(Object.keys(pages).sort()).toEqual(['close', 'focus', 'onState', 'open', 'setBounds', 'setVisibility'])

    stop()
    expect(electron.removeListener).toHaveBeenCalledWith(MATRIX_PAGES_IPC.state, stateHandler)
  })

  it('exposes only the existing consumer-browser prepare/release and event operations', async () => {
    electron.invoke.mockClear()
    const consumerBrowser = bridge().consumerBrowser
    const popup = vi.fn()
    const notice = vi.fn()

    expect(consumerBrowser).toBeDefined()
    expect(Object.keys(consumerBrowser!).sort()).toEqual(['onNotice', 'onPopup', 'prepare', 'release'])
    const stopPopup = consumerBrowser!.onPopup(popup)
    const stopNotice = consumerBrowser!.onNotice(notice)
    const popupHandler = electron.on.mock.calls.find(([name]) => name === CONSUMER_BROWSER_IPC.popup)?.[1]
    const noticeHandler = electron.on.mock.calls.find(([name]) => name === CONSUMER_BROWSER_IPC.state)?.[1]
    popupHandler({}, { sourceWebContentsId: 7, url: 'https://example.com/' })
    noticeHandler({}, { sourceWebContentsId: 7, type: 'navigation_blocked' })

    expect(popup).toHaveBeenCalledWith({ sourceWebContentsId: 7, url: 'https://example.com/' })
    expect(notice).toHaveBeenCalledWith({ sourceWebContentsId: 7, type: 'navigation_blocked' })

    await consumerBrowser!.prepare({ partition: 'atum-consumer-browser-tab-1', url: 'https://example.com/' })
    await consumerBrowser!.release('atum-consumer-browser-tab-1')
    expect(electron.invoke).toHaveBeenNthCalledWith(1, CONSUMER_BROWSER_IPC.prepare, {
      partition: 'atum-consumer-browser-tab-1',
      url: 'https://example.com/'
    })
    expect(electron.invoke).toHaveBeenNthCalledWith(2, CONSUMER_BROWSER_IPC.release, 'atum-consumer-browser-tab-1')

    stopPopup()
    stopNotice()
    expect(electron.removeListener).toHaveBeenCalledWith(CONSUMER_BROWSER_IPC.popup, popupHandler)
    expect(electron.removeListener).toHaveBeenCalledWith(CONSUMER_BROWSER_IPC.state, noticeHandler)
  })
})

describe('Matrix UI preload open-source licences', () => {
  it('asks main for the packaged notice with nothing but the window title', async () => {
    electron.invoke.mockClear()
    await bridge().openSourceNotices!('Open-source licences')
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'openSourceNotices', title: 'Open-source licences' }]
    ])
  })
})

it('Drive import forwards only bare chooser intent and opaque plan IDs on the existing channel', async () => {
  electron.invoke.mockClear()
  const drive = bridge().drive!
  const planId = '00000000-0000-4000-8000-11e594f48195'
  await drive.importPlan!()
  await drive.importRun!(planId)
  await drive.importCancel!(planId)
  expect(electron.invoke.mock.calls).toEqual([
    ['matrix:drive:request', { kind: 'importPlan' }],
    ['matrix:drive:request', { kind: 'importRun', planId }],
    ['matrix:drive:request', { kind: 'importCancel', planId }]
  ])
})

it('forwards cacheRoster on its dedicated bridge method using the existing command channel', async () => {
  electron.invoke.mockClear()
  const rows = [{ roomId: '!chat:test', slot: 'chat' as const, name: 'Lan' }]

  await bridge().cacheRoster!(rows)
  expect(electron.invoke.mock.calls).toEqual([
    ['matrix:ui', { kind: 'command', command: { kind: 'cacheRoster', rows } }]
  ])
})

describe('Matrix UI preload bot-comms bridges (MSG-SLICE-4 & MSG-SLICE-5)', () => {
  it('forwards only closed fields and optional userId+deviceId fence, stripping stray authority fields', async () => {
    electron.invoke.mockClear()
    const assistantId = '00000000-0000-4000-8000-aaaaaaaa1111'

    const identity = { userId: '@alice:test', deviceId: 'DEV_A', accessToken: 'leak' } as unknown as {
      userId: string
      deviceId: string
    }

    await bridge().agentAttribution!.lookup(['@agent-0123456789abcdef0123:test'], identity)
    await bridge().guestIntro!.list(assistantId, identity)
    await bridge().guestIntro!.send(
      {
        assistantId,
        mxid: '@bob:test',
        monthlyMicroUsd: 5_000_000,
        introMessage: 'Hello',
        token: 'renderer-leak',
        url: 'https://evil.test'
      } as never,
      identity
    )
    await bridge().peerBots!.request(
      {
        action: 'propose',
        assistantId,
        requestId: 'req-1',
        peerOwnerMxid: '@bob:test',
        dailyTurns: 20,
        maxDepth: 3,
        scope: 'calendar',
        peerScope: 'forbidden-leak',
        owner: 'forged'
      } as never,
      identity
    )

    expect(electron.invoke.mock.calls).toEqual([
      [
        'matrix:ui',
        {
          kind: 'agent-attribution',
          mxids: ['@agent-0123456789abcdef0123:test'],
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'guest-list',
          assistantId,
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'guest-intro',
          input: {
            assistantId,
            mxid: '@bob:test',
            monthlyMicroUsd: 5_000_000,
            introMessage: 'Hello'
          },
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'peer-bots',
          input: {
            action: 'propose',
            assistantId,
            requestId: 'req-1',
            peerOwnerMxid: '@bob:test',
            dailyTurns: 20,
            maxDepth: 3,
            scope: 'calendar'
          },
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ]
    ])
  })

  it('forwards account-level Work consent requests cleanly and strips extra renderer fields', async () => {
    electron.invoke.mockClear()
    const work = bridge().work!

    await work.readAccountConsent!()
    await work.setAccountConsent!({ alsoWhenScheduled: true, resumePlan: 'opencode-go', owner: 'forged' } as never)
    await work.revokeAccountConsent!()

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:work:request', { kind: 'readAccountConsent' }],
      ['matrix:work:request', { kind: 'setAccountConsent', input: { alsoWhenScheduled: true, resumePlan: 'opencode-go' } }],
      ['matrix:work:request', { kind: 'revokeAccountConsent' }]
    ])
  })

  it('forwards Team Space People & Roles requests on closed envelopes and strips extra renderer fields', async () => {
    electron.invoke.mockClear()
    const companyPeopleRoles = bridge().companyPeopleRoles!
    const companyId = '11111111-1111-4111-8111-1111111111aa'
    const memberRef = 'A'.repeat(43)
    const managerRef = 'B'.repeat(43)

    await companyPeopleRoles.read(companyId, { userId: '@alice:test', deviceId: 'DEV_A', extra: 'forged' } as never)
    await companyPeopleRoles.updateDescription(
      {
        companyId,
        memberRef,
        expectedRevision: 2,
        title: 'Engineering Manager',
        reportsTo: managerRef,
        role: 'owner',
        url: 'https://evil.test'
      } as never,
      { userId: '@alice:test', deviceId: 'DEV_A' }
    )

    expect(electron.invoke.mock.calls).toEqual([
      [
        'matrix:ui',
        {
          kind: 'company-people-roles-read',
          companyId,
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'company-people-roles-update',
          input: {
            companyId,
            memberRef,
            expectedRevision: 2,
            title: 'Engineering Manager',
            reportsTo: managerRef
          },
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ]
    ])
  })

  it('forwards personal contacts requests with closed fields only and strips extra renderer fields', async () => {
    electron.invoke.mockClear()
    const contacts = bridge().contacts!
    const contactId = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'

    const identity = { userId: '@alice:test', deviceId: 'DEV_A', accessToken: 'leak' } as unknown as {
      userId: string
      deviceId: string
    }

    await contacts.list(identity)
    await contacts.read(contactId, identity)
    await contacts.save(
      {
        schemaVersion: 1,
        expectedBookRevision: 0,
        subject: { matrixUser: '@binh:test', state: 'active' } as never,
        alias: 'B\u00ecnh',
        requestId: 'forbidden-replay',
        owner: 'forged'
      } as never,
      identity
    )
    await contacts.update(
      contactId,
      {
        schemaVersion: 1,
        expectedRevision: 1,
        note: null,
        principal: 'leaked'
      } as never,
      identity
    )
    await contacts.remove(
      contactId,
      {
        schemaVersion: 1,
        expectedRevision: 2,
        ownerPrincipal: 'forged'
      } as never,
      identity
    )

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'contacts', op: 'list', identity: { userId: '@alice:test', deviceId: 'DEV_A' } }],
      [
        'matrix:ui',
        { kind: 'contacts', op: 'read', contactId, identity: { userId: '@alice:test', deviceId: 'DEV_A' } }
      ],
      [
        'matrix:ui',
        {
          kind: 'contacts',
          op: 'save',
          input: {
            schemaVersion: 1,
            expectedBookRevision: 0,
            subject: { matrixUser: '@binh:test' },
            alias: 'B\u00ecnh'
          },
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'contacts',
          op: 'update',
          contactId,
          input: {
            schemaVersion: 1,
            expectedRevision: 1,
            note: null
          },
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'contacts',
          op: 'remove',
          contactId,
          input: {
            schemaVersion: 1,
            expectedRevision: 2
          },
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ]
    ])
  })

  it('forwards only closed per-chat memory fields and rejects owner/extra fields (T6.7)', async () => {
    electron.invoke.mockClear()
    const chatMemory = bridge().chatMemory!
    const roomId = '!personal1:chat.example'
    const requestId = '11111111-1111-4111-8111-1111111111aa'
    const identity = { userId: '@alice:test', deviceId: 'DEV_A' }

    await chatMemory.list(identity)
    await chatMemory.readRoom(roomId, identity)
    const input = { v: 1, roomId, excluded: true, expectedGeneration: 0, requestId } as const

    for (const extra of [{ owner: 'forged' }, { extra: true }]) {
      expect(await chatMemory.set({ ...input, ...extra }, identity)).toEqual({ outcome: 'invalid' })
    }

    await chatMemory.set(input, identity)

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'chat-memory', op: 'list', identity: { userId: '@alice:test', deviceId: 'DEV_A' } }],
      [
        'matrix:ui',
        { kind: 'chat-memory', op: 'readRoom', roomId, identity: { userId: '@alice:test', deviceId: 'DEV_A' } }
      ],
      [
        'matrix:ui',
        {
          kind: 'chat-memory',
          op: 'set',
          input: {
            v: 1,
            roomId,
            excluded: true,
            expectedGeneration: 0,
            requestId
          },
          identity: { userId: '@alice:test', deviceId: 'DEV_A' }
        }
      ]
    ])
  })
})

describe('Matrix UI preload assistant reach bridge (D2, #1220 & #1229)', () => {
  it('forwards only closed fields and the userId+deviceId fence', async () => {
    electron.invoke.mockClear()

    const assistantId = '00000000-0000-4000-8000-aaaaaaaa1111'

    const identity = { userId: '@alice:test', deviceId: 'DEV_A', accessToken: 'leak' } as unknown as {
      userId: string
      deviceId: string
    }

    await bridge().assistantReach!.read(assistantId, identity)
    await bridge().assistantReach!.update(
      {
        assistantId,
        expectedRevision: 3,
        audienceMode: 'friends',
        contactsReach: true,
        contactMonthlyMicroUsd: 500_000,
        publicBio: 'leak'
      } as never,
      identity
    )
    await bridge().assistantReach!.block(
      { assistantId, visitorMxid: '@bob:test', blockAllAssistants: false, leaveRoom: false } as never,
      identity
    )
    const fence = { userId: '@alice:test', deviceId: 'DEV_A' }
    await bridge().assistantReach!.listBlocks(assistantId, fence)
    await bridge().assistantReach!.unblock({ assistantId, visitorMxid: '@bob:test' }, fence)
    await bridge().assistantReach!.unblock(
      { assistantId, visitorMxid: '@bob:test', unblockAllAssistants: true },
      fence
    )

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'assistant-reach', op: 'read', assistantId, identity: fence }],
      [
        'matrix:ui',
        {
          kind: 'assistant-reach',
          op: 'update',
          input: { assistantId, expectedRevision: 3, audienceMode: 'friends', contactsReach: true, contactMonthlyMicroUsd: 500_000 },
          identity: fence
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'assistant-reach',
          op: 'block',
          input: { assistantId, visitorMxid: '@bob:test', blockAllAssistants: false },
          identity: fence
        }
      ],
      ['matrix:ui', { kind: 'assistant-reach', op: 'list-blocks', assistantId, identity: fence }],
      [
        'matrix:ui',
        {
          kind: 'assistant-reach',
          op: 'unblock',
          input: { assistantId, visitorMxid: '@bob:test' },
          identity: fence
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'assistant-reach',
          op: 'unblock',
          input: { assistantId, visitorMxid: '@bob:test', unblockAllAssistants: true },
          identity: fence
        }
      ]
    ])
  })

  it('rejects malformed block reads, identities and unblock payloads before invoking IPC', async () => {
    electron.invoke.mockClear()

    const assistantId = '00000000-0000-4000-8000-aaaaaaaa1111'
    const identity = { userId: '@alice:test', deviceId: 'DEV_A' }

    const rejected = [
      { assistantId, visitorMxid: '@bob:test', leaveRoom: false },
      { assistantId, visitorMxid: '@bob:test', unblockAllAssistants: 'false' },
      { assistantId, visitorMxid: null },
      { assistantId, visitorMxid: identity.userId },
      { assistantId: 1, visitorMxid: '@bob:test' },
      { assistantId, visitorMxid: '@bob:test', blockAllAssistants: true },
      { assistantId, visitorMxid: '@bob:test', unblockAllAssistants: false, extra: 1 },
      null,
      ['@bob:test']
    ]

    for (const payload of rejected) {
      expect(await bridge().assistantReach!.unblock(payload as never, identity)).toEqual({ ok: false, code: 'invalid' })
    }

    const invalid = { ok: false, code: 'invalid' }
    expect(await bridge().assistantReach!.listBlocks('bad', identity)).toEqual(invalid)

    for (const bad of [null, false, { ...identity, extra: 1 }, { ...identity, deviceId: 1 }]) {
      expect(await bridge().assistantReach!.listBlocks(assistantId, bad as never)).toEqual(invalid)
      expect(await bridge().assistantReach!.unblock({ assistantId, visitorMxid: '@bob:test' }, bad as never)).toEqual(invalid)
    }

    expect(electron.invoke).not.toHaveBeenCalled()
  })

  it('exposes companyWork.teammate (read, Reply, Deny, Stop only; G-ACP HOLD) and designationTarget over IPC', async () => {
    electron.invoke.mockClear()
    const cw = bridge().companyWork!
    const companyId = 'c1111111-1111-4111-8111-a11111111111'
    const projectId = 'c2222222-2222-4222-8222-a22222222222'
    const reqId = 'c3333333-3333-4333-8333-a33333333333'

    expect(cw.teammate).toBeDefined()
    expect(cw.designationTarget).toBeDefined()
    // Binding Gate G-ACP HOLD: allowOnce and answer must never exist on preload bridge.
    expect('allowOnce' in cw.teammate!).toBe(false)
    expect('answer' in cw.teammate!).toBe(false)

    await cw.designationTarget!(companyId, projectId)
    await cw.teammate!.summary(companyId)
    await cw.teammate!.roster(companyId)
    await cw.teammate!.threads(companyId)
    await cw.teammate!.thread(companyId, 'thr_1')
    await cw.teammate!.diff(companyId, 'thr_1', 2)
    await cw.teammate!.reply(companyId, 'thr_1', 'hello', reqId)
    await cw.teammate!.deny(companyId, 'thr_1', 'req_1', reqId)
    await cw.teammate!.stop(companyId, 'thr_1', 'run_1', reqId)

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:company-work:request', { kind: 'designationTarget', companyId, companyProjectId: projectId }],
      ['matrix:company-work:request', { kind: 'teammateSummary', companyId }],
      ['matrix:company-work:request', { kind: 'teammateRoster', companyId }],
      ['matrix:company-work:request', { kind: 'teammateThreads', companyId }],
      ['matrix:company-work:request', { kind: 'teammateThread', companyId, threadId: 'thr_1' }],
      ['matrix:company-work:request', { kind: 'teammateDiff', companyId, threadId: 'thr_1', turn: 2 }],
      ['matrix:company-work:request', { kind: 'teammateReply', companyId, threadId: 'thr_1', text: 'hello', clientRequestId: reqId }],
      ['matrix:company-work:request', { kind: 'teammateDeny', companyId, threadId: 'thr_1', requestId: 'req_1', clientRequestId: reqId }],
      ['matrix:company-work:request', { kind: 'teammateStop', companyId, threadId: 'thr_1', runId: 'run_1', clientRequestId: reqId }]
    ])
  })

  it('exposes the closed companyBotProfile bridge and strips stray authority fields', async () => {
    electron.invoke.mockClear()

    const companyId = 'd6e07954-be2e-42d0-bcda-7b9efe7e02ce'
    const requestId = '11111111-1111-4111-8111-1111111111aa'
    const identity = { userId: '@owner:atumplatform.com', deviceId: 'DEV_A' }
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])

    await bridge().companyBotProfile!.readCompanyBotProfile(companyId, identity)
    await bridge().companyBotProfile!.updateCompanyBotProfile(
      companyId,
      {
        requestId,
        expectedProfileRevision: 2,
        displayName: 'Evelyn',
        avatarMxc: 'mxc://atumplatform.com/EvelynPortrait01',
        actor: 'spoofed'
      } as never,
      identity
    )
    await bridge().companyBotProfile!.checkCompanyBotHandle(companyId, '@evelyn_bot', identity)
    await bridge().companyBotProfile!.setCompanyBotHandle(companyId, '@evelyn_bot', requestId, identity)
    await bridge().companyBotProfile!.uploadCompanyBotPresetAvatar(companyId, 'preset-01-evelyn', identity)
    await bridge().companyBotProfile!.uploadCompanyBotAvatarFile(
      companyId,
      { type: 'image/jpeg', bytes: jpegBytes, extra: true } as never,
      identity
    )

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'company-bot-profile-read', companyId, identity }],
      [
        'matrix:ui',
        {
          kind: 'company-bot-profile-update',
          input: {
            companyId,
            requestId,
            expectedProfileRevision: 2,
            displayName: 'Evelyn',
            avatarMxc: 'mxc://atumplatform.com/EvelynPortrait01'
          },
          identity
        }
      ],
      ['matrix:ui', { kind: 'company-bot-handle-check', companyId, handle: '@evelyn_bot', identity }],
      [
        'matrix:ui',
        {
          kind: 'company-bot-handle-set',
          input: { companyId, requestId, handle: '@evelyn_bot' },
          identity
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'company-bot-preset-avatar-upload',
          companyId,
          presetId: 'preset-01-evelyn',
          identity
        }
      ],
      [
        'matrix:ui',
        {
          kind: 'company-bot-avatar-file-upload',
          companyId,
          photo: { type: 'image/jpeg', bytes: jpegBytes },
          identity
        }
      ]
    ])
  })

  it('sends start-contact-assistant as a closed {ownerMxid} envelope, and refuses self, bots and stray keys locally', async () => {
    electron.invoke.mockClear()

    const fence = { userId: '@alice:test', deviceId: 'DEV_A' }

    await bridge().assistantReach!.startContactAssistant!({ ownerMxid: '@bob:test' }, fence)
    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'assistant-reach', op: 'start-contact-assistant', input: { ownerMxid: '@bob:test' }, identity: fence }]
    ])

    electron.invoke.mockClear()
    const invalid = { ok: false, code: 'invalid' }

    for (const input of [
      { ownerMxid: '@alice:test' },
      { ownerMxid: '@agent-x:test' },
      { ownerMxid: '@app-x:test' },
      { ownerMxid: '@bob:test', introNote: 'hello' },
      { ownerMxid: 42 },
      null
    ]) {
      expect(await bridge().assistantReach!.startContactAssistant!(input as never, fence)).toEqual(invalid)
    }

    for (const bad of [null, { ...fence, accessToken: 'leak' }, { ...fence, deviceId: 1 }]) {
      expect(await bridge().assistantReach!.startContactAssistant!({ ownerMxid: '@bob:test' }, bad as never)).toEqual(invalid)
    }

    expect(electron.invoke).not.toHaveBeenCalled()
  })
})

it('carries the cloud assistant reply target alongside the composer transaction', async () => {
  electron.invoke.mockClear()
  const transactionId = 'atum-m-12345678-90ab-4cde-8f01-23456789abcd'
  await bridge().sendAssistant('!room:test', 'answer', 'en', transactionId, '$question')
  expect(electron.invoke).toHaveBeenCalledExactlyOnceWith('matrix:ui', {
    kind: 'sendAssistant', roomId: '!room:test', body: 'answer', locale: 'en', transactionId, replyTo: '$question'
  })
})

describe('Matrix UI preload companyBaseMac bridge', () => {
  it('forwards only closed companyBaseMac get/set/clear fields and strips renderer-supplied authority', async () => {
    electron.invoke.mockClear()
    const companyId = '06760000-0000-4000-8000-00000000c001'
    const identity = { userId: '@owner:test', deviceId: 'DEV1' }

    await bridge().companyBaseMac!.get(companyId, { ...identity, extra: 'drop' } as never)
    await bridge().companyBaseMac!.set(
      companyId,
      {
        expectedEpoch: 0,
        expirySeconds: 86_400,
        endpoint: 'https://evil.example.com',
        deviceServiceId: 'forged',
        proof: { signature: 'forged' }
      } as never,
      identity
    )
    await bridge().companyBaseMac!.clear(companyId, { expectedEpoch: 1, reason: 'manual_clear' } as never, identity)
    await bridge().companyBaseMac!.clear(companyId)

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'companyBaseMacGet', companyId, identity }],
      ['matrix:ui', { kind: 'companyBaseMacSet', companyId, expectedEpoch: 0, expirySeconds: 86_400, identity }],
      ['matrix:ui', { kind: 'companyBaseMacClear', companyId, expectedEpoch: 1, identity }],
      ['matrix:ui', { kind: 'companyBaseMacClear', companyId }]
    ])
  })
})

describe('Matrix UI preload companyOnboarding bridge', () => {
  it('forwards only closed companyOnboarding get/retry fields and strips renderer-supplied authority', async () => {
    electron.invoke.mockClear()
    const companyId = '06770000-0000-4000-8000-00000000c001'
    const requestId = '06770000-0000-4000-8000-00000000c002'
    const identity = { userId: '@owner:test', deviceId: 'DEV1' }

    await bridge().companyOnboarding!.get(companyId, { ...identity, extra: 'drop' } as never)
    await bridge().companyOnboarding!.retry(
      companyId,
      { requestId, action: 'create', actor: 'forged' } as never,
      { ...identity, extra: 'drop' } as never
    )
    await bridge().companyOnboarding!.get(companyId)

    expect(electron.invoke.mock.calls).toEqual([
      ['matrix:ui', { kind: 'companyOnboardingGet', companyId, identity }],
      ['matrix:ui', { kind: 'companyOnboardingRetry', companyId, requestId, identity }],
      ['matrix:ui', { kind: 'companyOnboardingGet', companyId }]
    ])
  })
})

describe('Matrix UI preload permissions watch throttling', () => {
  it('polls immediately and throttles periodic permission checks to 5000ms instead of 1500ms', async () => {
    vi.useFakeTimers()

    try {
      electron.invoke.mockClear()
      electron.invoke.mockResolvedValue({ platform: 'macos', permissions: { fullDisk: 'granted' } })
      const listener = vi.fn()
      const stop = bridge().permissions!.watch(listener)

      expect(electron.invoke).toHaveBeenCalledTimes(1)
      expect(electron.invoke).toHaveBeenLastCalledWith(MATRIX_PERMISSIONS_IPC.status)

      await vi.advanceTimersByTimeAsync(4_999)
      expect(electron.invoke).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(1)
      expect(electron.invoke).toHaveBeenCalledTimes(2)

      stop()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(electron.invoke).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('pauses interval completely while hidden, resumes on visible, and dedupes overlapping polls', async () => {
    vi.useFakeTimers()
    const origDocument = globalThis.document
    const origWindow = globalThis.window
    const docListeners = new Map<string, Set<() => void>>()
    const winListeners = new Map<string, Set<() => void>>()
    let visibilityState: DocumentVisibilityState = 'visible'

    const fakeDoc = {
      get visibilityState() {
        return visibilityState
      },
      addEventListener: (event: string, fn: () => void) => {
        if (!docListeners.has(event)) { docListeners.set(event, new Set()) }
        docListeners.get(event)!.add(fn)
      },
      removeEventListener: (event: string, fn: () => void) => {
        docListeners.get(event)?.delete(fn)
      }
    }
    const fakeWin = {
      addEventListener: (event: string, fn: () => void) => {
        if (!winListeners.has(event)) { winListeners.set(event, new Set()) }
        winListeners.get(event)!.add(fn)
      },
      removeEventListener: (event: string, fn: () => void) => {
        winListeners.get(event)?.delete(fn)
      }
    }

    vi.stubGlobal('document', fakeDoc)
    vi.stubGlobal('window', fakeWin)

    try {
      electron.invoke.mockClear()
      let resolveFirst!: (value: unknown) => void
      electron.invoke.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
      const listener = vi.fn()
      const stop = bridge().permissions!.watch(listener)

      expect(electron.invoke).toHaveBeenCalledTimes(1)
      // Rapid focus while first poll is in-flight must be deduped.
      for (const fn of winListeners.get('focus') ?? []) { fn() }
      expect(electron.invoke).toHaveBeenCalledTimes(1)

      resolveFirst({ platform: 'macos', permissions: { fullDisk: 'granted' } })
      await Promise.resolve()
      await Promise.resolve()
      expect(listener).toHaveBeenCalledTimes(1)

      // Hide window: timer must be cleared (0 wakeups while hidden).
      visibilityState = 'hidden'
      for (const fn of docListeners.get('visibilitychange') ?? []) { fn() }
      electron.invoke.mockResolvedValue({ platform: 'macos', permissions: { fullDisk: 'denied' } })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(electron.invoke).toHaveBeenCalledTimes(1)

      // Show window: resumes immediately and re-arms 5s interval.
      visibilityState = 'visible'
      for (const fn of docListeners.get('visibilitychange') ?? []) { fn() }
      await Promise.resolve()
      await Promise.resolve()
      expect(electron.invoke).toHaveBeenCalledTimes(2)
      expect(listener).toHaveBeenCalledTimes(2)

      await vi.advanceTimersByTimeAsync(5_000)
      expect(electron.invoke).toHaveBeenCalledTimes(3)

      stop()
      expect(docListeners.get('visibilitychange')?.size ?? 0).toBe(0)
      expect(winListeners.get('focus')?.size ?? 0).toBe(0)
    } finally {
      vi.stubGlobal('document', origDocument)
      vi.stubGlobal('window', origWindow)
      vi.useRealTimers()
    }
  })
})
