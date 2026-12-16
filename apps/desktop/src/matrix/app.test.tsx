import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createClient, EventType, MatrixEvent, Room } from 'matrix-js-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FIRST_RUN_GREETING_RETRY_MS } from '@/app/connections/first-run-controller'
import { resetFirstRunForTests, settleFirstRunPickForTests } from '@/app/connections/first-run-store'
import { resetAccountConnections } from '@/app/connections/store'
import { $work, $workActive, resetWorkStoreForTests, setWorkActive } from '@/app/work/store'
import { $appViewOverlayCount } from '@/store/app-view-overlay'
import { $bindings, resetAllBindings, setBinding } from '@/store/keybinds'

import { assistantRooms } from '../../electron/matrix/assistant-policy'
import type { AppDescriptor } from '../../shared/app-catalog'
import { ACME, botApp } from '../../shared/app-catalog.test-support'
import type { MatrixExecutionPolicyBridge } from '../../shared/execution-policy'
import {
  MATRIX_MAX_FILE_BYTES,
  type MatrixAgentHomeBridge,
  type MatrixAgentView,
  type MatrixAppMenu,
  type MatrixHermesPrompt,
  type MatrixMessage,
  type MatrixRoom,
  type MatrixSnapshot,
  type MatrixUiBridge
} from '../../shared/matrix'
import { matrixActionCopy } from '../../shared/matrix-action-copy'
import { computerCopy } from '../../shared/matrix-agent-computer-copy'
import type { MatrixAgentScreenBridge } from '../../shared/matrix-agent-screen'
import { matrixAgentScreenText } from '../../shared/matrix-agent-screen-copy'
import type { MatrixAssistantCardsBridge } from '../../shared/matrix-assistant-card'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { defaultMatrixCheckInSettings, emptyMatrixCheckInLedger } from '../../shared/matrix-check-ins'
import type { MatrixCompanyBridge } from '../../shared/matrix-company'
import { MATRIX_COMPANY_CHANNEL_TYPE, MATRIX_COMPANY_CONVERSATION_TYPE } from '../../shared/matrix-company-channel-room'
import type { MatrixCompanyAudience, MatrixCompanyPresentation } from '../../shared/matrix-company-presentation'
import {
  MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE,
  type MatrixCompanyPrivateCosCapabilityV13,
  type MatrixCompanyPrivateCosView
} from '../../shared/matrix-company-private-cos'
import type { MatrixDesktopServicesBridge, MatrixDesktopServicesStatus } from '../../shared/matrix-desktop-services'
import type { MatrixDriveBridge, MatrixDriveTaskResult, MatrixDriveView } from '../../shared/matrix-drive'
import type { MatrixGoogleConnectionBridge } from '../../shared/matrix-google-connections'
import { type MatrixModelCatalog, matrixModelRouteId } from '../../shared/matrix-models'
import { MATRIX_NOTES_SELF_ROOM_TYPE } from '../../shared/matrix-notes-self'
import type { MatrixPagesBridge } from '../../shared/matrix-pages'
import type { MatrixPermissionsSnapshot } from '../../shared/matrix-permissions'
import type { MatrixWorkProjection } from '../../shared/matrix-work'
import { CallExperienceProvider, type CallExperienceSource } from '../calls'
import { activeCall, eligibleRoom, fakeCallSource } from '../calls/calls-ui.test-support'

import { $agentPlans, agentPlansKey, beginAgentPlansRead, settleAgentPlansRead } from './agent-plans-store'
import { MatrixApp } from './app'
import { parseBotApiMessage } from './app-bots/bot-api'
import { $assistantCard, $assistantNameOverrides, openAssistantCard } from './assistant-card'
import { ATUM_LINKS } from './atum-links'
import { matrixChatCopy } from './chat-copy'
import { chatMemoryStore } from './chat-memory-ui'
import { matrixCheckInsCopy } from './check-ins-copy'
import { companyPrivateCosRecipient } from './company-ai-sdk'
import { $companyChannelOrder } from './company-chrome'
import type { CompanyAIView } from './company-desktop-adapter'
import { $companyAIStatuses, $companySpacePreferences, companySpacePreferences } from './company-space-store'
import { companyTurnMemory } from './company-turn-memory'
import { clearLocalMatrixDrafts } from './composer-draft'
import { resolveProjectedConversation } from './conversation-marker'
import { conversationRoom } from './conversations'
import { $matrixDesktopServices } from './desktop-services'
import { $matrixDriveTaskSelection, selectMatrixDriveFile, setMatrixDriveTaskScope } from './drive-selection'
import { $firstRunGreetingFailed, $firstRunGreetingSent, resetFirstRunGreetingForTests } from './first-run-greeting'
import { requestFounderChat } from './founder/founder-store'
import { $matrixLastChatByAccount } from './last-chat'
import { resetMatrixMacSourcesNotice } from './mac-sources-notice'
import type { PreparedMediaAttachment } from './media-prepare'
import { $outgoingEchoes } from './outgoing-echo'
import { matrixHandleAccount, rememberMatrixHandle, resetMatrixHandlesForTest } from './person-handles'
import { COMPANY_AI_ANSWER_FIXTURE, playgroundCompanyDesktopAdapter } from './playground/company-ai-fixtures'
import richTextAdapterOutput from './rich-text/fixture/adapter-output.json'
import { setMatrixRightPanel } from './right-panel'
import { $matrixLastTeamSpaceRoom } from './screen-selection'
import { SETTINGS_APP_SECTIONS, SETTINGS_SCREEN_SECTIONS } from './settings-index'
import { endWorkSettingsTrip, requestMatrixSettings } from './settings-requests'
import { normalizeMatrixSettingsPane } from './settings-revamp'
import { MATRIX_LAUNCH_HOLD_MS } from './startup-screen'
import { hubSkillRequest } from './store/hub-skill'
import { $matrixStoreDraft } from './store/store-try'
import { $matrixStoreHubRequest, $matrixStoreShelfRequest } from './store/top-up'
import { $companyBotProfile } from './team-space/company-bot-profile-sheet'
import { clearCompanyBots } from './team-space/company-bot-store'
import { $teamSpaceIntent, type TeamSpaceHandOff } from './team-space/intents'
import { clearCompanyPrivateCos } from './team-space/private-cos-store'
import { runMatrixCommand } from './text-document-actions'
import * as voiceRecording from './voice-note/recording'

/** A chat's composer is named for who you write to ("Message Atum"); a thread's keeps the plain prompt. */
const COMPOSER = /^Message /
/** A call source for the fixture's window (MatrixRTC D3); calls are off when unset, as in production. */
let fixtureCalls: CallExperienceSource | undefined
const THREAD_COMPOSER = 'Reply'

/** A message's options open from its "…" beside the bubble: there is no bar of buttons on hover. */
function chooseMessageOption(message: HTMLElement, name: string) {
  fireEvent.keyDown(message.querySelector<HTMLElement>('[data-matrix-message-more] button')!, { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name }))
}

/** An ordinary message's own composer transaction (`MATRIX_COMPOSER_SEND_TXN`). */
const TXN = expect.stringMatching(/^atum-m-[A-Za-z0-9-]{8,57}$/)

/** The roster's "+" is a menu of what Chat can make (layout r2 §4, owner 2026-11-24); this picks one item. */
async function chooseFromNewMenu(item: RegExp | string) {
  const plus = await screen.findByRole('button', { name: 'New…' })
  fireEvent.pointerDown(plus, { button: 0, ctrlKey: false, pointerType: 'mouse' })
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}

/** New assistant is the last row of the roster's Assistants (owner, 2026-11-27), not a "+" item. */
async function openNewAssistant() {
  fireEvent.click(await screen.findByRole('button', { name: 'New assistant' }))
}

/** The way into Connections: the two-column picker's rail item, or the plain menu's subscription row. */
const CONNECTIONS = /Connections|Use your ChatGPT subscription/

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,ZmFrZQ==') } }))

// Photo and video preparation (canvas, `<video>` decode) is covered in media-prepare.test.ts; the composer's own
// staging, Send gate and error states are driven here through these two seams.
const mediaPrepare = vi.hoisted(() => ({
  image: vi.fn<(file: File, options?: { signal?: AbortSignal }) => Promise<PreparedMediaAttachment>>(),
  video: vi.fn<(file: File, options?: { signal?: AbortSignal }) => Promise<PreparedMediaAttachment>>()
}))

vi.mock('./media-prepare', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  prepareImageAttachment: (file: File, options?: { signal?: AbortSignal }) => mediaPrepare.image(file, options),
  prepareVideoAttachment: (file: File, options?: { signal?: AbortSignal }) => mediaPrepare.video(file, options)
}))

const HUB_INSTALL = { source: 'hermes_hub' as const, id: 'official/creative/pixel-art' }

const signedOut: MatrixSnapshot = {
  state: 'signed_out',
  identity: null,
  rooms: [],
  roomId: null,
  messages: [],
  error: null
}

const assistantFields = {
  roomType: MATRIX_ASSISTANT_ROOM_TYPE,
  participants: [
    { userId: '@owner:test', membership: 'join' },
    { userId: '@atum:test', membership: 'join' }
  ]
}

const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')

/** A shown launch holds its eclipse for its moment, then flies home (startup-screen.tsx). */
const LAUNCH_OPENS = { timeout: MATRIX_LAUNCH_HOLD_MS + 2_500 }

/**
 * Plays a shown launch to its end on fake timers (installed with `shouldAdvanceTime` before
 * the window renders): the eclipse's moment, then the flight home.
 */
async function passLaunch() {
  await act(async () => void (await vi.advanceTimersByTimeAsync(MATRIX_LAUNCH_HOLD_MS)))
  await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)))
}

/** Assistant trouble never owns launch; wait for the launch component to hand off to the shell. */
async function waitForLaunchToOpen() {
  await waitFor(() => expect(window.document.querySelector('[data-slot="matrix-startup"]')).toBeNull())
}

/** Workplace's native pages, opened and closed harmlessly. */
function workplacePages(): MatrixPagesBridge {
  return {
    open: vi.fn(async () => ({ viewId: 'page' })),
    setBounds: vi.fn(async () => ({ ok: true as const })),
    setVisibility: vi.fn(async () => ({ ok: true as const })),
    focus: vi.fn(async () => ({ ok: true as const })),
    close: vi.fn(async () => ({ ok: true as const })),
    onState: vi.fn(() => vi.fn())
  }
}

/** A company workspace: the only Team Space surface the rail shows. */
function companyWorkspace(): MatrixCompanyBridge {
  return {
    pending: vi.fn(async () => ({ ok: true as const, request: null })),
    request: vi.fn(async () => ({
      ok: true as const,
      value: { schemaVersion: 1 as const, companies: [], invitations: [] }
    }))
  }
}

function companyWorkspaceWithChannel(
  roomId: string,
  channelState: () => 'active' | 'archived' = () => 'active',
  companyId = 'company-a',
  role: 'admin' | 'member' = 'admin'
): MatrixCompanyBridge {
  const company = { id: companyId, displayName: 'Alpha', role, authorityGeneration: 1 }

  return {
    pending: vi.fn(async () => ({ ok: true as const, request: null })),
    request: vi.fn(async input => {
      if (input.action === 'list') {
        return { ok: true as const, value: { schemaVersion: 1 as const, companies: [company], invitations: [] } }
      }

      if (input.action === 'read') {
        return { ok: true as const, value: { schemaVersion: 1 as const, company, members: [], projects: [] } }
      }

      if (input.action === 'list-channels') {
        return {
          ok: true as const,
          value: {
            schemaVersion: 1 as const,
            channels: [
              {
                schemaVersion: 1 as const,
                channel: {
                  id: '00000000-0000-4000-8000-676a3a34ff0f',
                  companyId: company.id,
                  displayName: 'launch',
                  visibility: 'company' as const,
                  state: channelState(),
                  projectId: null,
                  authorityGeneration: 1,
                  channelGeneration: 1
                },
                memberPrincipals: [],
                room: { state: 'ready' as const, roomId }
              }
            ]
          }
        }
      }

      return { ok: false as const, error: 'missing' as const }
    })
  }
}

/** `companyWorkspaceWithChannel`, whose channel directory is not answered until `gate` resolves: the platform's facts arrive late. */
function companyWorkspaceWithLateDirectory(
  roomId: string,
  gate: Promise<void>,
  channelState: () => 'active' | 'archived'
): MatrixCompanyBridge {
  const inner = companyWorkspaceWithChannel(roomId, channelState)

  return {
    ...inner,
    request: vi.fn(async input => {
      if (input.action === 'list-channels') {
        await gate
      }

      return inner.request(input)
    })
  }
}

/**
 * Alpha with company-workspace 1.5 on and one company conversation (a company DM) in `roomId`. `conversationState` is the
 * platform's word on it; `gate`, when given, holds the conversation directory back so its facts arrive late.
 */
function companyWorkspaceWithConversation(
  roomId: string,
  conversationState: () => 'active' | 'read_only',
  gate?: Promise<void>,
  kind: 'dm' | 'group_dm' = 'dm'
): MatrixCompanyBridge {
  const company = { id: 'company-a', displayName: 'Alpha', role: 'admin' as const, authorityGeneration: 1 }
  const bao = 'AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI'
  const minh = 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE'

  return {
    pending: vi.fn(async () => ({ ok: true as const, request: null })),
    request: vi.fn(async input => {
      if (input.action === 'capabilities') {
        return {
          ok: true as const,
          value: {
            schemaVersion: 4 as const,
            wireVersion: '1.3' as const,
            supportedWireVersions: ['1', '1.1', '1.2', '1.3', '1.4', '1.5'] as ['1', '1.1', '1.2', '1.3', '1.4', '1.5'],
            features: {
              ownership: true as const,
              invitationLifecycle: true as const,
              capabilityDiscovery: true as const,
              channelAdmission: false,
              companyConversations: true
            },
            activation: {
              teamAdmin: 'inactive' as const,
              channelAdmission: 'inactive' as const,
              companyConversations: 'active' as const
            },
            controller: { roomReconciliation: 'ready' as const }
          }
        }
      }

      if (input.action === 'list') {
        return { ok: true as const, value: { schemaVersion: 1 as const, companies: [company], invitations: [] } }
      }

      if (input.action === 'read') {
        return { ok: true as const, value: { schemaVersion: 1 as const, company, members: [], projects: [] } }
      }

      if (input.action === 'list-channels') {
        return { ok: true as const, value: { schemaVersion: 1 as const, channels: [] } }
      }

      if (input.action === 'conversations') {
        await gate

        return {
          ok: true as const,
          value: {
            schemaVersion: 6 as const,
            conversations: [
              {
                id: '00000000-0000-4000-8000-f6c6b8bb709f',
                companyId: company.id,
                kind,
                state: conversationState(),
                participants: [
                  { memberRef: minh, admissionEpoch: 1, handle: 'minh', displayName: 'Minh' },
                  { memberRef: bao, admissionEpoch: 1, handle: 'bao', displayName: 'Bảo' },
                  ...(kind === 'group_dm'
                    ? [{ memberRef: 'AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwM', admissionEpoch: 1,
                        handle: 'linh', displayName: 'Linh' }]
                    : [])
                ],
                participantSetDigest: '0'.repeat(64),
                authorityGeneration: 1,
                conversationGeneration: 1,
                room: { state: 'ready' as const, roomId },
                hidden: false
              }
            ]
          }
        }
      }

      return { ok: false as const, error: 'missing' as const }
    })
  }
}

/** Two companies, Alpha (with the one channel room) and Beta (none): enough to move between them. */
function twoCompaniesWithChannel(roomId: string): MatrixCompanyBridge {
  const companies = [
    { id: 'company-a', displayName: 'Alpha', role: 'admin' as const, authorityGeneration: 1 },
    { id: 'company-b', displayName: 'Beta', role: 'admin' as const, authorityGeneration: 1 }
  ]

  return {
    pending: vi.fn(async () => ({ ok: true as const, request: null })),
    request: vi.fn(async input => {
      if (input.action === 'list') {
        return { ok: true as const, value: { schemaVersion: 1 as const, companies, invitations: [] } }
      }

      if (input.action === 'read') {
        const company = companies.find(value => value.id === input.companyId)!

        return { ok: true as const, value: { schemaVersion: 1 as const, company, members: [], projects: [] } }
      }

      if (input.action === 'list-channels') {
        return {
          ok: true as const,
          value: {
            schemaVersion: 1 as const,
            channels:
              input.companyId === 'company-a'
                ? [
                    {
                      schemaVersion: 1 as const,
                      channel: {
                        id: '00000000-0000-4000-8000-676a3a34ff0f',
                        companyId: 'company-a',
                        displayName: 'launch',
                        visibility: 'company' as const,
                        state: 'active' as const,
                        projectId: null,
                        authorityGeneration: 1,
                        channelGeneration: 1
                      },
                      memberPrincipals: [],
                      room: { state: 'ready' as const, roomId }
                    }
                  ]
                : []
          }
        }
      }

      return { ok: false as const, error: 'missing' as const }
    })
  }
}

function promotedMainSnapshot(): MatrixSnapshot {
  return {
    ...signedOut,
    state: 'ready',
    identity: { userId: '@owner:test', deviceId: 'OWNER' },
    assistant: { userId: '@main:test', deviceId: 'MAIN' },
    domainEnabled: true,
    hermes: 'ready',
    readiness: { phase: 'ready', since: 1 },
    atumModel: true,
    agents: [
      {
        principal: 'old-root',
        userId: '@atum:test',
        deviceId: 'OLD',
        name: 'Original assistant',
        isDefault: false,
        ready: true,
        hermes: 'unavailable',
        readiness: { phase: 'degraded', since: 2 },
        atumModel: false
      },
      {
        principal: 'main',
        userId: '@main:test',
        deviceId: 'MAIN',
        name: 'Atum Main',
        isDefault: true,
        ready: true,
        hermes: 'ready',
        readiness: { phase: 'ready', since: 1 },
        atumModel: true
      }
    ],
    roomId: '!human:test',
    rooms: [
      {
        ...assistantFields,
        id: '!old:test',
        name: 'Original retained chat',
        membership: 'join',
        encrypted: true,
        assistant: true,
        agentPrincipal: 'old-root',
        lastActiveAt: 100
      },
      {
        ...assistantFields,
        participants: [assistantFields.participants[0]!, { userId: '@main:test', membership: 'join' }],
        id: '!main:test',
        name: 'Main retained chat',
        membership: 'join',
        encrypted: true,
        assistant: true,
        agentPrincipal: 'main',
        lastActiveAt: 1
      },
      { id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true }
    ]
  }
}

beforeEach(() => {
  resetAllBindings()
  resetAccountConnections()
  // The first-run automatic pick and the greeting's once-per-room marker start fresh.
  resetFirstRunForTests()
  resetFirstRunGreetingForTests()
  Object.keys(window.localStorage).filter(key => key.startsWith('atum.first-run')).forEach(key => window.localStorage.removeItem(key))
  // An install that signed in before: sign-in carries no language unless a test starts fresh.
  window.localStorage.setItem('io.atum.welcome.played', '1')
  window.localStorage.removeItem('io.atum.desktop.language.first')
  // Chat's right panel opens by default (layout r2 §2, its own test below); everything else starts closed.
  setMatrixRightPanel('chat', false)
  vi.stubGlobal('innerWidth', 1220)
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})

describe('@handles stay out of chats', () => {
  it('keeps an unnamed Team Space sender "Atum user" after a handle is learned, and sign-out drops the account', async () => {
    const stranger = '@user-0123456789abcdef0123456789abcdef:test'

    const { emit, view } = fixture(
      undefined,
      'en',
      undefined,
      undefined,
      undefined,
      companyWorkspaceWithChannel('!launch:test')
    )

    try {
      await screen.findByRole('button', { name: 'Continue with Google' })

      emit({
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'OWNER' },
        companyWorkspaceEnabled: true,
        roomId: '!launch:test',
        rooms: [
          {
            id: '!launch:test',
            name: 'launch',
            membership: 'join',
            encrypted: false,
            roomType: MATRIX_COMPANY_CHANNEL_TYPE,
            companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' },
            participants: [
              { userId: '@owner:test', membership: 'join' },
              { userId: stranger, membership: 'join' }
            ]
          }
        ],
        members: [{ userId: '@owner:test', name: 'You', membership: 'join', canRemove: false }],
        messages: [
          {
            id: '$hello',
            sender: stranger,
            body: 'Hello team',
            timestamp: 10,
            own: false,
            encrypted: false,
            decryptionFailed: false,
            pending: false,
            failed: false,
            attachment: false
          }
        ]
      })
      await screen.findByRole('textbox', { name: COMPOSER })

      const sender = () => view.container.querySelector<HTMLElement>('[data-team-space-sender]')?.textContent ?? ''

      // The root bound the handle list to this account before the chat rendered.
      expect(matrixHandleAccount().owner).toBe('@owner:test')
      expect(sender()).toContain('Atum user')

      // What a contacts answer writes: the chat still names them as it did, never by @handle.
      act(() => rememberMatrixHandle(stranger, 'poon'))
      expect(sender()).toContain('Atum user')
      expect(view.container.querySelector('[data-team-space-layout]')?.textContent).not.toContain('@poon')

      // Signing out unbinds the list (a new generation), so nothing learned or queued survives it.
      const before = matrixHandleAccount().generation
      emit(signedOut)
      expect(matrixHandleAccount()).toEqual({ owner: '', generation: before + 1 })
    } finally {
      resetMatrixHandlesForTest()
    }
  })
})

describe('Team Space threads', () => {
  it('opens one thread panel, filters attention, follows, reads and sends to the standard root', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const command = vi.fn(async (input: { kind?: string }) => input.kind === 'draft' ? { status: 'pending' as const } : null)

    const { bridge, emit, view } = fixture(
      undefined,
      'en',
      undefined,
      command,
      undefined,
      companyWorkspaceWithChannel('!launch:test')
    )

    const attend = vi.fn(async () => {})
    bridge.attend = attend
    await screen.findByRole('button', { name: 'Continue with Google' })

    const root = {
      id: '$root',
      sender: '@linh:test',
      body: 'Launch plan?',
      timestamp: 10,
      own: false,
      encrypted: false,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false
    }

    const secondRoot = { ...root, id: '$other-root', body: 'Office lunch?', timestamp: 5 }
    const multiline = { ...root, id: '$multi', body: 'First line\nSecond line', timestamp: 12 }

    const reply = {
      ...root,
      id: '$reply',
      sender: '@owner:test',
      body: 'Tuesday works.',
      timestamp: 20,
      own: true,
      thread: true as const,
      threadRootId: '$root',
      replyTo: '$root'
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      companyWorkspaceEnabled: true,
      companyDriveFilesEnabled: true,
      roomId: '!launch:test',
      rooms: [
        {
          id: '!launch:test',
          name: 'launch',
          membership: 'join',
          encrypted: false,
          roomType: MATRIX_COMPANY_CHANNEL_TYPE,
          companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' },
          participants: [
            { userId: '@owner:test', membership: 'join' },
            { userId: '@linh:test', membership: 'join' }
          ]
        }
      ],
      members: [
        { userId: '@owner:test', name: 'You', membership: 'join', canRemove: false },
        { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }
      ],
      messages: [secondRoot, multiline, root],
      savedMessages: {
        records: [{ room_id: '!launch:test', event_id: '$root', saved_at: 30 }],
        writable: true
      },
      notificationPolicy: {
        version: 1,
        accountLevel: 'mentions',
        quietHours: { enabled: false, startMinute: 1_320, endMinute: 420, timeZone: 'UTC' },
        channelOverrides: {},
        threadOverrides: {},
        writable: true
      },
      threads: [
        {
          root,
          replies: [reply],
          participantIds: ['@linh:test', '@owner:test'],
          replyCount: 1,
          lastActivityAt: 20,
          unread: true,
          highlights: 1,
          followed: true
        },
        {
          root: secondRoot,
          replies: [],
          participantIds: ['@linh:test'],
          replyCount: 1,
          lastActivityAt: 5,
          unread: false,
          highlights: 0,
          followed: false
        }
      ]
    }

    emit(state)
    const roomComposer = await screen.findByRole('textbox', { name: COMPOSER })

    // Release B carries no default-state encryption notice over the company composer:
    // a plain company channel is an ordinary room, not a condition that needs a banner.
    const encryptionNotice = view.container.querySelector<HTMLElement>(
      '.notice-band[data-matrix-company-not-encrypted]'
    )

    expect(encryptionNotice).toBeNull()
    expect(view.container.querySelector('[data-matrix-company-not-encrypted]')).toBeNull()
    expect(view.container.textContent).not.toContain('Company channels are not end-to-end encrypted')

    // Team Space reads like Slack: flat runs opening on a face, a name and a time, no bubbles, and a
    // formatting row the box's "Aa" opens.
    const channel = view.container.querySelector<HTMLElement>('[data-team-space-layout]')!
    expect(channel.querySelector('.matrix-chat-bubble')).toBeNull()
    expect(channel.querySelector('[data-team-space-sender]')).toBeTruthy()
    // The bubble rule of 2026-11-05 leaves channels alone: the face opens the run beside the
    // name, and no row carries the bubble chats' face gutter.
    expect(channel.querySelector('[data-team-space-sender] [data-matrix-avatar]')).toBeTruthy()
    expect(channel.querySelector('[data-matrix-face-gutter]')).toBeNull()
    expect(channel.querySelector('[data-matrix-sender]')).toBeNull()
    // The formatting row waits behind the box's "Aa".
    expect(within(channel).queryByRole('toolbar', { name: 'Formatting' })).toBeNull()
    fireEvent.click(within(channel).getByRole('button', { name: 'Formatting' }))
    expect(await within(channel).findByRole('toolbar', { name: 'Formatting' })).toBeTruthy()
    // A message keeps the line breaks the person wrote, as Slack's flat rows do.
    const multilineRow = channel.querySelector<HTMLElement>('[data-matrix-message-id="$multi"] .matrix-flat-message')
    expect(multilineRow?.textContent).toContain('First line\nSecond line')
    expect(multilineRow?.className).toContain('whitespace-pre-wrap')
    expect(channel.querySelector('[data-matrix-message-id="$root"] [data-matrix-saved-message]')).toBeTruthy()

    const multilineMenu = channel.querySelector<HTMLElement>(
      '[data-matrix-message-id="$multi"] [data-matrix-report-message]'
    )!

    fireEvent.keyDown(multilineMenu, { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save message' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'savedMessage', roomId: '!launch:test', eventId: '$multi', saved: true
    }))
    await waitFor(() => expect(
      channel.querySelector('[data-matrix-message-id="$multi"] [data-matrix-saved-message]')
    ).toBeTruthy())

    const conversationOptions = await screen.findByRole('button', { name: 'Conversation options' })
    roomComposer.focus()
    fireEvent.keyDown(conversationOptions, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open threads' }))
    const panel = view.container.querySelector<HTMLElement>('[data-matrix-thread-panel]')!
    expect(panel).toBeTruthy()
    expect(within(panel).getByText('Launch plan?')).toBeTruthy()
    expect(within(panel).getByText('Office lunch?')).toBeTruthy()

    fireEvent.click(within(panel).getByRole('button', { name: 'Following' }))
    expect(within(panel).getByText('Launch plan?')).toBeTruthy()
    expect(within(panel).queryByText('Office lunch?')).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: 'Unread' }))
    fireEvent.click(within(panel).getByRole('button', { name: /Launch plan/ }))

    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({ kind: 'threadRead', roomId: '!launch:test', rootId: '$root' })
    )
    attend.mockClear()
    vi.stubGlobal('innerWidth', 390)
    fireEvent(window, new Event('resize'))
    await waitFor(() => expect(attend).toHaveBeenCalledWith(null))
    attend.mockClear()
    vi.stubGlobal('innerWidth', 1220)
    fireEvent(window, new Event('resize'))
    await waitFor(() => expect(attend).toHaveBeenCalledWith('!launch:test'))
    expect(within(panel).getByText('Tuesday works.')).toBeTruthy()
    expect(within(panel).getByText('Thread')).toBeTruthy()
    expect(within(panel).getByText('#launch')).toBeTruthy()
    expect(within(panel).getByRole('button', { name: 'Back to threads' })).toBeTruthy()
    // Slack's rule under the thread's first message: how many replies follow.
    expect(panel.querySelector('[data-team-space-replies-divider]')?.textContent).toBe('1 reply')
    expect(within(panel).queryByRole('button', { name: 'Reply' })).toBeNull()
    // Mattermost's header: the follow state is a visible capsule ("Following") that toggles.
    fireEvent.click(within(panel).getByRole('button', { name: 'Following' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({
        kind: 'threadFollow',
        roomId: '!launch:test',
        rootId: '$root',
        followed: false
      })
    )
    expect(await within(panel).findByRole('button', { name: 'Follow' })).toBeTruthy()
    fireEvent.keyDown(within(panel).getByRole('button', { name: 'Thread options' }), { key: 'Enter' })
    const notifications = await screen.findByRole('menuitem', { name: 'Notifications' })
    fireEvent.keyDown(notifications, { key: 'ArrowRight' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Nothing' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'notificationPolicy',
      identity: state.identity,
      scope: 'thread',
      roomId: '!launch:test',
      rootId: '$root',
      level: 'nothing'
    }))

    const composer = within(panel).getByRole('textbox', { name: THREAD_COMPOSER })
    fireEvent.change(composer, { target: { value: 'Keep this draft' } })
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({
        kind: 'draft',
        identity: { userId: '@owner:test', deviceId: 'OWNER' },
        roomId: '!launch:test',
        threadRootId: '$root',
        text: 'Keep this draft'
      })
    )
    expect(await within(panel).findByText('Saved on this Mac. Syncing when you’re back online.')).toBeTruthy()
    fireEvent.keyDown(composer, { key: 'Escape' })
    await waitFor(() => expect(panel.querySelector('[data-matrix-thread-list]')).toBeTruthy())
    await waitFor(() => expect(document.activeElement?.getAttribute('data-matrix-thread-row')).toBe('$root'))
    fireEvent.click(within(panel).getByRole('button', { name: /Launch plan/ }))
    const restoredComposer = await within(panel).findByRole('textbox', { name: THREAD_COMPOSER })
    expect((restoredComposer as HTMLTextAreaElement).value).toBe('Keep this draft')
    fireEvent.change(restoredComposer, { target: { value: '' } })
    const file = new File(['brief'], 'brief.txt', { type: 'text/plain' })
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('brief').buffer })
    // The thread's box carries the same "+" as every other composer (REQ-COMPOSER-UNIFIED-PLUS-01).
    expect(within(panel).getByRole('button', { name: 'More actions' }).hasAttribute('data-attach-closed')).toBe(false)
    fireEvent.change(within(panel).getByLabelText('Attach file (up to 20 MB)'), { target: { files: [file] } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'attach',
          roomId: '!launch:test',
          name: 'brief.txt',
          contentType: 'text/plain',
          threadRootId: '$root',
          replyTo: '$root'
        })
      )
    )
    fireEvent.change(restoredComposer, { target: { value: 'Ship the brief.' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({
        kind: 'send',
        roomId: '!launch:test',
        body: 'Ship the brief.',
        threadRootId: '$root',
        transactionId: TXN
      })
    )
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({
        kind: 'draft',
        identity: { userId: '@owner:test', deviceId: 'OWNER' },
        roomId: '!launch:test',
        threadRootId: '$root',
        text: ''
      })
    )
    fireEvent.click(within(panel).getByRole('button', { name: 'Close threads' }))
    await waitFor(() => expect(view.container.querySelector('[data-matrix-thread-panel]')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open threads' })))

    const rootRow = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$root"]')!
    // Slack's line under the root: the replier's face (you replied; the root's author did not), the
    // count and the last reply. The reply itself is never a channel row.
    const threadLine = within(rootRow).getByRole('button', { name: /^1 reply, Unread, Last reply / })
    expect(threadLine.querySelector('[data-thread-summary-faces] [data-person-avatar="@owner:test"]')).toBeTruthy()
    expect(threadLine.querySelector('[data-thread-summary-faces] [data-person-avatar="@linh:test"]')).toBeNull()
    expect(channel.querySelector('[data-matrix-message-id="$reply"]')).toBeNull()
    fireEvent.click(threadLine)
    const directPanel = view.container.querySelector<HTMLElement>('[data-matrix-thread-panel]')!
    expect(within(directPanel).queryByRole('button', { name: 'Back to threads' })).toBeNull()
    const directComposer = within(directPanel).getByRole('textbox', { name: 'Reply' })
    fireEvent.keyDown(directComposer, { key: 'Escape' })
    await waitFor(() => expect(view.container.querySelector('[data-matrix-thread-panel]')).toBeNull())

    emit({ ...state, messages: [], threads: [] })
    // An empty channel opens on its intro, where the first message will land.
    const intro = await screen.findByRole('region', { name: 'This is the start of #launch' })
    expect(within(intro).getByRole('heading', { name: 'launch' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ask Chief of Staff' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Invite teammates' }))
    expect($teamSpaceIntent.get()?.intent).toEqual({ kind: 'invite-members' })
  }, 30_000)
})

describe('Team Space shared pins', () => {
  it('gates the message action by live power, marks the message, and opens the header panel', async () => {
    const command = vi.fn(async () => null)

    const { emit, view } = fixture(undefined, 'en', undefined, command, undefined,
      companyWorkspaceWithChannel('!launch:test'))

    await screen.findByRole('button', { name: 'Continue with Google' })

    const message = {
      id: '$decision', sender: '@owner:test', body: 'Ship the smaller release first.', timestamp: 10,
      own: true, encrypted: false, decryptionFailed: false, pending: false, failed: false, attachment: false
    }

    const room: MatrixRoom = {
      id: '!launch:test', name: 'launch', membership: 'join', encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' },
      participants: [{ userId: '@owner:test', membership: 'join' }]
    }

    const state: MatrixSnapshot = {
      ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' },
      companyWorkspaceEnabled: true, roomId: room.id, rooms: [room], messages: [message],
      members: [{ userId: '@owner:test', name: 'You', membership: 'join', canRemove: false }],
      pinnedMessages: { canChange: true, entries: [{ eventId: message.id, message }] }
    }

    emit(state)
    expect(await screen.findByRole('button', { name: '1 pinned message' })).toBeTruthy()
    expect(view.container.querySelector('[data-matrix-pinned-marker]')).toBeTruthy()

    const actions = await waitFor(() => {
      const found = view.container.querySelector<HTMLButtonElement>('[data-matrix-message-actions]')
      expect(found).toBeTruthy()

      return found!
    })

    fireEvent.keyDown(actions, { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin message' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'pinMessage', roomId: room.id, eventId: message.id, pinned: false
    }))

    emit({ ...state, pinnedMessages: { canChange: false, entries: [{ eventId: message.id, message }] } })
    fireEvent.keyDown(actions, { key: 'Enter' })
    expect(screen.queryByRole('menuitem', { name: 'Unpin message' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })

    fireEvent.click(screen.getByRole('button', { name: '1 pinned message' }))
    const panel = view.container.querySelector<HTMLElement>('[data-matrix-pinned-panel]')!
    expect(within(panel).getByText('Ship the smaller release first.')).toBeTruthy()
    fireEvent.click(within(panel).getByText('Jump to message'))
    await waitFor(() => expect(view.container.querySelector('[data-matrix-pinned-panel]')).toBeNull())
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
  })
})

describe('Team Space /msg in the box (review rounds 6 and 7)', () => {
  const room: MatrixRoom = {
    id: '!launch:test', name: 'launch', membership: 'join', encrypted: false,
    roomType: MATRIX_COMPANY_CHANNEL_TYPE,
    companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' },
    participants: [{ userId: '@owner:test', membership: 'join' }]
  }

  const open = async () => {
    const { emit } = fixture(undefined, 'en', undefined, vi.fn(async () => null), undefined,
      companyWorkspaceWithChannel('!launch:test'))

    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' },
      companyWorkspaceEnabled: true, roomId: room.id, rooms: [room], messages: [],
      members: [{ userId: '@owner:test', name: 'You', membership: 'join', canRemove: false }]
    })

    return await screen.findByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
  }

  /** Sends `/msg` and returns the hand-off's answer, taken off the note before the workspace sees it. */
  const sendMsg = async (composer: HTMLTextAreaElement, text = '/msg @bao Hello there') => {
    let settle: ((answer: TeamSpaceHandOff) => boolean) | undefined

    const stop = $teamSpaceIntent.listen(request => {
      if (request?.settle) {
        settle = request.settle
        $teamSpaceIntent.set(undefined)
      }
    })

    fireEvent.change(composer, { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(settle).toBeTruthy())
    stop()

    return settle!
  }

  it('keeps the words in the box until taken, and never overwrites words typed meanwhile', async () => {
    const composer = await open()
    const settle = await sendMsg(composer)

    await waitFor(() => expect(composer.value).toBe('/msg @bao Hello there'))
    fireEvent.change(composer, { target: { value: 'Something newer' } })
    act(() => void settle('not_taken'))

    expect(await screen.findByText('Couldn’t open that message right now. Your words are still here.')).toBeTruthy()
    expect(composer.value).toBe('Something newer')
  })

  it('empties the box when taken only if it still holds exactly the command', async () => {
    const composer = await open()
    const taken = await sendMsg(composer)

    await waitFor(() => expect(composer.value).toBe('/msg @bao Hello there'))
    act(() => void taken('taken'))
    await waitFor(() => expect(composer.value).toBe(''))

    const later = await sendMsg(composer)
    await waitFor(() => expect(composer.value).toBe('/msg @bao Hello there'))
    fireEvent.change(composer, { target: { value: 'Next thought' } })
    act(() => void later('taken'))
    await act(async () => { await Promise.resolve() })
    expect(composer.value).toBe('Next thought')
  })

  const busyLine = 'Finish the first message before starting another. Your words are still here.'

  // The reviewer's interleaving (round 6 verify): /msg @bao first is taken while Bao's direct message is slow to open,
  // then /msg @lan second goes from the same box. Nothing may come back into the box, and Lan's command stays exactly
  // as typed, so a second Send can never carry Bao's words.
  it('leaves a second /msg exactly as typed when the workspace is still busy with the first (review round 7)', async () => {
    const composer = await open()
    const bao = await sendMsg(composer, '/msg @bao first')
    act(() => void bao('taken'))
    await waitFor(() => expect(composer.value).toBe(''))

    const lan = await sendMsg(composer, '/msg @lan second')
    await waitFor(() => expect(composer.value).toBe('/msg @lan second'))
    act(() => void lan('busy'))

    expect(await screen.findByText(busyLine)).toBeTruthy()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(composer.value).toBe('/msg @lan second')
  })

  it('refuses a second /msg from the box while the first is still being handed over (review round 7)', async () => {
    const composer = await open()
    const bao = await sendMsg(composer, '/msg @bao first')
    const handOffs: unknown[] = []
    const stop = $teamSpaceIntent.listen(request => { if (request?.settle) {handOffs.push(request)} })

    fireEvent.change(composer, { target: { value: '/msg @lan second' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    expect(await screen.findByText(busyLine)).toBeTruthy()
    expect(composer.value).toBe('/msg @lan second')
    expect(handOffs).toEqual([])
    stop()

    // The first is taken later: the box holds other words now, so it is left alone.
    act(() => void bao('taken'))
    await act(async () => { await Promise.resolve() })
    expect(composer.value).toBe('/msg @lan second')
  })
})

describe('Team Space channel membership lines', () => {
  const hello = {
    id: '$hello',
    sender: '@linh:test',
    body: 'Welcome aboard',
    timestamp: 10,
    own: false,
    encrypted: false,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false
  }

  /** The open room as main publishes it: a confirmed channel carries its binding, an unconfirmed claim does not. */
  const snapshotWith = (room: Partial<MatrixSnapshot['rooms'][number]>): MatrixSnapshot => ({
    ...signedOut,
    state: 'ready',
    identity: { userId: '@owner:test', deviceId: 'OWNER' },
    companyWorkspaceEnabled: true,
    companyDriveFilesEnabled: true,
    roomId: '!launch:test',
    rooms: [
      {
        id: '!launch:test',
        name: 'launch',
        membership: 'join',
        encrypted: false,
        participants: [
          { userId: '@owner:test', membership: 'join' },
          { userId: '@linh:test', membership: 'join' }
        ],
        ...room
      }
    ],
    members: [
      { userId: '@owner:test', name: 'You', membership: 'join', canRemove: false },
      { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }
    ],
    messages: [hello],
    membershipLines: [
      { id: '$you', timestamp: 5, kind: 'joined', userId: '@owner:test' },
      { id: '$linh', timestamp: 6, kind: 'joined', userId: '@linh:test', name: 'Linh (old profile)' },
      { id: '$bao', timestamp: 20, kind: 'departed', userId: '@bao:test', name: 'Bảo' }
    ]
  })

  const confirmed = {
    roomType: MATRIX_COMPANY_CHANNEL_TYPE,
    companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
  }

  const open = async (state: MatrixSnapshot) => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)

    const { emit, view } = fixture(
      undefined,
      'en',
      undefined,
      vi.fn(async () => null),
      undefined,
      companyWorkspaceWithChannel('!launch:test')
    )

    await screen.findByRole('button', { name: 'Continue with Google' })
    emit(state)
    await screen.findByRole('textbox', { name: COMPOSER })

    return view
  }

  it("draw who joined and who is no longer in between the channel's messages, named as the chat names people", async () => {
    const view = await open(snapshotWith(confirmed))
    const lines = [...view.container.querySelectorAll<HTMLElement>('[data-matrix-membership-line]')]

    expect(lines.map(value => value.textContent)).toEqual([
      'You joined the channel',
      // The room still knows Linh: the chat names them as it does everywhere else.
      'Linh joined the channel',
      // Bảo has left the member list; the name that event gave is what is left to say.
      'Bảo is no longer in this channel'
    ])

    // By time: the two joins before the message, the departure after it. They are lines, not messages.
    const message = view.container.querySelector('[data-matrix-message-id="$hello"]')!
    expect(lines[1]!.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(message.compareDocumentPosition(lines[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(view.container.querySelectorAll('[data-matrix-message-id]')).toHaveLength(1)
  })

  it('draw none in a room the platform did not confirm as a channel, however the room itself claims', async () => {
    // Main publishes a room's own unconfirmed claim as an ordinary room (no type, no binding).
    const view = await open(snapshotWith({}))

    expect(view.container.querySelector('[data-matrix-message-id="$hello"]')).toBeTruthy()
    expect(view.container.querySelectorAll('[data-matrix-membership-line]')).toHaveLength(0)
  })
})

afterEach(() => {
  cleanup()

  if (originalScrollIntoView) {
    Object.defineProperty(Element.prototype, 'scrollIntoView', originalScrollIntoView)
  } else {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  }

  resetAllBindings()
  resetMatrixMacSourcesNotice()
  $assistantNameOverrides.set({})
  $matrixLastChatByAccount.set({})
  $matrixLastTeamSpaceRoom.set({})
  setMatrixDriveTaskScope(null, null)
  $outgoingEchoes.set([])
  // The window keeps closed boxes' drafts in memory; each test is a fresh window.
  clearLocalMatrixDrafts()
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'atumMatrix')
  Reflect.deleteProperty(window, 'atumDesktopServices')
  $matrixDesktopServices.set(null)
})

function fixture(
  snapshot: () => Promise<MatrixSnapshot> = async () => signedOut,
  /** `null`: a new install, where nobody has chosen a window language yet. */
  locale: 'en' | 'vi' | 'ja' | 'zh' | 'zh-hant' | null = 'en',
  pages?: MatrixPagesBridge,
  command: MatrixUiBridge['command'] = vi.fn(async () => null),
  drive?: MatrixDriveBridge,
  companies?: MatrixCompanyBridge,
  agentSources?: NonNullable<MatrixUiBridge['agentSources']>,
  bridgeOverrides: Partial<MatrixUiBridge> = {},
  cloudOnly = true
) {
  // MatrixApp owns its language scope. Fixtures must supply the same authority
  // as production: machine-local presentation while signed out, account-data
  // projection once signed in (never an overriding outer i18n provider).
  try {
    if (locale) {
      window.localStorage.setItem('io.atum.desktop.language', locale)
    } else {
      window.localStorage.removeItem('io.atum.desktop.language')
    }
  } catch {
    // Tests exercising a throwing localStorage getter skip fixture seeding.
  }

  const projectLocale = (state: MatrixSnapshot): MatrixSnapshot =>
    state.identity
      ? {
          ...state,
          // Current native hosts publish an authoritative roster with a ready session.
          // Individual startup tests override this when exercising loading or failure.
          agentRoster:
            (Object.hasOwn(state, 'agentRoster') ? state.agentRoster :
            (state.state === 'ready' ? { state: 'ready', since: state.readiness?.since ?? 0 } : undefined)),
          agents: state.agents?.map(agent =>
            agent.readiness || !agent.ready || agent.hermes !== 'ready'
              ? agent
              : { ...agent, readiness: { phase: 'ready', since: state.readiness?.since ?? 0 } }
          ),
          // The native SDK publishes one shortcut projection for every catalog app. An absent
          // account-data preference becomes the server-approved default only after the SDK is
          // ready; startup remains unknown/loading and therefore cannot guess a roster default.
          appShortcuts:
            state.appShortcuts ??
            (state.apps
              ? Object.fromEntries(
                  state.apps.apps.map(app => [
                    app.app_id,
                    state.state === 'ready'
                      ? { visibility: 'default' as const, status: 'ready' as const }
                      : { visibility: 'unknown' as const, status: 'loading' as const }
                  ])
                )
              : undefined),
          displayPreferences: {
            appearance: { value: 'system', writable: state.state === 'ready' },
            textSize: { value: 100, writable: state.state === 'ready' },
            ...state.displayPreferences,
            language: state.displayPreferences?.language ?? { value: locale ?? 'en', writable: state.state === 'ready' }
          }
        }
      : state

  let listener: ((state: MatrixSnapshot) => void) | undefined

  const unsubscribe = vi.fn(() => {
    listener = undefined
  })

  let firstRunSources = {
    macs: [],
    gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
    sources: [
      { kind: 'google.mail', optOutGate: 'google', availability: 'unavailable' as const, status: 'ready' as const, grantable: true },
      { kind: 'mac.files', optOutGate: 'folders', availability: 'unavailable' as const, status: 'ready' as const, grantable: true },
      { kind: 'mac.message-metadata', optOutGate: 'messages', availability: 'unavailable' as const, status: 'ready' as const, grantable: true },
      { kind: 'mac.browser-history', optOutGate: 'browser', availability: 'unavailable' as const, status: 'ready' as const, grantable: true },
      { kind: 'mac.location', optOutGate: 'location', availability: 'unavailable' as const, status: 'unavailable' as const, grantable: false },
      { kind: 'matrix.owner-rooms', optOutGate: 'team_spaces', availability: 'unavailable' as const, status: 'ready' as const, grantable: true }
    ]
  }

  const defaultAgentSources = {
    read: vi.fn(async () => firstRunSources),
    set: vi.fn(async (gate: keyof typeof firstRunSources.gates, enabled: boolean) => {
      firstRunSources = { ...firstRunSources, gates: { ...firstRunSources.gates, [gate]: enabled } }

      return firstRunSources
    })
  }

  const bridge: MatrixUiBridge = {
    pages,
    drive,
    companies,
    agentSources: agentSources ?? defaultAgentSources,
    windowFacts: vi.fn(async () => ({
      platform: 'darwin',
      isFullscreen: false,
      windowButtonPosition: { x: 12, y: 13 },
      overlayWidth: 0
    })),
    subscribeWindow: vi.fn(() => vi.fn()),
    setWindowMode: vi.fn(async () => {}),
    setWindowAppearance: vi.fn(async () => {}),
    snapshot: async () => projectLocale(await snapshot()),
    signIn: vi.fn(async () => {}),
    repairOwnerDevice: vi.fn(async () => ({ state: 'repaired' as const })),
    cancelOwnerDeviceRepair: vi.fn(async () => {}),
    cancelSignIn: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    endDeviceSession: vi.fn(async () => {}),
    dismissNewSignIn: vi.fn(async () => {}),
    document: vi.fn(async () => {}),
    arrangeWord: vi.fn(async () => {}),
    previewDocument: vi.fn(async () => ({
      token: 'preview',
      name: 'notes.txt',
      kind: 'text' as const,
      text: 'saved preview bytes'
    })),
    closeDocumentPreview: vi.fn(async () => {}),
    pdf: { show: vi.fn(async () => ({ shown: true })), hide: vi.fn(async () => {}), close: vi.fn(async () => {}) },
    readDomain: vi.fn(async () => ({ issuer: 'https://id.test/', subject: 'alice', principal: 'principal' })),
    // The full app is a beta account's; `bridgeOverrides` tries the rest (store/beta-features.ts).
    betaFeatures: vi.fn(async () => true),
    cancelDomain: vi.fn(async () => {}),
    enrollment: vi.fn(async () => ({ state: 'absent' as const, identity: null })),
    enrollHermes: vi.fn(async () => ({ state: 'ready' as const, identity: null })),
    setupAssistant: vi.fn(async () => {}),
    revokeHermes: vi.fn(async () => ({ state: 'absent' as const, identity: null })),
    connectHermes: vi.fn(async () => {}),
    invokeHermes: vi.fn(async () => ({ state: 'cancelled' as const })),
    sendAssistant: vi.fn(async () => ({ eventId: '$sent', result: { state: 'published' as const } })),
    recoverHermes: vi.fn(async () => ({ state: 'unknown' as const })),
    sendTurn: vi.fn(async () => ({ turnId: '00000000-0000-4000-8000-11e594f48195' })),
    retryTurn: vi.fn(async () => ({ turnId: '00000000-0000-4000-8000-e79acd97ac88' })),
    retryReadiness: vi.fn(async () => {}),
    openTopUp: vi.fn(async () => {}),
    openStorageSettings: vi.fn(async () => {}),
    cancelHermes: vi.fn(async () => {}),
    createAgent: vi.fn(async () => ({ principal: 'agent-principal', roomId: '!agent:test' })),
    importAgent: vi.fn(async () => ({ principal: 'imported-principal', roomId: '!imported:test' })),
    retireAgent: vi.fn(async () => ({ sessionCleanup: 'complete' as const })),
    listenHermes: vi.fn(async () => {}),
    setContinuousListening: vi.fn(async () => {}),
    stopListeningHermes: vi.fn(async () => {}),
    respondHermes: vi.fn(async () => {}),
    configureHermes: vi.fn(async () => ({ state: 'ready' as const })),
    command,
    openLink: vi.fn(async () => {}),
    subscribe: fn => {
      listener = fn

      return unsubscribe
    },
    ...bridgeOverrides
  }

  window.atumMatrix = bridge

  const view = render(
    fixtureCalls ? (
      <CallExperienceProvider source={fixtureCalls}>
        <MatrixApp cloudOnly={cloudOnly} />
      </CallExperienceProvider>
    ) : (
      <MatrixApp cloudOnly={cloudOnly} />
    )
  )

  return { bridge, view, unsubscribe, emit: (state: MatrixSnapshot) => act(() => listener?.(projectLocale(state))) }
}

function legacyFixture(
  snapshot: () => Promise<MatrixSnapshot> = async () => signedOut,
  locale: 'en' | 'vi' | 'ja' | 'zh' | 'zh-hant' = 'en',
  pages?: MatrixPagesBridge,
  command: MatrixUiBridge['command'] = vi.fn(async () => null),
  drive?: MatrixDriveBridge,
  companies?: MatrixCompanyBridge,
  agentSources?: NonNullable<MatrixUiBridge['agentSources']>,
  bridgeOverrides: Partial<MatrixUiBridge> = {}
) {
  return fixture(snapshot, locale, pages, command, drive, companies, agentSources, bridgeOverrides, false)
}

describe('isolated Matrix composition', () => {
  // Acme is an app this client has no code for: the whole journey is the catalog's.
  it.each(['Moon', 'Andy', 'Acme'])('opens %s legacy setup from its default roster row before account linking', async name => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const slug = name.toLowerCase()

    const app: AppDescriptor = {
      app: slug,
      app_id: '00000000-0000-4000-8000-11e594f48195',
      app_version_id: '00000000-0000-4000-8000-e79acd97ac88',
      name: { en: name },
      subtitle: null,
      description: null,
      icon: null,
      accent: null,
      affiliation: 'first_party',
      verified: true,
      verification: 'official',
      availability: 'available',
      roster_default: true,
      roster_order: 0,
      supported_modes: [],
      matrix_room_context: 'addressed_only',
      has_surface: true,
      has_history: name === 'Moon',
      link: { mode: 'external_account', state: 'never_linked' },
      bot: {
        v: 1,
        user_id: `@app-${slug}:atumplatform.com`,
        handle: `${slug}_bot`,
        display_name: name,
        avatar: { url: 'data:image/png;base64,cG9ydHJhaXQ=', sha256: 'a'.repeat(64) },
        device_generation: 1,
        device: { device_id: 'BOT_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
        state: 'active',
        groups: name === 'Moon',
        consent: 'required',
        disclosure_version: name === 'Moon' ? 2 : 1,
        open_route_id: 'chat',
        open_shared_memory: name === 'Moon',
        purchase_route_id: 'chat',
        transport_mode: 'legacy_turn'
      }
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      domainEnabled: true,
      apps: { state: 'ready', apps: [app], connections: {} },
      rooms: [],
      roomId: null
    }

    let currentStatus = {
      profile: 'atum.app-bot-status/1',
      consent: { state: 'required', disclosure_version: name === 'Moon' ? 2 : 1 },
      link: { state: 'never_linked', ready: false, available: true }
    }

    const botStatus = vi.fn(async () => currentStatus)

    const consent = vi.fn(async () => {
        currentStatus = {
          profile: 'atum.app-bot-status/1',
          consent: { state: 'accepted', disclosure_version: name === 'Moon' ? 2 : 1 },
          link: { state: 'linked', ready: true, available: true }
        }

        return currentStatus
      }),
      connection = vi.fn(),
      botIntakeStatus = vi.fn(async () =>
        name === 'Moon'
          ? {
              complete: false,
              fields: [{ name: 'preferred_name', type: 'text', label: null, placeholder: null, options: [] }]
            }
          : { complete: true, fields: [] }
      ),
      botIntakeSubmit = vi.fn(async () => ({ complete: true, fields: [] })),
      send = vi.fn(async () => ({
        eventId: '$bot-request',
        result: { state: 'publication_pending' as const }
      }))

    let catalogApp = app

    const history = vi.fn(async () => ({
      profile: 'atum.app-history/1' as const,
      appId: app.app_id,
      appVersionId: app.app_version_id,
      entries: [
        {
          id: 'moon-web-1',
          revision: 1,
          occurredAt: Date.parse('2026-10-12T01:02:03Z'),
          role: 'owner' as const,
          source: { id: 'web', label: { en: 'Moon web', vi: 'Moon web' } },
          text: 'Earlier on Moon web'
        }
      ],
      nextCursor: null,
      hasMore: false,
      freshnessMs: 0
    }))

    const menu = vi.fn(async () => ({
      app: catalogApp,
      routes: [],
      actions:
        name === 'Moon'
          ? [
              {
                id: 'readings',
                label: { en: 'Readings', vi: 'Luận giải' },
                icon: 'book-2',
                session: 'required' as const
              }
            ]
          : []
    }))

    const appView = {
      open: vi.fn(async () => ({ viewId: 'app-view' })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      reload: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    let finishOpening = () => {}

    const opening = new Promise<void>(resolve => {
      finishOpening = resolve
    })

    const chat = vi.fn(async () => {
      await opening
      f.emit({
        ...state,
        destination: { kind: 'room', roomId: '!bot:test' },
        roomId: '!bot:test',
        rooms: [
          {
            id: '!bot:test',
            name,
            membership: 'join',
            encrypted: true,
            direct: true,
            participants: [
              { userId: '@owner:test', membership: 'join' },
              { userId: app.bot!.user_id, membership: 'invite' }
            ]
          }
        ]
      })

      return '!bot:test'
    })

    let finishRefresh = () => {}

    const refresh = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finishRefresh = resolve
        })
    )

    f.bridge.apps = {
      chat,
      botStatus,
      botConsent: consent,
      botIntakeStatus,
      botIntakeSubmit,
      botIntakeBegin: vi.fn(async () => {}),
      botIntakeCancel: vi.fn(async () => {}),
      connection,
      refresh,
      send,
      history,
      menu,
      view: appView,
      onReturn: () => () => {}
    } as unknown as MatrixUiBridge['apps']
    f.emit(state)
    const row = await screen.findByRole('button', { name: new RegExp(`^${name}`) })
    expect(row.textContent).not.toContain('App')
    expect(row.querySelector('[data-app-catalog-avatar]')?.getAttribute('src')).toBe(app.bot!.avatar.url)
    fireEvent.click(row)
    await screen.findByText('Opening chat…')
    expect(row.getAttribute('aria-busy')).toBe('true')
    expect(row.hasAttribute('disabled')).toBe(true)
    fireEvent.click(row)
    expect(chat).toHaveBeenCalledOnce()
    await act(async () => {
      finishOpening()
    })
    await screen.findByText(`Chat with ${name} right here in Atum.`)
    await waitFor(() => expect(botStatus).toHaveBeenCalledWith(app.app_id))
    expect(chat).toHaveBeenCalledWith(app.app_id, 'en')
    expect(screen.queryByRole('group', { name: 'Send to' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Start chat' })).toBeTruthy()
    // One short line and one button, in the middle of the chat panel: no wall of text.
    const dialog = screen.getByRole('dialog', { name })
    expect(dialog.closest('[data-app-start-center]')?.parentElement?.hasAttribute('data-atum-chat')).toBe(true)
    expect(f.view.container.querySelectorAll('[data-app-bot-setup] li')).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true)
    expect(consent).not.toHaveBeenCalled()
    expect(connection).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()

    // The full terms are one tap away, and reading them agrees to nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Learn more' }))
    const terms = await screen.findByRole('dialog')
    expect(terms.querySelectorAll('li')).toHaveLength(name === 'Moon' ? 7 : 6)
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).find(button => button.textContent === 'Close')!)
    await screen.findByRole('dialog', { name })
    expect(consent).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Start chat' }))
    await waitFor(() => expect(consent).toHaveBeenCalledWith(app.app_id, name === 'Moon' ? 2 : 1, 'en'))
    const target = { appVersionId: app.app_version_id, profile: null, locale: 'en', owner: state.identity, roomId: '!bot:test' }
    await waitFor(() => expect(botIntakeStatus).toHaveBeenCalledWith(app.app_id, target))

    if (name === 'Moon') {
      fireEvent.change(await screen.findByLabelText('Preferred name'), { target: { value: 'Minh' } })
      fireEvent.click(screen.getByRole('button', { name: 'Start conversation' }))
      await waitFor(() => expect(botIntakeSubmit).toHaveBeenCalledWith(app.app_id, { preferred_name: 'Minh' }, target, undefined, expect.any(String)))
    } else {
      expect(screen.queryByRole('dialog', { name: /Finish setting up/ })).toBeNull()
      expect(botIntakeSubmit).not.toHaveBeenCalled()
    }

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true)
    await act(async () => {
      finishRefresh()
    })
    await waitFor(() => expect(f.view.container.querySelector('[data-app-bot-setup]')).toBeNull())
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true)
    catalogApp = {
      ...app,
      link: { ...app.link, state: 'linked' },
      bot: { ...app.bot!, consent: 'accepted' }
    }
    f.emit({
      ...state,
      destination: { kind: 'room', roomId: '!bot:test' },
      roomId: '!bot:test',
      apps: { state: 'ready', apps: [catalogApp], connections: {} },
      rooms: [
        {
          id: '!bot:test',
          name,
          membership: 'join',
          encrypted: true,
          direct: true,
          participants: [
            { userId: '@owner:test', membership: 'join' },
            { userId: app.bot!.user_id, membership: 'join' }
          ]
        }
      ]
    })

    if (name === 'Moon') {
      expect(await screen.findByText('Earlier on Moon web')).toBeTruthy()
      expect(screen.getByText(/Moon web ·/)).toBeTruthy()
      expect(history).toHaveBeenCalledWith(app.app_id, null)
      const plus = screen.getByRole('button', { name: 'More actions' })
      // jsdom delivers events to a disabled button; a browser does not. The attribute is the truth:
      // the bot is this chat's implicit recipient, and that must not grey out the "+" that opens its screens.
      expect(plus.hasAttribute('disabled')).toBe(false)
      fireEvent.pointerDown(plus, {
        button: 0,
        ctrlKey: false,
        pointerType: 'mouse'
      })
      expect(await screen.findByRole('menuitem', { name: 'Readings' })).toBeTruthy()
      // A message to an app is text only: Files stays in the one "+" greyed, with the reason, and no picker runs.
      const files = screen.getByRole('menuitem', { name: 'Files' })
      expect(files.getAttribute('aria-disabled')).toBe('true')
      expect(window.document.getElementById(files.getAttribute('aria-describedby')!)?.textContent)
        .toBe('Moon can only read text messages for now.')
      expect((screen.getByLabelText('Attach file (up to 20 MB)') as HTMLInputElement).disabled).toBe(true)
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Readings' }))
      await waitFor(() => expect(appView.open).toHaveBeenCalledWith({ app: 'moon', panelNavigation: true, route_id: 'readings', locale: 'en', background: expect.stringMatching(/^#[0-9a-f]{6}$/), fresh: true }))
      expect(f.view.container.querySelector('[data-atum-app-view-route="readings"]')).toBeTruthy()
    } else {
      expect(history).not.toHaveBeenCalled()
    }

    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: `Hello ${name}` } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(false))
    expect(connection).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(send).toHaveBeenCalledWith(app.app_id, '!bot:test', `Hello ${name}`, 'en'))
    fireEvent.click(screen.getByRole('button', { name: `Open ${name}` }))
    await waitFor(() => expect(f.view.container.querySelector(`[data-app-bot-panel="${slug}"]`)).toBeTruthy())
    expect(f.view.container.querySelectorAll('[data-app-bot-disclosure]')).toHaveLength(0)
  })

  // Quill is an app this client has no code for: the window opens its chat by the same steps as any app's.
  const quill = (): AppDescriptor => ({
    app: 'quill_desk',
    app_id: '00000000-0000-4000-8000-a499ea1345d3',
    app_version_id: '00000000-0000-4000-8000-b1428d1b7e2c',
    name: { en: 'Quill' },
    subtitle: null,
    description: null,
    icon: null,
    accent: null,
    affiliation: 'first_party',
    verified: true,
    verification: 'official',
    availability: 'available',
    roster_default: true,
    roster_order: 0,
    supported_modes: [],
    matrix_room_context: 'addressed_only',
    has_surface: false,
    link: { mode: 'external_account', state: 'never_linked' },
    bot: {
      v: 1,
      user_id: '@app-quill_desk:atumplatform.com',
      handle: 'quill_desk_bot',
      display_name: 'Quill',
      avatar: { url: 'data:image/png;base64,cG9ydHJhaXQ=', sha256: 'a'.repeat(64) },
      device_generation: 1,
      device: { device_id: 'BOT_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
      state: 'active',
      groups: false,
      consent: 'required',
      disclosure_version: 1,
      open_route_id: 'chat',
      open_shared_memory: false,
      purchase_route_id: 'chat'
    }
  })

  /** The bridge of a window whose only app is Quill; its first `chat` call fails as sync does not bring the room. */
  function quillWindow(f: ReturnType<typeof fixture>, app: AppDescriptor, state: MatrixSnapshot) {
    const chat = vi
      .fn<(appId: string, locale: string) => Promise<string>>()
      .mockRejectedValueOnce(new Error("Error invoking remote method 'matrix:ui': Error: matrix_app_bot_syncing"))
      .mockImplementationOnce(async () => {
        f.emit({
          ...state,
          destination: { kind: 'room', roomId: '!bot:test' },
          roomId: '!bot:test',
          rooms: [
            {
              id: '!bot:test',
              name: 'Quill',
              membership: 'join',
              encrypted: false,
              direct: true,
              participants: [
                { userId: '@owner:test', membership: 'join' },
                { userId: app.bot!.user_id, membership: 'join' }
              ]
            }
          ]
        })

        return '!bot:test'
      })

    f.bridge.apps = {
      chat,
      botStatus: vi.fn(async () => ({
        profile: 'atum.app-bot-status/1',
        consent: { state: 'required', disclosure_version: 1 },
        link: { state: 'never_linked', ready: false, available: true }
      })),
      history: vi.fn(async () => ({ entries: [], nextCursor: null, hasMore: false })),
      menu: vi.fn(async () => ({ app, routes: [], actions: [] })),
      onReturn: () => () => {}
    } as unknown as MatrixUiBridge['apps']

    return chat
  }

  const quillState = (app: AppDescriptor): MatrixSnapshot => ({
    ...signedOut,
    state: 'ready',
    identity: { userId: '@owner:test', deviceId: 'OWNER' },
    domainEnabled: true,
    apps: { state: 'ready', apps: [app], connections: {} },
    rooms: [],
    roomId: null
  })

  // The first click on an app's bot on a new account: its room can be made before sync has brought it, and
  // a chat that has not come must end in the failure band with a Retry, never in an empty window.
  it('says an app chat is taking long to open, offers Retry in the failure band, and opens it on Retry', async () => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const app = quill()
    const state = quillState(app)
    const chat = quillWindow(f, app, state)
    f.emit(state)

    const row = await screen.findByRole('button', { name: /^Quill/ })
    fireEvent.click(row)

    // The failure is said where failures are, by name, with its one action; the roster is usable again.
    const sentence = await screen.findByText('The chat with Quill is taking longer than usual to open. Try again.')
    const band = sentence.closest('[data-matrix-failure]')
    expect(band?.getAttribute('data-matrix-failure')).toBe('app_bot_syncing')
    expect(screen.queryByText('Opening chat…')).toBeNull()
    expect(row.hasAttribute('disabled')).toBe(false)
    // Nothing was selected, so the window is not left on a room it cannot draw.
    expect(screen.queryByText('Chat with Quill right here in Atum.')).toBeNull()

    const retry = within(band as HTMLElement).getByRole('button', { name: 'Retry' })
    fireEvent.click(retry)

    // Retry is the same pick: the row says the chat is opening again, and the failure is gone.
    expect(screen.queryByText('The chat with Quill is taking longer than usual to open. Try again.')).toBeNull()
    await screen.findByText('Chat with Quill right here in Atum.')
    expect(chat).toHaveBeenCalledTimes(2)
    expect(chat).toHaveBeenLastCalledWith(app.app_id, 'en')
    expect(f.view.container.querySelector('[data-matrix-failure]')).toBeNull()
  })

  // The Store card's Open is the same action. Its failure used to be a generic "Apps are unavailable" notice
  // that named no cause and had no way to try the same chat again.
  it('says the same, with the same Retry, when the chat is opened from its Store card', async () => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const app = quill()
    const state = { ...quillState(app), destination: { kind: 'discover' as const } }
    const chat = quillWindow(f, app, state)
    f.emit(state)

    const card = await waitFor(() => {
      const found = f.view.container.querySelector<HTMLElement>('[data-store-app]')
      expect(found).toBeTruthy()

      return found as HTMLElement
    })

    fireEvent.click(within(card).getByRole('button', { name: /^(Open|Add): Quill$/u }))

    const sentence = await screen.findByText('The chat with Quill is taking longer than usual to open. Try again.')
    const band = sentence.closest('[data-matrix-failure]')
    expect(band?.getAttribute('data-matrix-failure')).toBe('app_bot_syncing')
    // Not the page's catalog notice: this is a chat that was slow, not a catalog that is gone.
    expect(screen.queryByText('Apps are unavailable right now.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Refresh apps' })).toBeNull()
    expect(chat).toHaveBeenCalledTimes(1)

    // Retry opens the same app's chat again, from the failure band.
    fireEvent.click(within(band as HTMLElement).getByRole('button', { name: 'Retry' }))
    await screen.findByText('Chat with Quill right here in Atum.')
    expect(chat).toHaveBeenCalledTimes(2)
    expect(chat).toHaveBeenNthCalledWith(1, app.app_id, 'en')
    expect(chat).toHaveBeenNthCalledWith(2, app.app_id, 'en')
    expect(screen.queryByText('The chat with Quill is taking longer than usual to open. Try again.')).toBeNull()
    expect(f.view.container.querySelector('[data-matrix-failure]')).toBeNull()
  })

  it('talks to Moon in a group through ordinary @mentions and replies, without a bot recipient mode', async () => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const moon: AppDescriptor = {
      app: 'moon',
      app_id: '00000000-0000-4000-8000-11e594f48195',
      app_version_id: '00000000-0000-4000-8000-e79acd97ac88',
      name: { en: 'Moon' },
      subtitle: null,
      description: null,
      icon: null,
      accent: null,
      affiliation: 'first_party',
      verified: true,
      verification: 'official',
      availability: 'available',
      roster_default: true,
      roster_order: 0,
      supported_modes: [],
      matrix_room_context: 'addressed_only',
      has_surface: true,
      link: { mode: 'external_account', state: 'linked' },
      bot: {
        v: 1,
        user_id: '@app-moon:atumplatform.com',
        handle: 'moon_bot',
        display_name: 'Moon',
        avatar: { url: 'data:image/png;base64,cG9ydHJhaXQ=', sha256: 'a'.repeat(64) },
        device_generation: 1,
        device: { device_id: 'MOON_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
        state: 'active',
        groups: true,
        consent: 'accepted',
        disclosure_version: 1,
        open_route_id: 'chat',
        open_shared_memory: true,
        purchase_route_id: 'chat'
      }
    }

    const bot = moon.bot!

    const send = vi.fn(async () => ({
      eventId: '$moon-request',
      result: { state: 'publication_pending' as const }
    }))

    f.bridge.apps = { send, onReturn: () => () => {} } as unknown as MatrixUiBridge['apps']

    const room = {
      id: '!friends:test',
      name: 'Friends',
      membership: 'join' as const,
      encrypted: true,
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: bot.user_id, membership: 'join' },
        { userId: '@linh:test', membership: 'join' }
      ]
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      apps: { state: 'ready', apps: [moon], connections: {} },
      rooms: [room],
      roomId: room.id,
      members: [
        { userId: '@owner:test', name: 'Owner', membership: 'join', canRemove: false },
        { userId: bot.user_id, name: 'Moon', membership: 'join', canRemove: false },
        { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }
      ],
      messages: []
    }

    f.emit(state)
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    expect(screen.queryByRole('group', { name: 'Send to' })).toBeNull()

    fireEvent.change(composer, { target: { value: 'Hello everyone' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(f.bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: room.id, body: 'Hello everyone', transactionId: TXN })
    )
    expect(send).not.toHaveBeenCalled()

    fireEvent.change(composer, { target: { value: '@Moon can you help?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(send).toHaveBeenCalledWith(moon.app_id, room.id, '@Moon can you help?', 'en'))

    const answer = {
      id: '$moon-answer',
      sender: bot.user_id,
      body: 'Of course.',
      timestamp: 2,
      own: false,
      encrypted: true,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false,
      appBot: {
        appId: moon.app_id,
        kind: 'reply' as const,
        authenticated: true as const,
        turnId: '00000000-0000-4000-8000-993224b4fe85',
        part: 1,
        parts: 1
      }
    }

    f.emit({ ...state, messages: [answer] })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-message-id="$moon-answer"]')).toBeTruthy())
    const message = window.document.querySelector<HTMLElement>('[data-matrix-message-id="$moon-answer"]')!
    chooseMessageOption(message, 'Reply')
    await waitFor(() =>
      expect(window.document.querySelector('[data-matrix-composer-context="reply"]')?.textContent).toContain('Moon')
    )
    expect(await screen.findByText(/Moon will see this quoted message/)).toBeTruthy()
    fireEvent.change(composer, { target: { value: 'Tell me more' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(send).toHaveBeenLastCalledWith(moon.app_id, room.id, 'Tell me more', 'en', '$moon-answer', undefined)
    )

    const human = {
      ...answer,
      id: '$linh-question',
      sender: '@linh:test',
      body: 'Should I take the new role?',
      timestamp: 3,
      appBot: undefined
    }

    f.emit({ ...state, messages: [answer, human] })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-message-id="$linh-question"]')).toBeTruthy())
    const humanMessage = window.document.querySelector<HTMLElement>('[data-matrix-message-id="$linh-question"]')!
    chooseMessageOption(humanMessage, 'Reply')
    fireEvent.change(composer, { target: { value: '@Moon what do you think?' } })
    expect(await screen.findByText("Moon won't see the message you're replying to.")).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ask Moon about this' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(send).toHaveBeenLastCalledWith(
        moon.app_id,
        room.id,
        '@Moon what do you think?',
        'en',
        '$linh-question',
        undefined
      )
    )

    chooseMessageOption(humanMessage, 'Reply')
    fireEvent.change(composer, { target: { value: '@Moon use this context' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Ask Moon about this' }))
    expect(await screen.findByText(/Moon will see this quoted message/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(send).toHaveBeenLastCalledWith(
        moon.app_id,
        room.id,
        '@Moon use this context',
        'en',
        '$linh-question',
        '$linh-question'
      )
    )

    const appSendCount = send.mock.calls.length
    const pausedMoon: AppDescriptor = { ...moon, bot: { ...bot, state: 'paused' } }
    f.emit({ ...state, apps: { state: 'ready', apps: [pausedMoon], connections: {} }, messages: [answer, human] })
    fireEvent.change(composer, { target: { value: '@Moon this stays a normal room message' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(f.bridge.command).toHaveBeenLastCalledWith({
        kind: 'send',
        roomId: room.id,
        body: '@Moon this stays a normal room message',
        mentions: [bot.user_id],
        transactionId: TXN
      })
    )
    expect(send).toHaveBeenCalledTimes(appSendCount)

    const andy: AppDescriptor = {
      ...moon,
      app: 'andy',
      app_id: '00000000-0000-4000-8000-85d027de6061',
      app_version_id: '00000000-0000-4000-8000-dd7df1164681',
      name: { en: 'Andy' },
      bot: {
        ...bot,
        user_id: '@app-andy:atumplatform.com',
        handle: 'andy_bot',
        display_name: 'Andy'
      }
    }

    const twoBotRoom = {
      ...room,
      participants: [...room.participants, { userId: andy.bot!.user_id, membership: 'join' as const }]
    }

    f.emit({
      ...state,
      apps: { state: 'ready', apps: [moon, andy], connections: {} },
      rooms: [twoBotRoom],
      members: [...state.members!, { userId: andy.bot!.user_id, name: 'Andy', membership: 'join', canRemove: false }],
      messages: [answer, human]
    })
    fireEvent.change(composer, { target: { value: '@Moon and @Andy compare notes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(f.bridge.command).toHaveBeenLastCalledWith({
        kind: 'send',
        roomId: room.id,
        body: '@Moon and @Andy compare notes',
        mentions: [bot.user_id, andy.bot!.user_id],
        transactionId: TXN
      })
    )
    expect(send).toHaveBeenCalledTimes(appSendCount)

    f.emit({ ...state, messages: [answer, human] })
    const file = new File(['notes'], 'notes.txt', { type: 'text/plain' })
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [file] } })
    fireEvent.change(composer, { target: { value: '@Moon read the attached notes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(f.bridge.command).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'attach',
          roomId: room.id,
          name: 'notes.txt'
        })
      )
    )
    await waitFor(() =>
      expect(f.bridge.command).toHaveBeenLastCalledWith({
        kind: 'send',
        roomId: room.id,
        body: '@Moon read the attached notes',
        mentions: [bot.user_id],
        transactionId: TXN
      })
    )
    expect(send).toHaveBeenCalledTimes(appSendCount)

    const bea = {
      principal: 'bea-principal',
      userId: '@bea:test',
      name: 'Bea',
      isDefault: false,
      ready: true,
      hermes: 'ready' as const,
      atumModel: true
    }

    f.emit({
      ...state,
      agents: [bea],
      rooms: [
        {
          ...room,
          participants: [...room.participants, { userId: bea.userId, membership: 'join' as const }]
        }
      ],
      messages: [answer, human]
    })
    expect(screen.queryByRole('group', { name: 'Send to' })).toBeNull()
    fireEvent.change(composer, { target: { value: '@Bea help plan' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(f.bridge.command).toHaveBeenLastCalledWith({
        kind: 'send',
        roomId: room.id,
        body: '@Bea help plan',
        mentions: [bea.userId],
        transactionId: TXN
      })
    )
    expect(send).toHaveBeenCalledTimes(appSendCount)
  })

  // Preserve the recovery and user-visible behavior covered by this path.
  it('names Moon when a message to it is refused, and keeps the words in the box', async () => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const moon: AppDescriptor = {
      app: 'moon',
      app_id: '00000000-0000-4000-8000-11e594f48195',
      app_version_id: '00000000-0000-4000-8000-e79acd97ac88',
      name: { en: 'Moon' },
      subtitle: null,
      description: null,
      icon: null,
      accent: null,
      affiliation: 'first_party',
      verified: true,
      verification: 'official',
      availability: 'available',
      roster_default: true,
      roster_order: 0,
      supported_modes: [],
      matrix_room_context: 'addressed_only',
      has_surface: true,
      link: { mode: 'external_account', state: 'linked' },
      bot: {
        v: 1,
        user_id: '@app-moon:atumplatform.com',
        handle: 'moon_bot',
        display_name: 'Moon',
        avatar: { url: 'data:image/png;base64,cG9ydHJhaXQ=', sha256: 'a'.repeat(64) },
        device_generation: 1,
        device: { device_id: 'MOON_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
        state: 'active',
        groups: true,
        consent: 'accepted',
        disclosure_version: 1,
        open_route_id: 'chat',
        open_shared_memory: true,
        purchase_route_id: 'chat'
      }
    }

    const bot = moon.bot!

    const send = vi.fn(async () => {
      throw new Error("Error invoking remote method 'matrix:ui': Error: matrix_app_bot_starting")
    })

    f.bridge.apps = { send, onReturn: () => () => {} } as unknown as MatrixUiBridge['apps']

    const room = {
      id: '!friends:test',
      name: 'Friends',
      membership: 'join' as const,
      encrypted: true,
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: bot.user_id, membership: 'join' },
        { userId: '@linh:test', membership: 'join' }
      ]
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      apps: { state: 'ready', apps: [moon], connections: {} },
      rooms: [room],
      roomId: room.id,
      members: [
        { userId: '@owner:test', name: 'Owner', membership: 'join', canRemove: false },
        { userId: bot.user_id, name: 'Moon', membership: 'join', canRemove: false },
        { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }
      ],
      messages: []
    }

    f.emit(state)
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: '@Moon can you help?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(send).toHaveBeenCalledWith(moon.app_id, room.id, '@Moon can you help?', 'en'))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-failure]')?.textContent).toContain('Moon is starting up'))
    expect(screen.queryByText('This assistant isn’t available right now. Try again in a moment.')).toBeNull()
    await waitFor(() => expect((composer as HTMLTextAreaElement).value).toBe('@Moon can you help?'))
  })

  it.each(['direct', 'Andy', 'Skinexa'] as const)('uses catalog setup from the Bot API roster (%s)', async kind => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const direct = kind === 'direct'
    const name = direct ? 'Acme' : kind
    const slug = name.toLowerCase()
    const profile = 'atum.app-intake-direct/1'
    // The product cases exercise their published no-form behavior with synthetic identities.
    const registration = kind === 'Andy'
      ? { appId: 'f66b355e-91f3-4fb3-9f03-9ab9bf35ea66', versionId: 'e3458393-b9a0-4d60-9cf7-cf5f32143037' }
      : kind === 'Skinexa'
        ? { appId: '97ba0332-561d-482b-8624-c11cc47dce42', versionId: '0e9f99f2-5a50-43b9-8a03-6ca0aa523248' }
        : ACME
    const app = botApp({ ...ACME, ...registration, slug, name },
      direct ? { intake_profile: profile } : {}, { transport_mode: 'bot_api' })
    const room: MatrixRoom = {
      id: '!provider:test', name, membership: 'join', encrypted: false, direct: true,
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: app.bot.user_id, membership: 'join' }
      ]
    }
    const state: MatrixSnapshot = {
      ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' },
      domainEnabled: true, apps: { state: 'ready', apps: [app], connections: {} },
      rooms: [], roomId: null, messages: [], typing: []
    }
    let readyLink = 'first-link'
    const setup = vi.fn(async () => ({ state: 'ready', linkKey: readyLink }))
    const bot = {
      profile: 'atum.app-bot-status/1',
      consent: { state: 'required', disclosure_version: 1 },
      link: { state: 'linked', ready: true, available: true }
    }
    const botStatus = vi.fn(async () => bot)
    const consent = vi.fn(async () => {
      bot.consent.state = 'accepted'
      return bot
    })
    const draft = { schemaRevision: 'alternate-1', sessionId: '6a9176e5-fbd5-4014-ada8-0429bb0e3c4d' }
    const secondDraft = { schemaRevision: 'alternate-2', sessionId: 'edfd7747-bc24-4ef4-aaa2-465c1af85a4e' }
    const intakeStatus = vi.fn(async () => ({
      complete: false, draft: readyLink === 'first-link' ? draft : secondDraft,
      fields: [
        { name: 'subject', type: 'text', label: 'What would you like to focus on?', required: true, options: [], placeholder: null },
        { name: 'daily_time', type: 'time', label: 'Preferred reminder time', required: false, options: [], placeholder: null }
      ]
    }))
    const submit = vi.fn(async () => ({ complete: true, fields: [] }))
    const chat = vi.fn(async () => {
      f.emit({
        ...state, rooms: [room], roomId: room.id, destination: { kind: 'room', roomId: room.id },
        members: [
          { userId: '@owner:test', name: 'Owner', membership: 'join', canRemove: false },
          { userId: app.bot.user_id, name, membership: 'join', canRemove: false }
        ]
      })
      return room.id
    })
    f.bridge.apps = {
      chat, botStatus, botConsent: consent, botIntakeSetup: setup, botIntakeStatus: intakeStatus,
      botIntakeSubmit: submit, botIntakeBegin: vi.fn(async () => {}), botIntakeCancel: vi.fn(async () => {}),
      refresh: vi.fn(async () => {}),
      menu: vi.fn(async () => ({ app, routes: [], actions: [] })), onReturn: () => () => {}
    } as unknown as MatrixUiBridge['apps']
    f.emit(state)
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }))
    await waitFor(() => expect(chat).toHaveBeenCalledWith(app.app_id, 'en'))
    await screen.findByRole('textbox', { name: COMPOSER })

    if (!direct) {
      expect(setup).not.toHaveBeenCalled()
      expect(intakeStatus).not.toHaveBeenCalled()
      expect(screen.queryByRole('button', { name: 'Start chat' })).toBeNull()
      return
    }

    const target = { profile, appVersionId: app.app_version_id, locale: 'en', owner: state.identity, roomId: room.id }
    await waitFor(() => expect(setup).toHaveBeenCalledWith(app.app_id, target))
    expect(consent).not.toHaveBeenCalled()
    expect(intakeStatus).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Start chat' }))
    const disclosure = await screen.findByRole('dialog')
    expect(disclosure.querySelector('[data-app-bot-disclosure]')).toBeTruthy()
    expect(consent).not.toHaveBeenCalled()
    fireEvent.click(within(disclosure).getByRole('button', { name: 'Start chat' }))
    await waitFor(() => expect(consent).toHaveBeenCalledWith(app.app_id, 1, 'en'))

    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    const answer = await screen.findByLabelText('What would you like to focus on?')
    fireEvent.change(answer, { target: { value: 'Synthetic test answer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start conversation' }))
    await waitFor(() => expect(submit).toHaveBeenCalledWith(app.app_id, { subject: 'Synthetic test answer' },
      { ...target, linkKey: 'first-link' }, draft, expect.any(String)))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Finish setting up/ })).toBeNull())
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()

    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Hello Acme' } })
    const send = screen.getByRole('button', { name: 'Send' })
    await waitFor(() => expect(send.hasAttribute('disabled')).toBe(false))
    fireEvent.click(send)
    await waitFor(() => expect(f.bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: room.id, body: 'Hello Acme', transactionId: TXN }))

    // The catalog, room, and ready flag stay the same when a second provider account replaces the first.
    readyLink = 'second-link'
    fireEvent(window, new Event('focus'))
    fireEvent.change(composer, { target: { value: 'Wait for the second intake' } })
    await screen.findByRole('button', { name: 'Continue' })
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true)
    expect(consent).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.change(await screen.findByLabelText('What would you like to focus on?'), { target: { value: 'Second account answer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start conversation' }))
    await waitFor(() => expect(submit).toHaveBeenLastCalledWith(app.app_id, { subject: 'Second account answer' },
      { ...target, linkKey: 'second-link' }, secondDraft, expect.any(String)))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(false))
  })

  it('uses signed Bot API mode before the first reply, then trusts reply metadata for rendering', async () => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const moon: AppDescriptor = {
      app: 'moon',
      app_id: '00000000-0000-4000-8000-11e594f48195',
      app_version_id: '00000000-0000-4000-8000-e79acd97ac88',
      name: { en: 'Moon' },
      subtitle: null,
      description: null,
      icon: null,
      accent: null,
      affiliation: 'first_party',
      verified: true,
      verification: 'official',
      availability: 'available',
      roster_default: true,
      roster_order: 0,
      supported_modes: [],
      matrix_room_context: 'addressed_only',
      has_surface: true,
      link: { mode: 'external_account', state: 'never_linked' },
      bot: {
        v: 1,
        user_id: '@app-moon:atumplatform.com',
        handle: 'moon_bot',
        display_name: 'Moon',
        avatar: { url: 'data:image/png;base64,cG9ydHJhaXQ=', sha256: 'a'.repeat(64) },
        device_generation: 1,
        device: { device_id: 'MOON_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
        state: 'active',
        groups: false,
        consent: 'required',
        disclosure_version: 1,
        open_route_id: 'chat',
        open_shared_memory: true,
        purchase_route_id: 'chat',
        transport_mode: 'bot_api'
      }
    }

    const room: MatrixRoom = {
      id: '!moon:test',
      name: 'Moon',
      membership: 'join',
      encrypted: false,
      direct: true,
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: moon.bot!.user_id, membership: 'join' }
      ]
    }

    const botMessage: MatrixSnapshot['messages'][number] = {
      id: '$moon-answer',
      sender: moon.bot!.user_id,
      body: 'Sign in to continue',
      timestamp: 1,
      own: false,
      encrypted: false,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false,
      botApi: {
        version: 'io.atum.bot_api/1',
        botId: '00000000-0000-4000-8000-f6222a1106ee',
        publicMessageId: 43,
        fallbackText: 'Sign in to continue',
        formattedBody: 'Sign in to <strong>continue</strong>',
        keyboard: [[{ label: 'Sign in', kind: 'url', url: 'https://moon.example/sign-in#continue' }]]
      }
    }

    const legacySend = vi.fn(async () => ({
      eventId: '$legacy-turn',
      result: { state: 'publication_pending' as const }
    }))

    const appOpen = vi.fn(async () => ({ viewId: 'native-moon' }))

    const appMenu: MatrixAppMenu = {
      app: moon,
      routes: [
        { id: 'chat', label: { en: 'Chat', vi: 'Trò chuyện' }, icon: 'chat', session: 'required' },
        { id: 'readings', label: { en: 'Readings', vi: 'Luận giải' }, icon: 'sparkles', session: 'required' }
      ],
      actions: [{ id: 'readings', label: { en: 'Readings', vi: 'Luận giải' }, icon: 'sparkles', session: 'required' }]
    }

    f.bridge.apps = {
      menu: vi.fn(async () => appMenu),
      send: legacySend,
      onReturn: () => () => {},
      view: {
        open: appOpen,
        close: vi.fn(async () => ({ ok: true as const })),
        setVisibility: vi.fn(async () => ({ ok: true as const })),
        setBounds: vi.fn(async () => ({ ok: true as const })),
        focus: vi.fn(async () => ({ ok: true as const })),
        reload: vi.fn(async () => ({ ok: true as const })),
        onState: () => () => {}
      }
    } as unknown as MatrixUiBridge['apps']

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      apps: { state: 'ready', apps: [moon], connections: {} },
      rooms: [room],
      roomId: room.id,
      members: [
        { userId: '@owner:test', name: 'Owner', membership: 'join', canRemove: false },
        { userId: moon.bot!.user_id, name: moon.bot!.user_id, membership: 'join', canRemove: false }
      ],
      messages: [],
      typing: []
    }

    f.emit(state)

    // An app's chat wears the app's squircle in the title bar and its roster row (STYLE.md §5).
    const titleFace = await waitFor(() => {
      const found = window.document.querySelector('[data-matrix-header-identity] [data-app-catalog-avatar]')
      expect(found).toBeTruthy()

      return found!
    })
    expect(titleFace.getAttribute('data-face')).toBe('app')
    expect(window.document.querySelector(`[data-matrix-app-bot="${moon.app_id}"] .atum-avatar`)?.getAttribute('data-face')).toBe('app')

    expect(screen.queryByText('continue')).toBeNull()
    expect(f.view.container.querySelector('[data-app-bot-setup]')).toBeNull()

    fireEvent.pointerDown(await screen.findByRole('button', { name: 'More actions' }), {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse'
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Readings' }))
    await waitFor(() => expect(appOpen).toHaveBeenCalledWith({ app: 'moon', panelNavigation: true, route_id: 'readings', locale: 'en', background: expect.stringMatching(/^#[0-9a-f]{6}$/), fresh: true }))

    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Hello Moon' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(f.bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: room.id, body: 'Hello Moon', transactionId: TXN })
    )
    expect(legacySend).not.toHaveBeenCalled()

    const encryptedRoom = { ...room, encrypted: true }
    const encryptedBotMessage = { ...botMessage, encrypted: true }

    f.emit({ ...state, rooms: [encryptedRoom], messages: [encryptedBotMessage], typing: [moon.bot!.user_id] })
    await waitFor(() => expect(f.view.container.querySelector('[data-matrix-bot-api-keyboard]')).toBeNull())

    f.emit({
      ...state,
      rooms: [encryptedRoom],
      messages: [
        {
          ...encryptedBotMessage,
          appBot: { appId: moon.app_id, kind: 'bot_api', authenticated: true }
        }
      ],
      typing: [moon.bot!.user_id]
    })
    expect(await screen.findByText('continue')).toBeTruthy()
    expect(screen.getByText('Moon is typing…')).toBeTruthy()
    expect(f.view.container.querySelectorAll('[data-matrix-bot-api-keyboard-row]')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(f.bridge.openLink).toHaveBeenCalledWith('https://moon.example/sign-in#continue')
  })

  describe("an official bot's row says why its chat did not open", () => {
    const moon = (bot: Partial<NonNullable<AppDescriptor['bot']>> = {}): AppDescriptor => ({
      app: 'moon',
      app_id: '00000000-0000-4000-8000-11e594f48195',
      app_version_id: '00000000-0000-4000-8000-e79acd97ac88',
      name: { en: 'Moon' },
      subtitle: null,
      description: null,
      icon: null,
      accent: null,
      affiliation: 'first_party',
      verified: true,
      verification: 'official',
      availability: 'available',
      roster_default: true,
      roster_order: 0,
      supported_modes: ['shared_group'],
      // Production's operator setting (`atum.turn-room/2`): no per-person room context.
      matrix_room_context: null,
      has_surface: true,
      link: { mode: 'external_account', state: 'never_linked' },
      bot: {
        v: 1,
        user_id: '@app-moon:atumplatform.com',
        handle: 'moon_bot',
        display_name: 'Moon',
        avatar: { url: 'data:image/png;base64,cG9ydHJhaXQ=', sha256: 'a'.repeat(64) },
        device_generation: 1,
        device: { device_id: 'BOT_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
        state: 'active',
        groups: true,
        consent: 'required',
        disclosure_version: 1,
        open_route_id: 'chat',
        open_shared_memory: true,
        purchase_route_id: 'chat',
        ...bot
      }
    })

    const ready = (app: AppDescriptor): MatrixSnapshot => ({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      domainEnabled: true,
      apps: { state: 'ready', apps: [app], connections: {} },
      rooms: [],
      roomId: null
    })

    it('names the catalog bot in group notices and keeps an unknown notice body as ordinary text', async () => {
      const f = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })
      const app = moon({ display_name: '  Luna Pro  ' })
      const room: MatrixRoom = { id: '!group:test', name: 'Group', membership: 'join', encrypted: false }
      const message = {
        sender: app.bot!.user_id, body: 'Original notice', notice: true, timestamp: 1,
        own: false, encrypted: false, decryptionFailed: false, pending: false, failed: false, attachment: false
      }
      const notice = { appId: app.app_id, kind: 'notice' as const, authenticated: true as const }
      f.emit({
        ...ready(app), roomId: room.id, rooms: [room],
        members: [{ userId: message.sender, name: 'Room alias', membership: 'join', canRemove: false }],
        messages: [
          { ...message, id: '$leaving', appBot: { ...notice, code: 'direct_only_leaving', action: null } },
          { ...message, id: '$declined', timestamp: 2, appBot: {
            ...notice, code: 'groups_unavailable', action: { kind: 'open_bot_dm', app: app.app }
          } },
          // No evidence is attached for unrecognized codes.
          { ...message, id: '$future', timestamp: 3, body: 'Future notice body' }
        ]
      })

      expect(await screen.findByText('Luna Pro only chats one-on-one, so Luna Pro is leaving this chat. You can message Luna Pro privately anytime.')).toBeTruthy()
      expect(screen.getByText('Luna Pro only chats one-on-one. Open a private chat with Luna Pro.')).toBeTruthy()
      expect(screen.getByText('Future notice body').closest('[data-matrix-notice]')).toBeNull()
      expect(screen.queryByText('Original notice')).toBeNull()
    })

    it.each([
      ['matrix_app_bot_paused', 'Moon is paused for now. Try again later.'],
      ['matrix_app_bot_starting', 'Moon is starting up. Try again in a few minutes.'],
      ['matrix_app_bot_untrusted', "Moon can't be reached safely right now."],
      ['matrix_app_bot_changed', 'Moon was just updated. Try again.']
    ])('names Moon when main refuses with %s, never "that didn\'t work"', async (code, sentence) => {
      const f = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })

      const chat = vi.fn(async () => {
        throw new Error(`Error invoking remote method 'matrix:ui': Error: ${code}`)
      })

      f.bridge.apps = { chat, onReturn: () => () => {} } as unknown as MatrixUiBridge['apps']
      f.emit(ready(moon()))
      fireEvent.click(await screen.findByRole('button', { name: /^Moon/ }))
      await screen.findByText(sentence)
      expect(chat).toHaveBeenCalledWith('00000000-0000-4000-8000-11e594f48195', 'en')
      expect(screen.queryByText('That didn’t work. Try again.')).toBeNull()
    })

    it('shows a starting bot as starting, and does not offer to open it yet', async () => {
      const f = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })
      const chat = vi.fn()
      f.bridge.apps = { chat, onReturn: () => () => {} } as unknown as MatrixUiBridge['apps']
      f.emit(ready(moon({ state: 'starting', device: null })))
      // Like a chat row: the name is the bot's, and its state is the line it is described by.
      const row = await screen.findByRole('button', { name: 'Moon' })
      const described = row.getAttribute('aria-describedby')?.split(' ') ?? []
      expect(described.map(id => window.document.getElementById(id)?.textContent)).toContain('Starting up')
      expect(row.hasAttribute('disabled')).toBe(true)
      fireEvent.click(row)
      expect(chat).not.toHaveBeenCalled()
    })
  })

  it('opens the Matrix palette from shared shortcuts and hands focus to Settings', async () => {
    const { bridge } = fixture(async () => ({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' }
    }))

    const account = await screen.findByRole('button', { name: 'Account: owner' })
    act(() => account.focus())
    fireEvent.keyDown(account, { key: 'k', code: 'KeyK', metaKey: true })
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    fireEvent.click(within(palette).getByRole('option', { name: /Settings/ }))
    const settings = await screen.findByRole('dialog', { name: 'General' })
    await waitFor(() => expect(settings.contains(window.document.activeElement)).toBe(true))
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
    // General reads nothing through the account command channel; the device list waits for Privacy & security.
    expect(vi.mocked(bridge.command).mock.calls).toEqual([])
    expect(bridge.signIn).not.toHaveBeenCalled()
  })

  it('uses live shared bindings rather than keeping the old hardcoded Settings chord', async () => {
    setBinding('nav.settings', ['mod+shift+s'])
    fixture(async () => ({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } }))
    await screen.findByRole('button', { name: 'Account: owner' })
    fireEvent.keyDown(window, { key: ',', code: 'Comma', metaKey: true })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(window, { key: 'S', code: 'KeyS', metaKey: true, shiftKey: true })
    expect(await screen.findByRole('dialog', { name: 'General' })).toBeTruthy()
    expect($bindings.get()['nav.settings']).toEqual(['mod+shift+s'])
  })

  it.each([false, true])('moves palette search focus into the real roster (compact=%s)', async compact => {
    vi.stubGlobal('innerWidth', compact ? 700 : 1220)
    fixture(async () => ({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } }))
    await screen.findByRole('button', { name: 'Account: owner' })
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    fireEvent.click(within(palette).getByRole('option', { name: /Search everything/ }))
    await waitFor(() =>
      expect(window.document.activeElement).toBe(screen.getByRole('textbox', { name: 'Search everything' }))
    )
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
  })

  it('restores palette opener focus, but one Escape keeps the expanded workspace open', async () => {
    fixture(async () => ({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } }))
    const account = await screen.findByRole('button', { name: 'Account: owner' })
    fireEvent.keyDown(window, { key: 'j', code: 'KeyJ', metaKey: true })
    await screen.findByRole('button', { name: 'Expand' })
    fireEvent.click(screen.getByRole('button', { name: 'Expand' }))
    act(() => account.focus())
    fireEvent.keyDown(account, { key: 'k', code: 'KeyK', metaKey: true })
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    fireEvent.keyDown(palette, { key: 'Escape', code: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull())
    expect(window.document.querySelector('[data-atum-workspace-over-frame]')).toBeTruthy()
    await waitFor(() => expect(window.document.activeElement).toBe(account))
  })

  it('returns focus to the account control when a keyboard-opened palette had no focused opener', async () => {
    fixture(async () => ({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } }))
    const account = await screen.findByRole('button', { name: 'Account: owner' })
    expect(window.document.activeElement).toBe(window.document.body)
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
    fireEvent.keyDown(await screen.findByRole('dialog', { name: 'Command palette' }), { key: 'Escape', code: 'Escape' })
    await waitFor(() => expect(window.document.activeElement).toBe(account))
  })

  it('lets the roster toggle close its own compact drawer without admitting a palette behind it', async () => {
    vi.stubGlobal('innerWidth', 700)
    fixture(async () => ({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } }))
    await screen.findByRole('button', { name: 'Account: owner' })
    fireEvent.keyDown(window, { key: 'b', code: 'KeyB', metaKey: true })
    const drawer = await screen.findByRole('dialog', { name: 'Chats' })
    fireEvent.keyDown(drawer, { key: 'k', code: 'KeyK', metaKey: true })
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
    fireEvent.keyDown(drawer, { key: 'b', code: 'KeyB', metaKey: true })
    expect(screen.queryByRole('dialog', { name: 'Chats' })).toBeNull()
  })

  it.each(['switch', 'sign-out'] as const)('retires an open palette on %s', async transition => {
    const ready: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@first:test', deviceId: 'FIRST' }
    }

    const { emit } = fixture(async () => ready)
    await screen.findByRole('button', { name: 'Account: first' })
    fireEvent.keyDown(window, { key: 'p', code: 'KeyP', metaKey: true })
    await screen.findByRole('dialog', { name: 'Command palette' })
    emit(transition === 'sign-out' ? signedOut : { ...ready, identity: { userId: '@second:test', deviceId: 'SECOND' } })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull())
    expect($appViewOverlayCount.get()).toBe(0)
  })

  it('does not open the palette behind startup, signed-out, or covering dialogs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
    emit({ ...signedOut, state: 'connecting', identity: { userId: '@owner:test', deviceId: 'D' } })
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } })
    await passLaunch()
    await waitFor(() =>
      expect(window.document.querySelector('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(false)
    )
    fireEvent.keyDown(window, { key: ',', code: 'Comma', metaKey: true })
    await screen.findByRole('dialog', { name: 'General' })
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
  })

  it('gives a local Mac assistant no mic (no dead dictation or voice-note control) and keeps read aloud', async () => {
    const { bridge, emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const settings = vi.fn(async () => ({
      sttEnabled: false,
      sttProvider: 'local',
      ttsProvider: 'edge',
      maxRecordingSeconds: 120
    }))

    const microphone = vi.fn(async () => true)
    bridge.voice = {
      settings,
      microphone,
      transcribe: vi.fn(async () => 'draft'),
      speak: vi.fn(async () => ({ data_url: 'data:audio/wav;base64,AQID', mime_type: 'audio/wav' }))
    }
    const state = promotedMainSnapshot()
    state.roomId = '!main:test'
    state.messages = [
      {
        id: '$reply',
        sender: '@main:test',
        body: 'A complete reply',
        timestamp: 1000,
        own: false,
        encrypted: true,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false
      }
    ]
    emit(state)
    await screen.findByRole('textbox', { name: COMPOSER })
    // Read aloud is an item in the answer's "…" menu, not a button of its own.
    expect(screen.queryByRole('button', { name: /read aloud/i })).toBeNull()
    const answerMenu = await waitFor(() => window.document.querySelector<HTMLElement>('[data-matrix-answer-menu]')!)
    fireEvent.keyDown(answerMenu, { key: 'Enter' })
    expect(screen.getByRole('menuitem', { name: /read aloud/i })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: /read aloud/i }))
    await waitFor(() => expect(bridge.voice!.speak).toHaveBeenCalledWith('!main:test', 'A complete reply'))
    // The separate dictation mic is retired, and this Mac's assistant refuses voice notes (main.ts): no mic at all,
    // so nothing records here and nothing is transcribed silently into the box. OS keyboard dictation still types.
    expect(screen.queryByRole('button', { name: /dictation/i })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Record voice note' })).toBeNull()
    expect(window.document.querySelector('[data-matrix-voice-dictation]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy()
    expect(settings).not.toHaveBeenCalled()
    expect(microphone).not.toHaveBeenCalled()
    expect(bridge.voice!.transcribe).not.toHaveBeenCalled()
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    emit({ ...state, roomId: '!human:test', messages: [] })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-answer-menu]')).toBeNull())
  })

  it('shows a late plain-audio transcript on the original file card without enabling downloads', async () => {
    const { emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const state = promotedMainSnapshot()
    const audio = {
      id: '$plain-audio', sender: '@peer:test', body: 'memo.m4a', timestamp: 1000, own: false,
      encrypted: true, decryptionFailed: false, pending: false, failed: false, attachment: false
    }
    emit({ ...state, messages: [audio] })
    await screen.findByText('memo.m4a')
    emit({ ...state, messages: [{
      ...audio, voiceTranscript: { status: 'ready', text: '**Literal**', eventId: '$notice', originServerTs: 1010 }
    }] })
    const card = (await screen.findByText('**Literal**')).closest('[data-matrix-file-card]')
    expect(card?.textContent).toContain('memo.m4a')
    expect(card?.querySelectorAll('button')).toHaveLength(1)
  })

  it('offers the one voice-note mic beside Send in a people composer, with or without a draft', async () => {
    const { bridge, emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const microphone = vi.fn(async () => false)
    bridge.voice = {
      settings: vi.fn(),
      microphone,
      transcribe: vi.fn(),
      speak: vi.fn()
    }

    const state = promotedMainSnapshot()
    state.rooms = state.rooms.map(room => room.id === state.roomId ? {
      ...room,
      participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@peer:test', membership: 'join' }]
    } : room)
    emit(state)

    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    const voiceStart = await screen.findByRole('button', { name: 'Record voice note' })
    // The default button stays the send arrow; voice notes are a quiet control beside it (owner 2026-11-29).
    const send = screen.getByRole('button', { name: 'Send' })
    expect(send.className).toContain('atum-composer-send')
    expect(voiceStart.className).not.toContain('atum-composer-send')
    expect(voiceStart.hasAttribute('data-matrix-voice-note-start')).toBe(true)
    // Words in the box keep the mic beside Send (T3's one composer mic), and Send stays the usable round button.
    fireEvent.change(composer, { target: { value: 'Draft' } })
    const draftSend = await screen.findByRole('button', { name: 'Send' })
    expect(draftSend.hasAttribute('disabled')).toBe(false)
    expect(draftSend.className).toContain('atum-composer-send')
    const draftMic = screen.getByRole('button', { name: 'Record voice note' })
    expect(screen.getAllByRole('button', { name: /voice note|dictation/i })).toEqual([draftMic])
    fireEvent.click(draftMic)
    await screen.findByText('Allow microphone access in System Settings, then try again.')
    expect(microphone).toHaveBeenCalledExactlyOnceWith('!human:test', 'voiceNote')
    expect(bridge.voice.transcribe).not.toHaveBeenCalled()
    // Discarding the attempt brings the box back with the draft untouched.
    fireEvent.click(screen.getByRole('button', { name: 'Discard voice note' }))
    expect((await screen.findByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement).value).toBe('Draft')
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(false)
  })

  it('uses the actual account language projection rather than the signed-out machine choice', async () => {
    const { emit, bridge } = fixture(undefined, 'en')
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'D' },
      displayPreferences: {
        appearance: { value: 'system', writable: true },
        textSize: { value: 100, writable: true },
        language: { value: 'ja', writable: true }
      }
    })
    await waitFor(() => expect(window.document.documentElement.lang).toBe('ja'))
    expect(window.localStorage.getItem('io.atum.desktop.language')).toBe('en')
    expect(bridge.command).not.toHaveBeenCalled()
    emit(signedOut)
    await screen.findByRole('button', { name: 'Continue with Google' })
    expect(window.document.documentElement.lang).toBe('en')
  })
  it("hands the glass back to the OS when the account's appearance leaves with sign-out", async () => {
    const { emit, bridge } = fixture(undefined, 'en')
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'D' },
      displayPreferences: {
        appearance: { value: 'dark', writable: true },
        textSize: { value: 100, writable: true }
      }
    })
    await waitFor(() => expect(bridge.setWindowAppearance).toHaveBeenLastCalledWith('dark'))
    emit(signedOut)
    await waitFor(() => expect(bridge.setWindowAppearance).toHaveBeenLastCalledWith('system'))
  })
  it('keeps reporting out of sign-in and available in Privacy, with staged updates on the persistent rail', async () => {
    const status: MatrixDesktopServicesStatus = {
      reporting: { configured: true, diagnosticId: 'assembly-diagnostic', enabled: true },
      update: {
        channel: 'latest',
        progress: null,
        notes: [],
        error: null,
        requiredBelow: null,
        armed: true,
        checkedAt: null,
        packaged: true,
        state: 'downloaded',
        version: '1.0.1'
      },
      desktopUpdate: {
        enabled: true, status: 'downloaded', channel: 'latest', currentVersion: '1.0.0',
        hostArch: 'arm64', appArch: 'arm64', runningUnderArm64Translation: false,
        availableVersion: '1.0.1', downloadedVersion: '1.0.1', releaseNotes: [],
        omittedReleaseCount: 0, downloadPercent: 100, checkedAt: null,
        message: null, errorContext: null, canRetry: false
      },
      version: '1.0.0',
      busy: false
    }

    const services = {
      ready: vi.fn(),
      active: vi.fn(),
      status: vi.fn(async () => status),
      onChanged: vi.fn(() => vi.fn()),
      setEnabled: vi.fn(async (enabled: boolean) => ({ ...status, reporting: { ...status.reporting, enabled } })),
      feedback: vi.fn(async () => ({ sent: true })),
      setUpdateChannel: vi.fn(async () => true),
      checkUpdates: vi.fn(async () => true),
      downloadUpdate: vi.fn(async () => true),
      restart: vi.fn(async () => true),
      error: vi.fn()
    } satisfies MatrixDesktopServicesBridge

    window.atumDesktopServices = services
    $matrixDesktopServices.set(status)
    const { emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    // Before sign-in: only the approved ways in, legal copy and language. Updates wait in
    // Settings › General; reporting in Privacy & security; feedback in Settings › Help.
    const auth = window.document.querySelector<HTMLElement>('[data-atum-auth]')!
    expect(auth.querySelector('details')).toBeNull()
    expect(within(auth).queryByRole('button', { name: 'Check for updates' })).toBeNull()
    expect(within(auth).queryByRole('textbox')).toBeNull()
    expect(within(auth).queryByRole('switch')).toBeNull()
    expect(services.ready).toHaveBeenCalledOnce()

    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } })
    await screen.findByRole('button', { name: 'Account: owner' })
    expect(services.ready).toHaveBeenCalledOnce()
    expect(window.document.querySelector('[data-matrix-account-settings]')).toBeNull()

    function railUpdate() {
      const button = screen.getByRole('button', { name: 'Update ready — restart to install' })
      const avatar = screen.getByRole('button', { name: 'Account: owner' })
      const foot = button.closest('[data-matrix-rail-foot]')!
      expect(foot.contains(avatar)).toBe(true)
      expect(button.closest('[data-atum-update-pill]')?.nextElementSibling?.contains(avatar)).toBe(true)

      return button
    }

    railUpdate()
    fireEvent.click(window.document.querySelector('[data-atum-roster] [data-atum-sidebar-toggle]')!)
    const update = railUpdate()
    fireEvent.click(update)
    expect(await screen.findByText('Atum 1.0.1 is ready. Restart now?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Restart' }))
    await waitFor(() => expect(services.restart).toHaveBeenCalledOnce())
    fireEvent.keyDown(window.document.activeElement ?? window.document.body, { key: 'Escape' })

    openAccountSettings()
    // The version and its update live in General (owner 2026-11-28), and Help no longer repeats them.
    showSettingsPane('general')
    const general = screen.getByRole('dialog', { name: 'General' })
    expect(within(general).getByRole('button', { name: 'Restart to update' })).toBeTruthy()
    // Reporting is a privacy choice (settings plan slice 2): Privacy & security › Reporting.
    showSettingsPane('privacy')
    const privacy = screen.getByRole('dialog', { name: 'Privacy & security' })
    fireEvent.click(within(privacy).getByRole('switch', { name: 'Share usage data' }))
    await waitFor(() => expect(services.setEnabled).toHaveBeenCalledWith(false))
    showSettingsPane('help')
    const help = screen.getByRole('dialog', { name: 'Help' })
    expect(within(help).queryByRole('button', { name: 'Restart to update' })).toBeNull()
    expect(within(help).queryByRole('switch', { name: 'Share usage data' })).toBeNull()

    // Feedback has a sheet of its own: Settings steps aside, and a closed draft is gone.
    fireEvent.click(within(help).getByRole('button', { name: 'Send feedback…' }))
    const sheet = await screen.findByRole('dialog', { name: 'Send feedback' })
    expect(screen.queryByRole('dialog', { name: 'Help' })).toBeNull()
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Send feedback' }), {
      target: { value: 'draft feedback' }
    })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Send feedback' })).toBeNull())
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Account: owner' }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Send feedback…' }))
    const again = await screen.findByRole('dialog', { name: 'Send feedback' })
    expect((within(again).getByRole('textbox', { name: 'Send feedback' }) as HTMLTextAreaElement).value).toBe('')
  })

  it.each(['switch', 'sign-out'])(
    'opens the one phone sheet from the account menu and clears it on %s',
    async transition => {
      const ready: MatrixSnapshot = {
        ...signedOut,
        state: 'ready',
        homeserver: 'https://chat.example.test',
        identity: { userId: '@first:test', deviceId: 'FIRST' }
      }

      const { bridge, emit } = fixture(async () => ready)
      // One home: the account menu. No rail icon.
      await screen.findByRole('button', { name: 'Account: first' })
      expect(window.document.querySelector('[data-matrix-mobile-rail]')).toBeNull()
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Account: first' }), { button: 0 })
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Use on phone' }))
      const sheet = await screen.findByRole('dialog', { name: 'Use on phone' })
      expect(within(sheet).queryByText('@first:test')).toBeNull()
      expect($appViewOverlayCount.get()).toBeGreaterThan(0)
      fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Account: first' }), { button: 0 })
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Use on phone' }))
      expect(await screen.findByRole('dialog', { name: 'Use on phone' })).toBeTruthy()
      emit(transition === 'switch' ? { ...ready, identity: { userId: '@second:test', deviceId: 'SECOND' } } : signedOut)
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect($appViewOverlayCount.get()).toBe(0)
      expect(bridge.signIn).not.toHaveBeenCalled()
      expect(bridge.openLink).not.toHaveBeenCalled()
      expect(bridge.endDeviceSession).not.toHaveBeenCalled()

      if (transition === 'sign-out') {
        expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy()
        expect(screen.queryByRole('button', { name: 'Use on phone' })).toBeNull()
      }
    }
  )

  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // content and pushed the side panel down. It is the title bar's attention item now: nothing in
  // the page's status stack, nothing in the chat card's flow; its line opens from the bell.
  // The bell is gone (owner, 2026-11-24): the rail's account face holds what waits, at its top.
  it('says a new sign-in on the account face, never in the page’s flow', async () => {
    const ready: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      newSignIn: { deviceId: 'PHONE', name: 'Atum for iPhone on Unknown device' }
    }

    const { bridge } = fixture(async () => ready)

    const pill = await screen.findByRole('button', { name: /Needs you: New sign-in on an iPhone$/ })
    const stack = window.document.querySelector('[data-matrix-status-stack]')
    expect(stack?.childElementCount ?? 0).toBe(0)
    expect(window.document.querySelector('[data-matrix-new-sign-in]')).toBeNull()
    expect(screen.queryByText(/Unknown device/)).toBeNull()

    fireEvent.pointerDown(pill, { button: 0, ctrlKey: false, pointerType: 'mouse' })

    const line = await screen.findByText('Was this you?')
    expect(line.closest('[data-atum-chat]')).toBeNull()
    expect(line.closest('[data-matrix-attention-list]')).toBeTruthy()
    expect(stack?.childElementCount ?? 0).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Sign it out' }))
    await waitFor(() => expect(bridge.endDeviceSession).toHaveBeenCalledExactlyOnceWith('PHONE'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'It was me' }).hasAttribute('disabled')).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'It was me' }))
    await waitFor(() => expect(bridge.dismissNewSignIn).toHaveBeenCalledWith('PHONE'))
  })

  it('keeps the new sign-in and says why in its popover when the sign-out page cannot open', async () => {
    const ready: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      newSignIn: { deviceId: 'LAPTOP', name: 'MacBook Air' }
    }

    const { bridge } = fixture(async () => ready)
    vi.mocked(bridge.endDeviceSession).mockRejectedValueOnce(new Error('matrix_offline'))

    const pill = await screen.findByRole('button', { name: /Needs you: New sign-in on MacBook Air$/ })
    fireEvent.pointerDown(pill, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.click(await screen.findByRole('button', { name: 'Sign it out' }))

    expect(await screen.findByText('Couldn’t open the sign-out page. Try again.')).toBeTruthy()
    expect(screen.getByText('New sign-in on MacBook Air')).toBeTruthy()
    expect(screen.getByText('Was this you?')).toBeTruthy()
  })

  it('never exposes phone setup in the signed-out shell', async () => {
    const { view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    expect(view.container.querySelector('[data-matrix-mobile-rail]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Use on phone' })).toBeNull()
  })

  it.each([false, true])('restores keyboard focus after Account opens phone setup (compact=%s)', async compact => {
    vi.stubGlobal('innerWidth', compact ? 700 : 1220)
    fixture(async () => ({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'DEVICE' } }))
    await screen.findByRole('button', { name: compact ? 'Show sidebar' : 'Hide sidebar' })

    const account = screen.getByRole('button', { name: 'Account: owner' })
    fireEvent.pointerDown(account, { button: 0 })
    const accountOpener = await screen.findByRole('menuitem', { name: 'Use on phone' })
    fireEvent.click(accountOpener)
    const sheet = await screen.findByRole('dialog', { name: 'Use on phone' })
    await within(sheet).findByRole('img')
    fireEvent.keyDown(sheet, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // The menu item is gone by then: focus goes back to the account itself.
    await waitFor(() => expect(window.document.activeElement).toBe(account))
  })

  it.each(['done', 'cancelled'] as const)('unobstructs Workplace after verification is %s', async state => {
    const pages: MatrixPagesBridge = {
      open: vi.fn(async () => ({ viewId: 'verification-page' })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    const ready: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      companyWorkspaceEnabled: true,
      agents: [
        {
          principal: 'agent-1',
          userId: '@agent:test',
          name: 'Assistant',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ],
      security: {
        recovery: 'ready',
        verification: {
          id: 'verified-peer',
          userId: '@agent:test',
          deviceId: 'AGENT',
          incoming: false,
          state: 'compare'
        }
      }
    }

    const { emit } = fixture(
      async () => ({ ...ready, security: { recovery: 'ready' } }),
      'en',
      pages,
      undefined,
      undefined,
      companyWorkspace()
    )

    await screen.findByRole('button', { name: 'Account: owner' })
    openScheduledPage()
    emit(ready)
    await waitFor(() =>
      expect(pages.setVisibility).toHaveBeenLastCalledWith({
        viewId: 'verification-page',
        visible: false,
        overlayActive: true
      })
    )
    emit({ ...ready, security: { ...ready.security!, verification: { ...ready.security!.verification!, state } } })
    await waitFor(() =>
      expect(pages.setVisibility).toHaveBeenLastCalledWith({
        viewId: 'verification-page',
        visible: true,
        overlayActive: false
      })
    )
  })

  const controlsState: MatrixSnapshot = {
    ...signedOut,
    state: 'ready',
    identity: { userId: '@owner:test', deviceId: 'DEVICE' },
    assistant: { userId: '@atum:test', deviceId: 'ATUM' },
    domainEnabled: true,
    hermes: 'ready',
    roomId: '!assistant:test',
    rooms: [
      { ...assistantFields, id: '!assistant:test', name: 'Atum', membership: 'join', encrypted: true, assistant: true }
    ],
    messages: [
      {
        id: '$request',
        sender: '@owner:test',
        body: 'Existing request',
        timestamp: 1,
        own: true,
        encrypted: true,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false
      }
    ]
  }

  const localRuntimeSettingsFixture = () =>
    fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, {}, false)

  /** Settings is a sheet off the account at the rail's foot (or ⌘,); it stays mounted while closed. */
  function settingsSheet() {
    return window.document.querySelector<HTMLElement>('[data-matrix-settings]')!
  }

  function openAccountSettings() {
    fireEvent.keyDown(window, { key: ',', code: 'Comma', metaKey: true })
    expect(settingsSheet().hidden).toBe(false)
  }

  function closeAccountSettings() {
    fireEvent.keyDown(window.document, { key: 'Escape' })
    expect(settingsSheet().hidden).toBe(true)
  }

  function showSettingsPane(pane: Parameters<typeof normalizeMatrixSettingsPane>[0]) {
    // One Settings window: each old pane id opens its new section (settings-index.ts).
    const destination = normalizeMatrixSettingsPane(pane)
    fireEvent.click(settingsSheet().querySelector(`[data-matrix-settings-pane="${destination}"]`)!)
  }

  function openAssistantSetup() {
    openAccountSettings()
    showSettingsPane('assistant')
  }

  function openScheduledPage() {
    openAccountSettings()
    showSettingsPane('advanced')
    const advanced = within(settingsSheet()).getByRole('dialog', { name: 'Advanced' })
    const expertTools = within(advanced).getByText('For developers')
    const details = expertTools.closest('details')

    if (details && !details.open) {
      fireEvent.click(expertTools)
      fireEvent(details, new Event('toggle'))
    }

    fireEvent.click(within(advanced).getByRole('button', { name: /^Scheduled tasks/ }))
  }

  it('keeps Mac access in source rows and your devices beside the recovery key', async () => {
    const { emit } = fixture()
    emit(controlsState)
    openAccountSettings()
    showSettingsPane('cloud')
    // Devices & Macs (plan 2026-11-27): this Mac's status, Stop and standing grants have a mounted home again.
    expect(settingsSheet().querySelector('[data-matrix-settings-destination="devices"] [data-matrix-cloud-device-settings]')).toBeTruthy()
    expect(within(settingsSheet()).queryByRole('heading', { name: 'Your devices', level: 3 })).toBeNull()
    showSettingsPane('privacy')
    expect(within(settingsSheet()).getByRole('heading', { name: 'Your devices', level: 3 })).toBeTruthy()
    expect(settingsSheet().querySelector('[data-matrix-cloud-device-settings]')).toBeNull()
  })

  it('offers no Stop for a cloud chat that is not answering, or for its notices', async () => {
    const { emit, bridge } = fixture()
    const cloudAgent = vi.fn(async () => ({ state: 'stop_requested' as const }))
    bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']
    const sentAt = Date.now()

    const notice = {
      ...controlsState.messages[0]!,
      id: '$resume',
      own: false,
      notice: true,
      sender: '@atum:test',
      body: 'Resuming',
      timestamp: sentAt + 1,
      cloudStatus: { code: 'resuming_on_device', stopEvent: '$atum-occurrence-00000000-0000-4000-8000-11e594f48195' }
    }

    const cloud: MatrixSnapshot = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: controlsState.messages.map(message => ({ ...message, timestamp: sentAt })),
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        }
      ]
    }

    emit(cloud)
    expect(await screen.findByText(controlsState.messages[0]!.body)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    emit({ ...cloud, messages: [...cloud.messages, notice] })
    expect(await screen.findByText('Resuming')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    // The window reads the account's access fact; it never stops or resumes a turn by itself.
    expect(cloudAgent).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'stopTurn' }))
  })

  it('shows a failed cloud turn as Atum system status, and keeps other notices’ own words', async () => {
    const { emit } = fixture()
    const sentAt = Date.now()

    const notice = (id: string, body: string, code: string, offset: number) => ({
      ...controlsState.messages[0]!,
      id,
      own: false,
      notice: true,
      sender: '@atum:test',
      body,
      timestamp: sentAt + offset,
      cloudStatus: { code }
    })

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: [
        ...controlsState.messages.map(message => ({ ...message, timestamp: sentAt })),
        notice('$resume', 'Resuming on Studio', 'resuming_on_device', 1),
        notice('$failed', 'controller fallback', 'failed', 2)
      ],
      agents: [{ principal: 'cloud-t', userId: '@atum:test', ready: true, isDefault: false, atumModel: true, hermes: 'unavailable', answering: 'cloud' }]
    })

    expect(await screen.findByText('Atum couldn’t complete this request. Please try again.')).toBeTruthy()
    expect(screen.queryByText('controller fallback')).toBeNull()
    expect(screen.getByText('Resuming on Studio')).toBeTruthy()
  })

  it('renders an 80% heads-up already in a chat with its own words, as before', async () => {
    const { emit } = fixture()
    const sentAt = Date.now()
    const heads = 'I’m close to today’s usage limit. I’ll keep going as usual; this is just a heads-up.'

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: [
        ...controlsState.messages.map(message => ({ ...message, timestamp: sentAt })),
        {
          ...controlsState.messages[0]!,
          id: '$heads-up',
          own: false,
          notice: true,
          sender: '@atum:test',
          body: heads,
          timestamp: sentAt + 1,
          cloudStatus: { code: 'daily_cap_warning' as const }
        }
      ],
      agents: [{ principal: 'cloud-t', userId: '@atum:test', ready: true, isDefault: false, atumModel: true, hermes: 'unavailable', answering: 'cloud' }]
    })

    expect(await screen.findByText(heads)).toBeTruthy()
  })

  it.each([false, true])('uses the cloud Atum destination when a standby Mac has stale local ChatGPT auth (moved: %s)', async moved => {
    const planSignIn = {
      phase: 'blocked' as const,
      step: 'assistant' as const,
      code: 'plan_sign_in',
      since: 1
    }

    const cloud: MatrixSnapshot = {
      ...controlsState,
      readiness: planSignIn,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          ready: false,
          isDefault: true,
          atumModel: true,
          localModel: { provider: 'openai-codex', model: 'gpt-5.6-luna' },
          hermes: 'unavailable',
          answering: 'cloud',
          macRole: 'standby',
          readiness: planSignIn,
          ...(moved ? { home: { lives: { kind: 'cloud' as const }, move: null, targets: [], issue: null } } : {})
        }
      ]
    }

    const { bridge } = fixture(async () => cloud)

    await waitFor(() => expect(window.document.querySelector('[data-slot="matrix-startup"]')).toBeNull(), LAUNCH_OPENS)
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Answer in the cloud' } })
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(bridge.sendAssistant).toHaveBeenCalledWith('!assistant:test', 'Answer in the cloud', 'en', TXN))
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    expect(await screen.findByText('Answer in the cloud')).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-launch-notice]')).toBeNull()
  })

  it('gives a cloud assistant one voice-note mic beside a usable Send, and Stop while it answers', async () => {
    const { emit, bridge } = fixture()
    bridge.cloudAgent = vi.fn(async () => ({ state: 'stop_requested' as const })) as unknown as MatrixUiBridge['cloudAgent']
    const microphone = vi.fn(async () => false)
    bridge.voice = { settings: vi.fn(), microphone, transcribe: vi.fn(), speak: vi.fn() }

    const cloud = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable' as const,
          answering: 'cloud' as const
        }
      ]
    }

    emit(cloud)
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Draft for the cloud' } })
    const mic = await screen.findByRole('button', { name: 'Record voice note' })
    expect(screen.getAllByRole('button', { name: /voice note|dictation/i })).toEqual([mic])
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(false)
    fireEvent.click(mic)
    await waitFor(() => expect(microphone).toHaveBeenCalledExactlyOnceWith('!assistant:test', 'voiceNote'))
    expect(bridge.voice.transcribe).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Discard voice note' }))
    expect((await screen.findByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement).value).toBe('Draft for the cloud')

    // While the cloud answers, Stop takes Send's place; the mic steps aside rather than competing with it.
    emit({
      ...cloud,
      messages: [{ ...controlsState.messages[0]!, id: '$cloud-ask', body: 'Plan the trip', timestamp: Date.now() }],
      typing: ['@atum:test']
    })
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Record voice note' })).toBeNull()
  })

  // Owner 2026-12-14: "the old mic button shows up and disappears repeatedly when agent starts answering".
  // `sending` cleared at the server's acceptance, before the agent's first typing, so the mic came back for
  // that gap and Stop took it away again. One turn now steps the mic aside exactly once.
  it('keeps the cloud mic aside for one whole agent turn: no flash between Send, Stop, typing lapses and the answer', async () => {
    const { emit, bridge } = fixture()
    bridge.cloudAgent = vi.fn(async () => ({ state: 'stop_requested' as const })) as unknown as MatrixUiBridge['cloudAgent']
    bridge.voice = { settings: vi.fn(), microphone: vi.fn(async () => false), transcribe: vi.fn(), speak: vi.fn() }
    let accept!: (sent: { eventId: string; result: { state: 'published' } }) => void
    bridge.sendAssistant = vi.fn(
      () => new Promise<{ eventId: string; result: { state: 'published' } }>(resolve => (accept = resolve))
    )
    const sentAt = Date.now()
    const earlier = [
      { ...controlsState.messages[0]!, timestamp: sentAt - 10 },
      { ...controlsState.messages[0]!, id: '$earlier-answer', sender: '@atum:test', own: false, body: 'Earlier answer', timestamp: sentAt - 5 }
    ]
    const question = { ...controlsState.messages[0]!, id: '$cloud-ask', body: 'Plan the trip', timestamp: sentAt }

    const interim = {
      ...question,
      id: '$cloud-interim',
      sender: '@atum:test',
      own: false,
      body: 'Checking flights first.',
      timestamp: sentAt + 1,
      interim: true as const
    }

    const answer = { ...question, id: '$cloud-answer', sender: '@atum:test', own: false, body: 'Here is the plan.', timestamp: sentAt + 2 }

    const cloud: MatrixSnapshot = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: earlier,
      agents: [
        { principal: 'cloud-t', userId: '@atum:test', ready: false, isDefault: false, atumModel: true, hermes: 'unavailable', answering: 'cloud' }
      ]
    }

    emit(cloud)
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    expect(await screen.findByRole('button', { name: 'Record voice note' })).toBeTruthy()
    const mic: boolean[] = []
    const look = () => mic.push(screen.queryByRole('button', { name: 'Record voice note' }) !== null)

    fireEvent.change(composer, { target: { value: 'Plan the trip' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bridge.sendAssistant).toHaveBeenCalledOnce())
    look()

    // Record even a mount that disappears before act() returns.
    const mounts: Node[] = []
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches('[data-matrix-voice-note-start]') ||
            node.querySelector('[data-matrix-voice-note-start]'))) {
            mounts.push(node)
          }
        }
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })

    // The server accepts the message; the agent has not begun yet.
    await act(async () => accept({ eventId: '$cloud-ask', result: { state: 'published' } }))
    await waitFor(() => expect((screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement).value).toBe(''))
    look()
    emit({ ...cloud, messages: [...earlier, question] })
    look()

    // Typing begins: Stop takes Send's slot.
    emit({ ...cloud, messages: [...earlier, question], typing: ['@atum:test'] })
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy()
    look()
    // Typing lapses between deliveries and renews, around an interim remark.
    emit({ ...cloud, messages: [...earlier, question], typing: [] })
    look()
    emit({ ...cloud, messages: [...earlier, question, interim], typing: ['@atum:test'] })
    expect(await screen.findByText('Checking flights first.')).toBeTruthy()
    look()
    emit({ ...cloud, messages: [...earlier, question, interim], typing: [] })
    look()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()

    // The answer lands: Send and the mic come back, once.
    observer.disconnect()
    expect(mounts).toHaveLength(0)
    emit({ ...cloud, messages: [...earlier, question, interim, answer], typing: [] })
    expect(await screen.findByRole('button', { name: 'Record voice note' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(mic).toEqual([false, false, false, false, false, false, false])
  })

  async function openCloudMic() {
    const { emit, bridge } = fixture()
    bridge.voice = { settings: vi.fn(), microphone: vi.fn(async () => true), transcribe: vi.fn(), speak: vi.fn() }
    const cloud: MatrixSnapshot = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: [],
      agents: [
        { principal: 'cloud-t', userId: '@atum:test', ready: false, isDefault: false, atumModel: true, hermes: 'unavailable', answering: 'cloud' }
      ]
    }
    const question = { ...controlsState.messages[0]!, id: '$sent', timestamp: Date.now() }
    const answer = { ...question, id: '$answer', own: false, sender: '@atum:test', timestamp: question.timestamp + 1 }
    const mic = () => screen.queryByRole('button', { name: 'Record voice note' })
    const send = async (value: string) => {
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value } })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })) })
    }

    emit(cloud)
    await screen.findByRole('button', { name: 'Record voice note' })

    return { bridge, emit, cloud, question, answer, mic, send }
  }

  it('releases the mic when the accepted question and its answer sync together', async () => {
    const { emit, cloud, question, answer, mic, send } = await openCloudMic()
    await send('Quick question')
    expect(mic()).toBeNull()
    emit({ ...cloud, messages: [question, answer] })
    expect(mic()).toBeTruthy()
  })

  it('keeps the mic aside between saving an edit and the re-ask clearing its memory check', async () => {
    const { bridge, emit, cloud, question, mic } = await openCloudMic()
    emit({ ...cloud, messages: [{ ...question, id: '$original' }] })
    let release!: () => void
    const check = new Promise<void>(resolve => { release = resolve })
    const authorize = vi.spyOn(chatMemoryStore, 'authorizeProtectedSend').mockImplementation(async ({ roomId }) => {
      await check

      return {
        decision: 'release', accountKey: 'owner', roomId, generation: 1,
        room: {
          roomId, eligible: true, capability: { enforced: true }, state: 'excluded',
          generation: 1, enforcement: 'confirmed', knowledgeBase: 'none'
        }
      }
    })
    vi.mocked(bridge.command).mockImplementation(async command => {
      if (command.kind === 'edit') {
        vi.spyOn(chatMemoryStore, 'needsProtectedSendGate').mockReturnValue(true)
      }

      return '$edit'
    })
    const box = screen.getByRole('textbox', { name: COMPOSER })
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    await screen.findByRole('button', { name: 'Save' })
    fireEvent.change(box, { target: { value: 'Changed question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(authorize).toHaveBeenCalledOnce())
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    expect(mic()).toBeNull()
    await act(async () => release())
    expect(bridge.sendAssistant).toHaveBeenCalledOnce()
    expect(mic()).toBeNull()
  })

  it('keeps the mic aside for a second send while only the first answer has synced', async () => {
    const { bridge, emit, cloud, question, answer, mic, send } = await openCloudMic()
    await send('First')
    emit({ ...cloud, messages: [question] })
    vi.mocked(bridge.sendAssistant).mockResolvedValueOnce({ eventId: '$next', result: { state: 'published' } })
    await send('Second')
    expect(bridge.sendAssistant).toHaveBeenCalledTimes(2)
    emit({ ...cloud, messages: [question, answer] })
    expect(mic()).toBeNull()
    const next = { ...question, id: '$next', timestamp: answer.timestamp + 1 }
    const notice = { ...answer, id: '$error', notice: true, replyTo: next.id, timestamp: next.timestamp + 1 }
    emit({ ...cloud, messages: [question, answer, next, notice] })
    expect(mic()).toBeTruthy()
  })

  it('leaves the mic usable after a rejected send and drops the hold on a room or account change', async () => {
    const { bridge, emit, cloud, mic, send } = await openCloudMic()
    vi.mocked(bridge.sendAssistant).mockRejectedValueOnce(new Error('matrix_send_failed'))
    await send('Failed')
    expect(bridge.sendAssistant).toHaveBeenCalledOnce()
    expect(mic()).toBeTruthy()
    await send('Accepted')
    expect(mic()).toBeNull()
    const other = { ...cloud.rooms[0]!, id: '!other:test' }
    const switched = { ...cloud, rooms: [other], roomId: other.id }
    emit(switched)
    expect(mic()).toBeTruthy()
    await send('Another')
    expect(mic()).toBeNull()
    emit({
      ...switched,
      identity: { userId: '@other:test', deviceId: 'OTHER' },
      rooms: [{ ...other, participants: other.participants?.map(member =>
        member.userId === '@owner:test' ? { ...member, userId: '@other:test' } : member) }]
    })
    expect(mic()).toBeTruthy()
  })

  it.each(['file', 'voice'])('holds the mic after an accepted %s alone and releases on a matching settled line', async kind => {
    const { bridge, emit, cloud, mic, question, answer } = await openCloudMic()
    vi.mocked(bridge.command).mockResolvedValue('$sent')
    if (kind === 'file') {
      const file = new File(['hello'], 'notes.txt')
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
      fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [file] } })
      await waitFor(() => expect(document.querySelector('[data-matrix-staged-file]')).toBeTruthy())
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    } else {
      vi.stubGlobal('navigator', { userAgent: navigator.userAgent, mediaDevices: { getUserMedia: async () => ({}) } })
      vi.spyOn(voiceRecording, 'startMatrixVoiceRecording').mockReturnValue({
        cancel: vi.fn(), stop: vi.fn(), peaks: () => [],
        result: Promise.resolve({ bytes: new Uint8Array([1]), duration: 1200, waveform: [32] })
      })
      fireEvent.click(mic()!)
      fireEvent.click(await screen.findByRole('button', { name: 'Send voice note' }))
    }
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'attach' })))
    await waitFor(() => expect(screen.getByRole('textbox', { name: COMPOSER })).toBeTruthy())
    expect(document.querySelector('[data-matrix-staged-file]')).toBeNull()
    expect(mic()).toBeNull()
    emit({ ...cloud, messages: [{ ...question, attachment: true }, {
      ...answer, notice: true, replyTo: question.id,
      progress: { profile: 'atum.agent-turns/1.3', scope: 'owner_private', phase: 'settled', kind: 'settled', revision: 2 }
    }] })
    expect(mic()).toBeTruthy()
  })

  it('stops a running cloud reply with the owner event the turn answers', async () => {
    const { emit, bridge } = fixture()
    const cloudAgent = vi.fn(async () => ({ state: 'stop_requested' as const }))
    bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']

    const question = {
      ...controlsState.messages[0]!,
      id: '$cloud-ask',
      body: 'Plan the trip',
      timestamp: Date.now()
    }

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: [question],
      typing: ['@atum:test'],
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        }
      ]
    })

    expect(await screen.findByText('Plan the trip')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    await waitFor(() =>
      expect(cloudAgent).toHaveBeenCalledWith({ action: 'stopTurn', roomId: '!assistant:test', eventId: '$cloud-ask' })
    )
  })

  it('offers Watch without a browser and follows the next exact owner event only while Computer stays open', async () => {
    const { emit, bridge } = fixture()
    const watch = vi.fn(async () => true)
    const close = vi.fn()

    bridge.agentComputer = {
      watch, close, subscribe: () => () => {}, read: async () => ({ state: 'waiting' })
    }

    const rooms = controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' }))

    const agents: MatrixAgentView[] = [{
      principal: 'cloud-t', userId: '@atum:test', ready: true, isDefault: false, atumModel: true,
      hermes: 'ready', answering: 'cloud'
    }]

    const state = { ...controlsState, rooms, agents, typing: ['@atum:test'] }
    emit(state)
    const button = await screen.findByRole('button', { name: computerCopy.en.watchLabel })
    expect(button.textContent).toBe(computerCopy.en.watch)
    expect(watch).not.toHaveBeenCalled()
    fireEvent.click(button)
    await screen.findByText(computerCopy.en.waiting)
    expect(watch).toHaveBeenLastCalledWith(expect.any(String), {
      roomId: state.roomId, agentPrincipal: 'cloud-t', eventId: '$request', threadId: ''
    })
    const next = { ...state, messages: [...state.messages, { ...state.messages[0]!, id: '$next' }] }
    emit(next)
    await waitFor(() => expect(watch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ eventId: '$next' })))
    expect(close).toHaveBeenCalled()
    close.mockClear()
    emit({ ...next, rooms: rooms.map(each => ({
      ...each, agentPrincipal: undefined,
      participants: [...each.participants!, { userId: '@third:test', membership: 'join' }]
    })) })
    await screen.findByText(computerCopy.en.unavailable)
    expect(close).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: computerCopy.en.watchLabel })).toBeNull()
    const tab = screen.getAllByRole('tab').find(el => el.textContent?.includes(computerCopy.en.computer))!
    fireEvent.click(within(tab.parentElement!).getByRole('button', { name: /close/i }))
    await waitFor(() => expect(screen.queryByText(computerCopy.en.unavailable)).toBeNull())
    watch.mockClear()
    emit({ ...next, messages: [...next.messages, { ...state.messages[0]!, id: '$later' }] })
    await screen.findByRole('button', { name: computerCopy.en.watchLabel })
    expect(watch).not.toHaveBeenCalled()
    emit({ ...next, rooms: rooms.map(each => ({ ...each, membersPartial: true as const })) })
    await waitFor(() => expect(screen.queryByRole('button', { name: computerCopy.en.watchLabel })).toBeNull())
  })

  // Owner 12-07 (REQ-BOT-SCREEN-ON-DEMAND-01): the agent's Screen never opens by itself; Watch opens it on demand.
  it('never auto-opens the agent Screen while it works; Watch opens it, and a closed Screen stays closed next turn', async () => {
    const { emit, bridge } = fixture()
    const watch = computerCopy.en.watchLabel

    const request = vi.fn(async (input: Parameters<MatrixAgentScreenBridge['request']>[0]) =>
      input.request.op === 'status'
        ? { running: true, holder: 'agent' as const, controlRevision: 0, viewerHasControl: false }
        : new Promise<never>(() => {})
    )

    bridge.agentScreen = { request, connect: vi.fn(), send: vi.fn(), acknowledge: vi.fn(), disconnect: vi.fn(), subscribe: vi.fn(() => () => {}) } as unknown as MatrixAgentScreenBridge
    const screenTab = () => screen.queryAllByRole('tab').find(tab => tab.textContent?.includes(computerCopy.en.computer))

    const agents: MatrixAgentView[] = [
      { principal: 'cloud-t', userId: '@atum:test', ready: false, isDefault: false, atumModel: true, hermes: 'unavailable', answering: 'cloud' }
    ]

    const ask = (id: string) => ({ ...controlsState.messages[0]!, id, body: `Book it ${id}`, timestamp: Date.now() })
    const rooms = controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' }))

    emit({ ...controlsState, rooms, agents, messages: [ask('$first')], typing: ['@atum:test'] })

    // The run is using its screen and Watch is on offer, yet nothing opened by itself.
    const first = await screen.findByRole('button', { name: watch })
    expect(window.document.querySelector('[data-atum-workspace]')).toBeNull()
    expect(screenTab()).toBeUndefined()
    expect(request.mock.calls.every(([input]) => input.request.op === 'status')).toBe(true)

    fireEvent.click(first)
    await waitFor(() => expect(screenTab()?.getAttribute('aria-selected')).toBe('true'))

    fireEvent.click(within(screenTab()!.parentElement!).getByRole('button', { name: /close/i }))
    await waitFor(() => expect(screenTab()).toBeUndefined())

    // The next turn uses the screen again: it stays closed, and Watch is still there to reopen it.
    emit({ ...controlsState, rooms, agents, messages: [ask('$first')], typing: [] })
    emit({ ...controlsState, rooms, agents, messages: [ask('$first'), ask('$second')], typing: ['@atum:test'] })
    await waitFor(() => expect(request.mock.calls.filter(([input]) => input.request.op === 'status').length).toBeGreaterThan(1))
    const again = await screen.findByRole('button', { name: watch })
    expect(screenTab()).toBeUndefined()

    fireEvent.click(again)
    await waitFor(() => expect(screenTab()?.getAttribute('aria-selected')).toBe('true'))
  })

  it('offers 1-click Take control in chat when the agent waits on the screen, and never unmounts the Screen tab after Hand Back even on transient status failure', async () => {
    const { emit, bridge } = fixture()
    bridge.agentComputer = {
      watch: vi.fn(async () => true), close: vi.fn(), subscribe: () => () => {}, read: async () => ({ state: 'waiting' })
    }
    const screenCopy = matrixAgentScreenText('en')
    let holder: string | undefined
    let controlRevision = 0
    let failNextStatus = false

    const request = vi.fn(async (input: Parameters<MatrixAgentScreenBridge['request']>[0]) => {
      const req = input.request
      if (req.op === 'status') {
        if (failNextStatus) {
          failNextStatus = false

          return { error: 'unavailable' as const }
        }

        return {
          running: true,
          holder: holder ? ('human' as const) : ('agent' as const),
          controlRevision,
          viewerHasControl: Boolean(holder && holder === req.sessionId)
        }
      }

      if (req.op === 'open') {
        const sessionId = req.sessionId ?? 'session-1'
        if (req.mode === 'control') {
          if (holder !== sessionId) {controlRevision += 1}
          holder = sessionId
        }

        return {
          viewer: {
            ticket: 'T'.repeat(43),
            sessionId,
            mode: req.mode,
            binding: { ownerUserId: '@owner:test', agentPrincipal: req.agentPrincipal, computerId: 'fixture' },
            viewerDeviceId: 'DEVICE',
            issuedAt: 0,
            expiresAt: 30_000
          },
          status: {
            running: true,
            holder: holder ? ('human' as const) : ('agent' as const),
            controlRevision,
            viewerHasControl: Boolean(holder && holder === sessionId)
          }
        }
      }

      if (req.op === 'handback') {
        holder = undefined
        controlRevision += 1

        return {
          released: true as const,
          status: { running: true, holder: 'agent' as const, controlRevision, viewerHasControl: false },
          continuation: { askEventId: req.askEventId, roomId: input.roomId, transactionId: 'R'.repeat(43) }
        }
      }

      return { error: 'unavailable' as const }
    })

    bridge.agentScreen = {
      request,
      connect: vi.fn(async () => true),
      send: vi.fn(),
      acknowledge: vi.fn(),
      disconnect: vi.fn(),
      subscribe: vi.fn((_id, listener) => {
        queueMicrotask(() => listener({ kind: 'open' }))

        return () => {}
      })
    } as unknown as MatrixAgentScreenBridge

    const screenTab = () => screen.queryAllByRole('tab').find(tab => tab.textContent?.includes(computerCopy.en.computer))
    const agents: MatrixAgentView[] = [
      { principal: 'cloud-t', userId: '@atum:test', name: 'Raymond', ready: true, isDefault: false, atumModel: true, hermes: 'ready', answering: 'cloud' }
    ]
    const rooms = controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' }))
    const agentAsk = {
      ...controlsState.messages[0]!,
      id: '$takeover-ask',
      sender: '@atum:test',
      body: 'Please finish signing in.',
      timestamp: Date.now(),
      own: false
    }

    // Agent paused and asked the owner to take control (no typing indicator): 1-click chat prompt appears without auto-opening Screen.
    emit({ ...controlsState, rooms, agents, messages: [...controlsState.messages, agentAsk], typing: [] })
    const takeBtn = await screen.findByRole('button', { name: screenCopy.takeOver })
    expect(document.querySelector('[data-matrix-agent-screen-prompt="waiting"]')).toBeTruthy()
    expect(screenTab()).toBeUndefined()

    // 1-click Take control from chat opens the Screen tab directly and acquires control.
    fireEvent.click(takeBtn)
    await waitFor(() => expect(screenTab()?.getAttribute('aria-selected')).toBe('true'))
    const handBackBtn = await screen.findByRole('button', { name: screenCopy.handBackContinue })
    expect(document.querySelector('[data-matrix-agent-screen-prompt]')).toBeNull()

    // Hand back & continue: even if the continuation turn's status probe hits a transient error, the Screen tab stays open!
    fireEvent.click(handBackBtn)
    await waitFor(() => expect(document.querySelector('[data-agent-screen-chip]')?.textContent).toBe(screenCopy.agentUsing('Raymond')))

    failNextStatus = true
    emit({
      ...controlsState,
      rooms,
      agents,
      messages: [
        ...controlsState.messages,
        agentAsk,
        {
          ...controlsState.messages[0]!,
          id: '$continue-turn',
          sender: '@owner:test',
          body: screenCopy.continueMessage,
          timestamp: Date.now() + 1,
          own: true
        }
      ],
      typing: ['@atum:test']
    })

    await waitFor(() => expect(failNextStatus).toBe(false))
    expect(screenTab()?.getAttribute('aria-selected')).toBe('true')
    expect(document.querySelector('[data-agent-screen-chip]')?.textContent).toBe(screenCopy.agentUsing('Raymond'))

    // The same mounted pane must honor the next explicit request after the first was consumed.
    fireEvent.click(screen.getByRole('button', { name: computerCopy.en.terminal }))
    fireEvent.click(screen.getAllByRole('tab').find(tab => tab.textContent?.includes('Raymond'))!)
    emit({ ...controlsState, rooms, agents, messages: [...controlsState.messages, { ...agentAsk, id: '$second-ask' }], typing: [] })
    await waitFor(() => expect(document.querySelector('[data-matrix-agent-screen-prompt="waiting"]')).toBeTruthy())
    fireEvent.click(document.querySelector('[data-matrix-agent-screen-prompt-action]')!)
    await waitFor(() => expect(controlRevision).toBe(3))
    expect(screen.getByRole('button', { name: computerCopy.en.browser }).getAttribute('aria-pressed')).toBe('true')
    expect(screenTab()?.getAttribute('aria-selected')).toBe('true')
  })

  it('says plainly when a cloud Stop is refused, and leaves the chat usable', async () => {
    const { emit, bridge } = fixture()

    const cloudAgent = vi.fn(async () => {
      throw new Error('matrix_cloud_stop_unconfirmed')
    })

    bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']

    const question = {
      ...controlsState.messages[0]!,
      id: '$cloud-ask',
      body: 'Plan the trip',
      timestamp: Date.now()
    }

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: [question],
      typing: ['@atum:test'],
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        }
      ]
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    expect(await screen.findByText("Couldn't stop this reply. It may have already finished.")).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()
  })

  it('releases the composer to Send and clears the stale no-reply banner when Stop is refused on a dead cloud turn', async () => {
    const { emit, bridge } = fixture()
    const principal = '00000000-0000-4000-8000-11e594f48195'
    const sentAt = Date.now() - 10 * 60_000 - 1_000

    const cloudAgent = vi.fn(async (request: { action: string }) => {
      if (request.action === 'serviceStatus') {
        return {
          profile: 'atum.agent-service-status/1' as const,
          agentPrincipal: principal,
          state: 'server_down' as const,
          asOf: Date.now(),
          serverDownSince: sentAt + 60_000
        }
      }

      throw new Error('matrix_host_stop_refused')
    })

    bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']

    const question = {
      ...controlsState.messages[0]!,
      id: '$dead-cloud-ask',
      body: 'Are you still there?',
      timestamp: sentAt,
      turn: 'dead-turn-1'
    }

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: principal })),
      messages: [question],
      typing: [],
      localTurns: [
        {
          turnId: 'dead-turn-1',
          roomId: '!assistant:test',
          text: 'Are you still there?',
          createdAt: sentAt,
          state: 'handed_off',
          route: 'cloud',
          questionEventId: '$dead-cloud-ask',
          notice: 'home_quiet',
          synced: { question: true, answer: false }
        }
      ],
      agents: [
        {
          principal,
          userId: '@atum:test',
          name: 'Atum',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud',
          runtime: 'hermes'
        }
      ]
    })

    expect(await screen.findByText(/server has had a problem since/u)).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))

    expect(await screen.findByText("Couldn't stop this reply. It may have already finished.")).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy()
    await waitFor(() => expect(window.document.querySelector('[data-matrix-no-reply]')).toBeNull())
  })

  it('releases the composer to Send and clears the stale no-reply banner when legacy Stop confirms a dead cloud turn completed', async () => {
    const { emit, bridge } = fixture()
    const principal = '00000000-0000-4000-8000-11e594f48195'
    const sentAt = Date.now() - 10 * 60_000 - 1_000

    const cloudAgent = vi.fn(async (request: { action: string }) => {
      if (request.action === 'serviceStatus') {
        return {
          profile: 'atum.agent-service-status/1' as const,
          agentPrincipal: principal,
          state: 'server_down' as const,
          asOf: Date.now(),
          serverDownSince: sentAt + 60_000
        }
      }

      return { state: 'completed' as const }
    })

    bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']

    const question = {
      ...controlsState.messages[0]!,
      id: '$completed-cloud-ask',
      body: 'Did you finish?',
      timestamp: sentAt,
      turn: 'completed-turn-1'
    }

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: principal })),
      messages: [question],
      typing: [],
      localTurns: [
        {
          turnId: 'completed-turn-1',
          roomId: '!assistant:test',
          text: 'Did you finish?',
          createdAt: sentAt,
          state: 'handed_off',
          route: 'cloud',
          questionEventId: '$completed-cloud-ask',
          notice: 'home_quiet',
          synced: { question: true, answer: false }
        }
      ],
      agents: [
        {
          principal,
          userId: '@atum:test',
          name: 'Atum',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        }
      ]
    })

    expect(await screen.findByText(/server has had a problem since/u)).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy()
    expect(screen.queryByText("Couldn't stop this reply. It may have already finished.")).toBeNull()
    await waitFor(() => expect(window.document.querySelector('[data-matrix-no-reply]')).toBeNull())
  })

  it('offers Stop while a cloud agent other than this Mac’s assistant types in its own chat', async () => {
    const { emit, bridge } = fixture()
    const cloudAgent = vi.fn(async () => ({ state: 'stop_requested' as const }))
    bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']

    const question = {
      ...controlsState.messages[0]!,
      id: '$luna-ask',
      body: 'Plan the trip',
      timestamp: Date.now()
    }

    // This Mac's singular assistant is @atum:test; the chat belongs to Luna, the cloud default agent.
    const luna: MatrixSnapshot = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'luna' })),
      messages: [question],
      typing: [],
      agents: [
        {
          principal: 'luna',
          userId: '@luna:test',
          name: 'Luna',
          ready: false,
          isDefault: true,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        },
        {
          principal: 'atum-mac',
          userId: '@atum:test',
          name: 'Atum',
          ready: true,
          isDefault: false,
          atumModel: true,
          hermes: 'ready'
        }
      ]
    }

    emit(luna)
    expect(await screen.findByText('Plan the trip')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()

    // The singular assistant typing says nothing about Luna's turn.
    emit({ ...luna, typing: ['@atum:test'] })
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(screen.getByRole('status', { name: 'Atum is typing…' })).toBeTruthy()
    expect(screen.queryByRole('status', { name: /Luna/ })).toBeNull()

    // Luna typing is Luna alone: this Mac's assistant is not added beside her.
    emit({ ...luna, typing: ['@luna:test'] })
    const stop = await screen.findByRole('button', { name: 'Stop' })
    expect(screen.getByRole('status', { name: 'Luna is typing…' })).toBeTruthy()
    expect(screen.queryByRole('status', { name: /Atum/ })).toBeNull()
    expect(stop.hasAttribute('disabled')).toBe(false)
    fireEvent.click(stop)
    await waitFor(() =>
      expect(cloudAgent).toHaveBeenCalledWith({ action: 'stopTurn', roomId: '!assistant:test', eventId: '$luna-ask' })
    )
  })

  it('keeps the cloud Stop through a long turn after the typing signal expires, and lets it go when the answer lands', async () => {
    const { emit, bridge } = fixture()
    const cloudAgent = vi.fn(async () => ({ state: 'stop_requested' as const }))
    bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']
    const sentAt = Date.now()

    const question = {
      ...controlsState.messages[0]!,
      id: '$cloud-ask',
      body: 'Plan the trip',
      timestamp: sentAt
    }

    const cloud: MatrixSnapshot = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: [question],
      typing: ['@atum:test'],
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        }
      ]
    }

    emit(cloud)
    expect(await screen.findByText('Plan the trip')).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy()

    // The cloud is still working long after the typing signal timed out (it expires in ~30s).
    emit({ ...cloud, typing: [] })
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()

    emit({
      ...cloud,
      typing: [],
      messages: [
        question,
        {
          ...question,
          id: '$cloud-answer',
          sender: '@atum:test',
          own: false,
          body: 'Here is the plan.',
          timestamp: sentAt + 1
        }
      ]
    })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull())
  })

  describe('M-G3 host Stop outcomes', () => {
    const sentAt = Date.now()
    const question = { ...controlsState.messages[0]!, id: '$cloud-ask', body: 'Plan the trip', timestamp: sentAt }

    const progress = {
      ...question,
      id: '$cloud-progress',
      sender: '@atum:test',
      own: false,
      notice: true,
      replyTo: '$cloud-ask',
      body: 'Working',
      timestamp: sentAt + 1,
      progress: { profile: 'atum.agent-turns/1.3', scope: 'owner_private', phase: 'working', kind: 'heartbeat', revision: 1 }
    } as MatrixSnapshot['messages'][number]

    const cloud: MatrixSnapshot = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: [question, progress],
      typing: ['@atum:test'],
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud',
          runtime: 'hermes'
        }
      ]
    }

    const refusedCopy = "Couldn't stop this reply. It may have already finished."

    it('treats nothing_running as a clean settle: no banner, no retry, Stop gone', async () => {
      const { emit, bridge } = fixture()
      // Main maps the host's `nothing_running` to the shared `completed` outcome.
      const cloudAgent = vi.fn(async () => ({ state: 'completed' as const }))
      bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']

      emit({ ...cloud, messages: [question] })
      fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Stopping…' })).toBeNull())
      expect(screen.queryByText(refusedCopy)).toBeNull()
      // The last stale typing signal lapses: the chat is idle, with nothing to retry.
      emit({ ...cloud, typing: [], messages: [question] })
      await waitFor(() => expect(screen.queryByRole('button', { name: /^Stop/u })).toBeNull())
      expect(screen.queryByText(refusedCopy)).toBeNull()
      expect(screen.queryByText(/stopped/i)).toBeNull()
      expect((cloudAgent.mock.calls as unknown[][]).filter(([arg]) => (arg as { action?: string }).action === 'stopTurn'))
        .toHaveLength(1)
    })

    it('clears Stopping the moment S2 sends m.typing false and the settled progress edit', async () => {
      const { emit, bridge } = fixture()
      bridge.voice = { settings: vi.fn(), microphone: vi.fn(), transcribe: vi.fn(), speak: vi.fn() }
      bridge.cloudAgent = vi.fn(async () => ({ state: 'stop_requested' as const })) as unknown as MatrixUiBridge['cloudAgent']

      emit(cloud)
      fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
      expect(await screen.findByRole('button', { name: 'Stopping…' })).toBeTruthy()

      const settled = {
        ...progress,
        body: ' ',
        progress: { ...progress.progress!, phase: 'settled', kind: 'settled', revision: 2 }
      } as MatrixSnapshot['messages'][number]

      emit({ ...cloud, typing: [], messages: [question, settled] })
      await waitFor(() => expect(screen.queryByRole('button', { name: /^Stop/u })).toBeNull())
      expect(screen.getByRole('button', { name: 'Record voice note' })).toBeTruthy()
      expect(screen.queryByText(refusedCopy)).toBeNull()
      expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy()
    })

    it('keeps Stop retryable when only the typing signal lapses after stop_requested', async () => {
      const { emit, bridge } = fixture()
      const cloudAgent = vi.fn(async () => ({ state: 'stop_requested' as const }))
      bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']

      const stopCalls = () =>
        (cloudAgent.mock.calls as unknown[][]).filter(([arg]) => (arg as { action?: string }).action === 'stopTurn')

      emit({ ...cloud, messages: [question] })
      fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
      expect(await screen.findByRole('button', { name: 'Stopping…' })).toBeTruthy()

      // No settled edit, no answer: the turn may still be running.
      emit({ ...cloud, typing: [], messages: [question] })
      const stop = await screen.findByRole('button', { name: 'Stop' })
      expect(stop.hasAttribute('disabled')).toBe(false)
      expect(screen.queryByText(refusedCopy)).toBeNull()

      emit({ ...cloud, messages: [question] })
      fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
      await waitFor(() => expect(stopCalls()).toHaveLength(2))
      expect(stopCalls()[1]?.[0]).toEqual({ action: 'stopTurn', roomId: '!assistant:test', eventId: '$cloud-ask' })
    })

    it('settles the turn when S2\'s settled reply lands after typing already dropped', async () => {
      const { emit, bridge } = fixture()
      bridge.cloudAgent = vi.fn(async () => ({ state: 'stop_requested' as const })) as unknown as MatrixUiBridge['cloudAgent']

      emit({ ...cloud, messages: [question] })
      fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
      expect(await screen.findByRole('button', { name: 'Stopping…' })).toBeTruthy()

      emit({ ...cloud, typing: [], messages: [question] })
      expect((await screen.findByRole('button', { name: 'Stop' })).hasAttribute('disabled')).toBe(false)

      // No progress line existed, so S2 replies to the source with the settled notice.
      const settled = {
        ...progress,
        id: '$cloud-settled',
        body: ' ',
        progress: { ...progress.progress!, phase: 'settled', kind: 'settled', revision: 1 }
      } as MatrixSnapshot['messages'][number]

      emit({ ...cloud, typing: [], messages: [question, settled] })
      await waitFor(() => expect(screen.queryByRole('button', { name: /^Stop/u })).toBeNull())
      expect(screen.queryByText(refusedCopy)).toBeNull()
      expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy()
    })
  })

  it('keeps an unconfirmed cloud Stop retryable until its target clears, then re-enables for the next one', async () => {
    const { emit, bridge } = fixture()

    let settleStop: (value: { state: 'stop_requested' }) => void = () => {}

    const cloudAgent = vi.fn(
      () =>
        new Promise<{ state: 'stop_requested' }>(resolve => {
          settleStop = resolve
        })
    )

    bridge.cloudAgent = cloudAgent as unknown as MatrixUiBridge['cloudAgent']
    const sentAt = Date.now()

    const question = {
      ...controlsState.messages[0]!,
      id: '$cloud-ask',
      body: 'Plan the trip',
      timestamp: sentAt
    }

    const cloud: MatrixSnapshot = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
      messages: [question],
      typing: ['@atum:test'],
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        }
      ]
    }

    emit(cloud)
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    await waitFor(() =>
      expect(cloudAgent).toHaveBeenCalledWith({ action: 'stopTurn', roomId: '!assistant:test', eventId: '$cloud-ask' })
    )

    // Only Stop requests count: the access band also reads cloud status through this bridge.
    const stopCalls = () =>
      (cloudAgent.mock.calls as unknown[][]).filter(
        ([arg]) => (arg as { action?: string } | undefined)?.action === 'stopTurn'
      )

    // In flight: one press only.
    expect(screen.getByRole('button', { name: 'Stopping…' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Stopping…' }))
    expect(stopCalls()).toHaveLength(1)

    // The host answered `stop_requested` (M-G3: transient and retryable): it keeps saying
    // Stopping, never stopped, and a second press sends a fresh request.
    await act(async () => settleStop({ state: 'stop_requested' }))
    expect(screen.getByRole('button', { name: 'Stopping…' }).hasAttribute('disabled')).toBe(false)
    expect(screen.queryByText(/stopped/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Stopping…' }))
    await waitFor(() => expect(stopCalls()).toHaveLength(2))
    await act(async () => settleStop({ state: 'stop_requested' }))

    const answer = {
      ...question,
      id: '$cloud-answer',
      sender: '@atum:test',
      own: false,
      body: 'Here is the plan.',
      timestamp: sentAt + 1
    }

    const next = {
      ...question,
      id: '$cloud-next',
      body: 'Now book it',
      timestamp: sentAt + 2
    }

    emit({ ...cloud, messages: [question, answer] })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull())
    expect(screen.queryByRole('button', { name: 'Stopping…' })).toBeNull()

    emit({ ...cloud, messages: [question, answer, next] })
    const again = await screen.findByRole('button', { name: 'Stop' })
    expect(again.hasAttribute('disabled')).toBe(false)
    fireEvent.click(again)
    await waitFor(() =>
      expect(stopCalls().at(-1)?.[0]).toEqual({ action: 'stopTurn', roomId: '!assistant:test', eventId: '$cloud-next' })
    )
  })

  it('shows the no-reply banner without depending on the service-status read, then hides it for typing or a reply', async () => {
    const { emit, bridge } = fixture()
    const principal = '00000000-0000-4000-8000-11e594f48195'
    const readStatus = vi.fn(async () => Promise.reject(new Error('shell unavailable')))
    bridge.cloudAgent = readStatus as unknown as MatrixUiBridge['cloudAgent']

    const cloud: MatrixSnapshot = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: principal })),
      messages: controlsState.messages.map(message => ({ ...message, timestamp: Date.now() - 3 * 60_000 - 1 })),
      agents: [
        {
          principal,
          userId: '@atum:test',
          name: 'Atum',
          ready: false,
          isDefault: true,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        }
      ]
    }

    emit(cloud)
    expect(
      await screen.findByText("Atum hasn't been able to answer yet. Atum will answer as soon as it can.")
    ).toBeTruthy()
    expect(readStatus).toHaveBeenCalledWith({ action: 'serviceStatus', principal })

    emit({ ...cloud, typing: ['@atum:test'] })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-no-reply]')).toBeNull())

    emit({
      ...cloud,
      messages: [
        ...cloud.messages,
        {
          ...cloud.messages[0]!,
          id: '$answer',
          sender: '@atum:test',
          body: 'I am here.',
          timestamp: Date.now(),
          own: false
        }
      ]
    })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-no-reply]')).toBeNull())
  })

  it('never says where a cloud assistant answers and offers only its canonical photo action (vi)', async () => {
    const { emit, bridge } = fixture(undefined, 'vi')
    bridge.cloudAgent = vi.fn(async () => ({
      state: 'stop_requested' as const
    })) as unknown as MatrixUiBridge['cloudAgent']
    bridge.profiles = { open: vi.fn(), change: vi.fn() } as unknown as MatrixUiBridge['profiles']

    const read = vi.fn(async (principal: string) => ({
      ok: true as const,
      card: {
        principal,
        displayName: 'Mây',
        isDefault: false,
        soul: '# Mây\n\n## What you do\n\nLo lịch họp.',
        inherited: false,
        skills: [],
        definitionRevision: 1,
        identityRevision: 1
      }
    }))

    bridge.assistants = { read, save: vi.fn() } as unknown as MatrixUiBridge['assistants']

    const cloud: MatrixSnapshot = {
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, name: 'Mây', agentPrincipal: 'cloud-t' })),
      messages: [
        ...controlsState.messages,
        {
          ...controlsState.messages[0]!,
          id: '$cloud-question',
          body: 'Mai họp mấy giờ?',
          timestamp: 2,
          turn: '00000000-0000-4000-8000-31f949766961'
        }
      ],
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          name: 'Mây',
          ready: false,
          isDefault: false,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        }
      ],
      localTurns: [
        {
          turnId: '00000000-0000-4000-8000-31f949766961',
          roomId: '!assistant:test',
          text: 'Mai họp mấy giờ?',
          createdAt: 2,
          state: 'handed_off',
          route: 'cloud',
          synced: { question: true, answer: false }
        }
      ]
    }

    const LOCATION = /đám mây|Mac này|Trả lời trên/i
    emit(cloud)
    expect(await screen.findByText('Mai họp mấy giờ?')).toBeTruthy()
    const chat = window.document.querySelector<HTMLElement>('[data-atum-chat]')!
    expect(chat.textContent).not.toMatch(LOCATION)
    // While the cloud answers, Mây is typing, as in any messaging app, and Stop names its question.
    expect(within(chat).getByRole('status', { name: 'Mây đang soạn tin…' })).toBeTruthy()
    expect(within(chat).getByRole('button', { name: 'Dừng' })).toBeTruthy()

    act(() => openAssistantCard({ kind: 'agent', principal: 'cloud-t' }))
    await waitFor(() => expect(read).toHaveBeenCalledWith('cloud-t'))

    // One card place (owner 2026-11-26): its card opens as the panel beside its chat, never a sheet.
    const card = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-matrix-assistant-info="cloud-t"]')
      expect(found?.textContent).toContain('Lo lịch họp.')

      return found!
    })

    expect(window.document.querySelector('[data-assistant-card]')).toBeNull()
    // Cloud-only: no row says where it lives, and nothing else on the card does either.
    expect(card.querySelector('[data-assistant-card-place], [data-assistant-card-home]')).toBeNull()
    expect(card.textContent).not.toMatch(LOCATION)
    expect(card.querySelector('[data-assistant-card-answer-where], [data-agent-move]')).toBeNull()
    // Canonical assistant photos are owner-authenticated platform state, so editing one does
    // not require the cloud agent to expose a live Matrix profile host on this Mac.
    expect(card.querySelector('[data-assistant-card-avatar]')).not.toBeNull()
    expect(card.querySelector('[data-assistant-card-setup]')).toBeNull()
    expect(card.querySelector('[data-agent-advanced]')).toBeNull()
    act(() => $assistantCard.set(null))

    openAccountSettings()
    showSettingsPane('cloud')
    expect(settingsSheet().querySelector('[data-matrix-settings-destination="devices"]')).toBeTruthy()
    // The chat asked only the account's access fact; nothing was stopped, moved or enrolled
    // on the person's behalf from this screen.
    expect(bridge.cloudAgent).toHaveBeenCalledWith({ action: 'cloudAccess' })
    expect(bridge.cloudAgent).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'stopTurn' }))
  })

  function toggleDetails(label: string | RegExp) {
    const summary = screen.getByText(label, {
      selector: 'summary'
    })

    const details = summary.closest('details')!
    fireEvent.click(summary)
    fireEvent(details, new Event('toggle'))
  }

  function openAtumAccount() {
    openAssistantSetup()
    toggleDetails('Technical details')
  }

  /** Reply settings: the conversation menu's first item in an assistant's chat. */
  function openAssistantOptions(locale: 'en' | 'vi' | 'zh' | 'zh-hant' | 'ja' = 'en') {
    const chat = matrixChatCopy(locale)
    fireEvent.keyDown(screen.getByRole('button', { name: chat.conversationOptions }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: chat.replySettings }))
  }

  it('hides Reply settings from an assistant conversation under cloud-only', async () => {
    const { emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, {}, true)
    emit(controlsState)

    fireEvent.keyDown(screen.getByRole('button', { name: 'Conversation options' }), { key: 'Enter' })
    expect(screen.queryByRole('menuitem', { name: 'Reply settings…' })).toBeNull()
  })

  /** Your own message's menu (Copy, Edit and resend, Retry, Find the answer). */
  function openMessageActions(index = 0) {
    const triggers = [...window.document.querySelectorAll<HTMLButtonElement>('[data-matrix-message-actions]')]
    expect(triggers[index]).toBeTruthy()

    if (triggers[index]!.getAttribute('aria-expanded') !== 'true') {
      fireEvent.keyDown(triggers[index]!, { key: 'Enter' })
    }
  }

  it('keeps every assistant page in Settings › Advanced, each a side trip that returns to Settings', async () => {
    const pages: MatrixPagesBridge = {
      open: vi.fn(async ({ page }) => ({ viewId: `${page}-page` })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    const agents: MatrixAgentView[] = [
      {
        principal: 'default-agent',
        userId: '@atum:test',
        name: 'Atum',
        isDefault: true,
        ready: true,
        hermes: 'ready',
        atumModel: true
      },
      {
        principal: 'research-agent',
        userId: '@research:test',
        name: 'Research',
        isDefault: false,
        ready: true,
        hermes: 'ready',
        atumModel: true
      }
    ]

    const { emit } = fixture(undefined, 'en', pages)
    emit({ ...controlsState, agents })
    await screen.findByRole('button', { name: 'Account: owner' })
    openAccountSettings()

    // Advanced is the last destination in the one fixed Settings navigation: one row a page,
    // each with one line of help.
    const nav = within(settingsSheet()).getByRole('navigation', { name: 'Settings' })

    const panes = [...nav.querySelectorAll('[data-matrix-settings-pane]')].map(row =>
      row.getAttribute('data-matrix-settings-pane')
    )

    // Advanced closes the App group; the Screens follow it.
    expect(panes[panes.indexOf('chat') - 1]).toBe('advanced')
    fireEvent.click(within(nav).getByRole('button', { name: 'Advanced' }))
    const advanced = within(settingsSheet()).getByRole('dialog', { name: 'Advanced' })
    fireEvent.click(within(advanced).getByText('For developers'))

    for (const name of [
      'Scheduled tasks',
      'Files your assistant made',
      'Skills',
      'Model & Memory',
      'Providers',
      'Command center',
      'Star map',
      'MCP servers'
    ]) {
      expect(within(advanced).getByRole('button', { name: new RegExp(`^${name}`) })).toBeTruthy()
    }

    // A page opens in the window for the assistant chosen here; Settings steps aside.
    fireEvent.click(within(advanced).getByRole('combobox', { name: 'Assistants' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Research' }))
    fireEvent.click(within(advanced).getByRole('button', { name: /^Skills/ }))
    expect(settingsSheet().hidden).toBe(true)
    await waitFor(() =>
      expect(pages.open).toHaveBeenCalledWith(
        expect.objectContaining({ page: 'skills', agentPrincipal: 'research-agent' })
      )
    )
    expect(window.document.querySelector('[data-matrix-workplace-page="skills"]')).toBeTruthy()
    const rail = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(rail).queryByRole('button', { name: 'Team space' })).toBeNull()

    // Back is Settings, on Advanced, and the page closes.
    fireEvent.click(screen.getByRole('button', { name: 'Back to Settings' }))
    await waitFor(() => expect(pages.close).toHaveBeenCalledWith('skills-page'))
    expect(window.document.querySelector('[data-matrix-workplace]')).toBeNull()
    expect(settingsSheet().hidden).toBe(false)
    expect(within(settingsSheet()).getByRole('dialog', { name: 'Advanced' })).toBeTruthy()

    // Settings can open another page over one already open: the new one, not the old.
    fireEvent.click(within(settingsSheet()).getByRole('button', { name: /^Scheduled tasks/ }))
    await waitFor(() => expect(pages.open).toHaveBeenCalledWith(expect.objectContaining({ page: 'scheduled' })))
    openAccountSettings()
    showSettingsPane('advanced')
    fireEvent.click(within(settingsSheet()).getByRole('button', { name: /^Providers/ }))
    await waitFor(() => expect(pages.open).toHaveBeenCalledWith(expect.objectContaining({ page: 'providers' })))
    await waitFor(() => expect(pages.close).toHaveBeenCalledWith('scheduled-page'))
    expect(window.document.querySelector('[data-matrix-workplace-page="providers"]')).toBeTruthy()
  })

  it('offers no assistant pages in Advanced when this Mac cannot open them', async () => {
    const { emit } = fixture()
    emit({ ...controlsState })
    await screen.findByRole('button', { name: 'Account: owner' })
    openAccountSettings()
    showSettingsPane('assistant')
    expect(within(settingsSheet()).getByRole('heading', { name: 'Advanced' })).toBeTruthy()
    expect(settingsSheet().querySelector('[data-matrix-advanced-pages]')).toBeNull()
    expect(within(settingsSheet()).queryByText('Not available yet')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Scheduled tasks/u })).toBeNull()
  })

  it('draws no Team space until there is a company workspace', async () => {
    const agents: MatrixAgentView[] = [
      {
        principal: 'default-agent',
        userId: '@atum:test',
        name: 'Atum',
        isDefault: true,
        ready: true,
        hermes: 'ready',
        atumModel: true
      }
    ]

    const rail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const { emit } = fixture(undefined, 'en', workplacePages())
    // An agent with pages is not a workplace: Team space is not on the rail at all, never drawn as
    // a disabled "Coming soon" and never entered, and Home stays the current one.
    emit({ ...controlsState, agents })
    expect(within(rail()).queryByRole('button', { name: 'Team space' })).toBeNull()
    expect(within(rail()).queryByRole('button', { name: /Coming soon|Team space/ })).toBeNull()
    expect(window.document.querySelector('[data-atum-nav-workplace]')).toBeNull()
    expect(within(rail()).getByRole('button', { name: 'Chats' }).getAttribute('aria-current')).toBe('page')
    expect(window.document.querySelector('[data-matrix-workplace]')).toBeNull()
    cleanup()
    Reflect.deleteProperty(window, 'atumMatrix')

    // A company workspace is the Team space the rail shows.
    const company = fixture(undefined, 'en', workplacePages(), undefined, undefined, companyWorkspace())
    company.emit({ ...controlsState, agents, companyWorkspaceEnabled: true })
    const stableRoster = window.document.querySelector<HTMLElement>('[data-atum-roster]')!
    const rosterSearch = within(stableRoster).getByRole('textbox', { name: 'Search everything' }) as HTMLInputElement
    fireEvent.change(rosterSearch, { target: { value: 'Atum' } })
    fireEvent.click(within(rail()).getByRole('button', { name: 'Team space' }))
    expect(within(rail()).getByRole('button', { name: 'Team space' }).getAttribute('aria-current')).toBe('page')
    expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-company-sidebar]')).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-workplace]')).toBeNull()
    expect(window.document.querySelector('[data-atum-roster]')).toBe(stableRoster)
    expect(stableRoster.closest('[data-atum-roster-slot]')?.hasAttribute('inert')).toBe(true)
    expect(rosterSearch.value).toBe('Atum')

    const companyRail = rail()
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', metaKey: true })
    expect(await screen.findByRole('dialog', { name: 'Start a chat' })).toBeTruthy()
    expect(companyRail.querySelector('[data-atum-nav-home]')?.getAttribute('aria-current')).toBe('page')
    expect(rosterSearch.value).toBe('Atum')
  })

  it('without beta features greys Team space as "Coming soon" and never opens a company channel', async () => {
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test')

    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies, undefined, {
      betaFeatures: vi.fn(async () => false)
    })

    const assistant = controlsState.rooms[0]!
    const rail = () => screen.getByRole('navigation', { name: 'Main navigation' })

    emit({ ...controlsState, companyWorkspaceEnabled: true })
    // Drawn, greyed and named, not hidden: pressing it explains, and goes nowhere.
    const soon = await within(rail()).findByRole('button', { name: 'Team space · Coming soon' })
    expect(soon.getAttribute('aria-disabled')).toBe('true')
    expect(soon.getAttribute('data-surface-state')).toBe('coming_soon')
    fireEvent.click(soon)
    expect(await screen.findByText('This place is not ready yet.')).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
    expect(within(rail()).getByRole('button', { name: 'Chats' }).getAttribute('aria-current')).toBe('page')

    // A link or notification into a company channel lands on the same calm page: no transcript, no box.
    const companyRoom: MatrixRoom = {
      id: '!launch:test',
      name: 'launch',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }

    emit({ ...controlsState, companyWorkspaceEnabled: true, roomId: companyRoom.id, rooms: [assistant, companyRoom] })
    await waitFor(() => expect(window.document.querySelector('[data-team-space-coming-soon]')).toBeTruthy())
    expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
    expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows window notices inside the Team space main column, never above its sidebar', async () => {
    const rail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const company = fixture(undefined, 'en', workplacePages(), undefined, undefined, companyWorkspace())
    // agentCleanupRequired paints one of the window's notice bands.
    company.emit({ ...controlsState, agentCleanupRequired: true, companyWorkspaceEnabled: true })
    await screen.findByRole('button', { name: 'Account: owner' })
    const chatStack = () => window.document.querySelector('[data-matrix-status-stack]')
    expect(chatStack()?.textContent).toBeTruthy()

    fireEvent.click(within(rail()).getByRole('button', { name: 'Team space' }))

    const sidebar = await waitFor(() => {
      const value = window.document.querySelector('[data-matrix-company-sidebar]')

      expect(value).toBeTruthy()

      return value!
    })

    const main = window.document.querySelector('[data-matrix-company-content]')!
    const stacks = window.document.querySelectorAll('[data-matrix-status-stack]')

    expect(stacks).toHaveLength(1)
    expect(stacks[0]!.textContent).toBeTruthy()
    expect(main.contains(stacks[0]!)).toBe(true)
    expect(stacks[0]!.contains(sidebar)).toBe(false)
    // Nothing above the workspace row offsets the sidebar: no band precedes it in the chat section.
    const workspace = window.document.querySelector('[data-matrix-company-workspace]')!
    expect(workspace.contains(sidebar)).toBe(true)
    expect(sidebar.parentElement).toBe(main.parentElement)
  })

  it('never paints a bound company channel in Home and follows an external channel selection into Team Space', async () => {
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test')
    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)
    const assistant = controlsState.rooms[0]!

    const companyRoom: MatrixRoom = {
      id: '!launch:test',
      name: 'launch',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }

    const companyState = {
      ...controlsState,
      companyWorkspaceEnabled: true,
      roomId: companyRoom.id,
      rooms: [assistant, companyRoom]
    }

    emit(companyState)
    await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())
    expect(await screen.findByRole('textbox', { name: COMPOSER })).toBeTruthy()

    const mainRail = screen.getByRole('navigation', { name: 'Main navigation' })
    fireEvent.click(within(mainRail).getByRole('button', { name: 'Chats' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: assistant.id }))
    expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()
    expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
    expect(window.document.querySelector('[data-atum-roster]')).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-header-identity]')?.textContent).not.toContain('launch')

    emit({ ...companyState, roomId: assistant.id })
    await waitFor(() =>
      expect(within(mainRail).getByRole('button', { name: 'Chats' }).getAttribute('aria-current')).toBe('page')
    )
    emit(companyState)
    await waitFor(() =>
      expect(within(mainRail).getByRole('button', { name: 'Team space' }).getAttribute('aria-current')).toBe('page')
    )
    expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy()
  })

  // REQ-CONTACT-MANAGEMENT-01: People & roles lives only in Team Space. It is never offered on Chats, and an open
  // directory closes the moment the person leaves Team Space, without coming back on return.
  it('offers People & roles only inside Team Space and closes it when the person leaves for Chats', async () => {
    const companyId = '00000000-0000-4000-8000-0000000c0636'
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test', () => 'active', companyId, 'admin')

    const read = vi.fn(async (id: string) => ({
      outcome: 'ok' as const,
      data: {
        schemaVersion: 1 as const,
        companyId: id,
        viewer: { memberRef: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE', role: 'admin' as const },
        snapshotDigest: 'b'.repeat(64),
        people: [{
          memberRef: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE',
          role: 'admin' as const,
          channelLeadOf: [],
          title: 'Operations Manager',
          reportsTo: null,
          descriptionRevision: 2
        }]
      }
    }))

    const companyPeopleRoles = { read, updateDescription: vi.fn(async () => ({ outcome: 'unavailable' as const })) }
    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies, undefined, { companyPeopleRoles })
    const rail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const directory = () => window.document.querySelector('[data-company-people-roles]')

    emit({ ...controlsState, companyWorkspaceEnabled: true })
    await screen.findByRole('button', { name: 'Account: owner' })
    // Chats: no company is bound, nothing is read, nothing is offered.
    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByRole('menuitem', { name: 'People & roles' })).toBeNull()

    fireEvent.click(within(rail()).getByRole('button', { name: 'Team space' }))
    await waitFor(() => expect(read).toHaveBeenCalledWith(companyId, { userId: '@owner:test', deviceId: 'DEVICE' }))
    const trigger = await waitFor(() => {
      const value = window.document.querySelector<HTMLElement>('[data-matrix-company-menu-trigger]')

      expect(value).toBeTruthy()

      return value!
    })

    await waitFor(() => {
      fireEvent.keyDown(trigger, { key: 'Enter' })
      expect(screen.getByRole('menuitem', { name: 'People & roles' })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('menuitem', { name: 'People & roles' }))
    await waitFor(() => expect(directory()).toBeTruthy())
    expect(within(directory() as HTMLElement).getByText('Operations Manager')).toBeTruthy()

    // The modal hides the rail from assistive tech; a shortcut or notification still moves the window to Chats.
    const hiddenRail = window.document.querySelector<HTMLElement>('nav[aria-label="Main navigation"]')!
    fireEvent.click(hiddenRail.querySelector<HTMLElement>('button[aria-label="Chats"]')!)
    await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull())
    expect(directory()).toBeNull()

    fireEvent.click(within(rail()).getByRole('button', { name: 'Team space' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())
    expect(directory()).toBeNull()
  })

  // REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10): "go to teamspace -> open a chat -> switch back to Chats
  // screen -> the teamspace chat is still open". Each screen restores its own last room, and Work isolates both.
  it('keeps each screen’s own room: Team Space -> Chats -> Team Space -> Work -> Chats', async () => {
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test')
    const work = {
      getSurfaceMode: vi.fn(async () => null),
      setSurfaceMode: vi.fn(async () => {}),
      onSurfaceModeChanged: vi.fn(() => () => {}),
      read: vi.fn(async () => ({
        view: 'ready' as const,
        protons: 'ok' as const,
        guest: { src: 'about:blank#work', partition: 'persist:atum-work-test' }
      })),
      subscribe: vi.fn(() => () => {}),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      readAgentPlans: vi.fn(async () => ({ published: true, plans: {}, selection: null }))
    } as unknown as NonNullable<MatrixUiBridge['work']>
    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies, undefined, { work })
    const assistant = controlsState.rooms[0]!
    const linh: MatrixRoom = {
      id: '!linh:test',
      name: 'Linh',
      membership: 'join',
      encrypted: true,
      direct: true,
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: '@linh:test', membership: 'join' }
      ]
    }
    const channel: MatrixRoom = {
      id: '!launch:test',
      name: 'launch',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }
    // A company DM: Team Space's own room, and not the default channel Team Space would open by itself.
    const dm: MatrixRoom = {
      id: '!dm-mai:test',
      name: 'Mai',
      membership: 'join',
      encrypted: true,
      roomType: MATRIX_COMPANY_CONVERSATION_TYPE,
      companyConversation: { companyId: 'company-a', conversationId: 'conversation-mai' },
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: '@mai:test', membership: 'join' }
      ]
    }
    const state = (roomId: string): MatrixSnapshot => ({
      ...controlsState,
      companyWorkspaceEnabled: true,
      roomId,
      rooms: [assistant, linh, channel, dm]
    })
    const mainRail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const current = (name: string) => within(mainRail()).getByRole('button', { name }).getAttribute('aria-current')
    const selected = (roomId: string) => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId })

    try {
      // Chats: a personal chat with Linh, remembered as Chats' own.
      emit(state(linh.id))
      await waitFor(() => expect(current('Chats')).toBe('page'))

      // Team Space: a company DM opened there (a link or the sidebar enters Team Space).
      emit(state(dm.id))
      await waitFor(() => expect(current('Team space')).toBe('page'))
      await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())

      // Back to Chats: Linh again, never the DM, not even for the frame before the selection lands.
      command.mockClear()
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Chats' }))
      await waitFor(() => selected(linh.id))
      expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
      expect(screen.queryByRole('textbox', { name: /Message (Mai|#launch)/ })).toBeNull()
      expect(window.document.querySelector('[data-matrix-header-identity]')?.textContent ?? '').not.toContain('Mai')
      emit(state(linh.id))
      await waitFor(() => expect(current('Chats')).toBe('page'))
      expect(JSON.parse(window.localStorage.getItem('atum.desktop.lastChatByAccount.v1') ?? '{}')).toEqual({
        '@owner:test': linh.id
      })

      // Back to Team Space: its own DM again, not Linh and not its default channel.
      command.mockClear()
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Team space' }))
      await waitFor(() => selected(dm.id))
      expect(command).not.toHaveBeenCalledWith({ kind: 'select', roomId: linh.id })
      emit(state(dm.id))
      await waitFor(() => expect(current('Team space')).toBe('page'))

      // Work isolates both: no Team Space transcript, no workspace, no chat panel beside the view.
      await waitFor(() => expect(window.document.querySelector('[data-atum-work-host] webview')).toBeTruthy())
      act(() => setWorkActive(true))
      await waitFor(() => expect(window.document.querySelector('[data-atum-work]')).toBeTruthy())
      expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
      expect(window.document.querySelector('[data-atum-chat]')).toBeNull()

      // And from Work back to Chats: Linh, never the DM Team Space left selected.
      command.mockClear()
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Chats' }))
      await waitFor(() => selected(linh.id))
      expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
      expect(screen.queryByRole('textbox', { name: /Message (Mai|#launch)/ })).toBeNull()
    } finally {
      act(() => resetWorkStoreForTests())
    }
  })

  // REQ-SPACE-WORK-SPLIT-01: Personal Work is its own screen. A Team Space room left selected under it never re-arms Team
  // Space (its company shortcuts, its read attention), and nothing behind Work, personal or company, is read.
  it('keeps Team Space and the chat behind Personal Work: no company shortcuts, no reading, across fresh snapshots', async () => {
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test')

    const work = {
      getSurfaceMode: vi.fn(async () => null),
      setSurfaceMode: vi.fn(async () => {}),
      onSurfaceModeChanged: vi.fn(() => () => {}),
      read: vi.fn(async () => ({
        view: 'ready' as const,
        protons: 'ok' as const,
        guest: { src: 'about:blank#work', partition: 'persist:atum-work-test' }
      })),
      subscribe: vi.fn(() => () => {}),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      readAgentPlans: vi.fn(async () => ({ published: true, plans: {}, selection: null }))
    } as unknown as NonNullable<MatrixUiBridge['work']>

    const { emit, bridge } = fixture(undefined, 'en', workplacePages(), command, undefined, companies, undefined, { work })
    vi.spyOn(window.document, 'hasFocus').mockImplementation(() => true)
    const attend = vi.fn<NonNullable<MatrixUiBridge['attend']>>(async () => null)
    bridge.attend = attend
    const assistant = controlsState.rooms[0]!

    const linh: MatrixRoom = {
      id: '!linh:test',
      name: 'Linh',
      membership: 'join',
      encrypted: true,
      direct: true,
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: '@linh:test', membership: 'join' }
      ]
    }

    const channel: MatrixRoom = {
      id: '!launch:test',
      name: 'launch',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }

    const state = (roomId: string): MatrixSnapshot => ({
      ...controlsState,
      companyWorkspaceEnabled: true,
      roomId,
      rooms: [assistant, linh, channel]
    })

    const mainRail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const current = (name: string) => within(mainRail()).getByRole('button', { name }).getAttribute('aria-current')
    const chord = (code: string, key: string) => fireEvent.keyDown(window, { key, code, metaKey: true, altKey: true })
    $teamSpaceIntent.set(undefined)

    try {
      // A personal chat on Chats is read; Work covers it, and it is read no more.
      emit(state(linh.id))
      await waitFor(() => expect(current('Chats')).toBe('page'))
      await waitFor(() => expect(attend).toHaveBeenLastCalledWith(linh.id))
      await waitFor(() => expect(window.document.querySelector('[data-atum-work-host] webview')).toBeTruthy())
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Work' }))
      await waitFor(() => expect(current('Work')).toBe('page'))
      await waitFor(() => expect(attend).toHaveBeenLastCalledWith(null))

      // Team Space's channel on screen is read; going to Work leaves it selected underneath.
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Team space' }))
      emit(state(channel.id))
      await waitFor(() => expect(current('Team space')).toBe('page'))
      await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Work' }))
      await waitFor(() => expect(current('Work')).toBe('page'))

      // Fresh snapshots of the same selection (sync, a message) keep Work alone on screen.
      emit(state(channel.id))
      emit({ ...state(channel.id), rooms: [assistant, linh, { ...channel, unread: true }] })
      await waitFor(() => expect(attend).toHaveBeenLastCalledWith(null))
      expect(current('Work')).toBe('page')
      expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
      expect(attend).not.toHaveBeenLastCalledWith(channel.id)

      // Team Space's company shortcuts stand down on Work.
      chord('ArrowDown', 'ArrowDown')
      chord('Digit1', '1')
      expect($teamSpaceIntent.get()).toBeUndefined()
      expect(current('Work')).toBe('page')
    } finally {
      act(() => resetWorkStoreForTests())
    }
  })

  // Sol R1 P1 (REQ-SPACE-WORK-SPLIT-01): a superseded Team Space restore landing after the user already clicked Work
  // must not dismiss Work, even if an intervening sync snapshot of the previous Chats room arrived first; a subsequent
  // real room switch still leaves Work normally.
  it('keeps Personal Work on screen when a superseded Team Space restore lands late', async () => {
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test')

    const work = {
      getSurfaceMode: vi.fn(async () => null),
      setSurfaceMode: vi.fn(async () => {}),
      onSurfaceModeChanged: vi.fn(() => () => {}),
      read: vi.fn(async () => ({
        view: 'ready' as const,
        protons: 'ok' as const,
        guest: { src: 'about:blank#work', partition: 'persist:atum-work-test' }
      })),
      subscribe: vi.fn(() => () => {}),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      readAgentPlans: vi.fn(async () => ({ published: true, plans: {}, selection: null }))
    } as unknown as NonNullable<MatrixUiBridge['work']>

    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies, undefined, { work })
    const assistant = controlsState.rooms[0]!
    const linh: MatrixRoom = {
      id: '!linh:test', name: 'Linh', membership: 'join', encrypted: true, direct: true,
      participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@linh:test', membership: 'join' }]
    }
    const channel: MatrixRoom = {
      id: '!launch:test', name: 'launch', membership: 'join', encrypted: false, roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }
    const state = (roomId: string): MatrixSnapshot => ({
      ...controlsState, companyWorkspaceEnabled: true, roomId, rooms: [assistant, linh, channel]
    })
    const mainRail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const current = (name: string) => within(mainRail()).getByRole('button', { name }).getAttribute('aria-current')

    try {
      // Prime both screens so Team Space remembers its channel, then return to Chats.
      emit(state(linh.id))
      await waitFor(() => expect(current('Chats')).toBe('page'))
      await waitFor(() => expect(window.document.querySelector('[data-atum-work-host] webview')).toBeTruthy())
      emit(state(channel.id))
      await waitFor(() => expect(current('Team space')).toBe('page'))
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Chats' }))
      emit(state(linh.id))
      await waitFor(() => expect(current('Chats')).toBe('page'))

      // Click Team Space (dispatches select(channel.id)), then click Work before that selection lands.
      command.mockClear()
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Team space' }))
      await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: channel.id }))
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Work' }))
      await waitFor(() => expect(current('Work')).toBe('page'))

      // An intervening sync of Chats' room plus the late Team Space channel arrival both leave Work on screen.
      emit(state(linh.id))
      emit(state(channel.id))
      await waitFor(() => expect(current('Work')).toBe('page'))
      expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()

      // A subsequent real room switch (e.g. notification into Linh) still leaves Work cleanly.
      emit(state(linh.id))
      await waitFor(() => expect(current('Chats')).toBe('page'))
    } finally {
      act(() => resetWorkStoreForTests())
    }
  })

  // Sol R2 P1 (REQ-SPACE-WORK-SPLIT-01): overlapping Team Space restores (Team Space -> Work -> Team Space -> Work)
  // carry distinct request identities so the first restore timing out cannot clear the second restore's suppression.
  it('ignores an older Team Space restore failure when a newer superseded restore is still in flight', async () => {
    const pendingSelects: Array<{ resolve: () => void; reject: (error: Error) => void }> = []
    const command = vi.fn((cmd: { kind: string; roomId?: string | null }) => {
      if (cmd.kind === 'select' && cmd.roomId === '!launch:test') {
        return new Promise<null>((resolve, reject) => {
          pendingSelects.push({ resolve: () => resolve(null), reject })
        })
      }

      return Promise.resolve(null)
    })
    const companies = companyWorkspaceWithChannel('!launch:test')

    const work = {
      getSurfaceMode: vi.fn(async () => null),
      setSurfaceMode: vi.fn(async () => {}),
      onSurfaceModeChanged: vi.fn(() => () => {}),
      read: vi.fn(async () => ({
        view: 'ready' as const,
        protons: 'ok' as const,
        guest: { src: 'about:blank#work', partition: 'persist:atum-work-test' }
      })),
      subscribe: vi.fn(() => () => {}),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      readAgentPlans: vi.fn(async () => ({ published: true, plans: {}, selection: null }))
    } as unknown as NonNullable<MatrixUiBridge['work']>

    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies, undefined, { work })
    const assistant = controlsState.rooms[0]!
    const linh: MatrixRoom = {
      id: '!linh:test', name: 'Linh', membership: 'join', encrypted: true, direct: true,
      participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@linh:test', membership: 'join' }]
    }
    const channel: MatrixRoom = {
      id: '!launch:test', name: 'launch', membership: 'join', encrypted: false, roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }
    const state = (roomId: string): MatrixSnapshot => ({
      ...controlsState, companyWorkspaceEnabled: true, roomId, rooms: [assistant, linh, channel]
    })
    const mainRail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const current = (name: string) => within(mainRail()).getByRole('button', { name }).getAttribute('aria-current')

    try {
      emit(state(linh.id))
      await waitFor(() => expect(current('Chats')).toBe('page'))
      await waitFor(() => expect(window.document.querySelector('[data-atum-work-host] webview')).toBeTruthy())
      emit(state(channel.id))
      await waitFor(() => expect(current('Team space')).toBe('page'))
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Chats' }))
      emit(state(linh.id))
      await waitFor(() => expect(current('Chats')).toBe('page'))

      // Team Space (#1) -> Work -> Team Space (#2) -> Work while both channel selects are in flight.
      pendingSelects.length = 0
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Team space' }))
      await waitFor(() => expect(pendingSelects.length).toBeGreaterThanOrEqual(1))
      const firstBatch = pendingSelects.splice(0)
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Work' }))
      await waitFor(() => expect(current('Work')).toBe('page'))

      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Team space' }))
      await waitFor(() => expect(pendingSelects.length).toBeGreaterThanOrEqual(1))
      const secondBatch = pendingSelects.splice(0)
      fireEvent.click(within(mainRail()).getByRole('button', { name: 'Work' }))
      await waitFor(() => expect(current('Work')).toBe('page'))

      // Restore #1 rejects before #2 arrives; #2's arrival must still leave Personal Work on screen.
      await act(async () => {
        for (const pending of firstBatch) {
          pending.reject(new Error('timeout'))
        }

        await Promise.resolve()
      })
      await act(async () => {
        for (const pending of secondBatch) {
          pending.resolve()
        }

        await Promise.resolve()
      })
      emit(state(channel.id))
      await waitFor(() => expect(current('Work')).toBe('page'))
      expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
    } finally {
      act(() => resetWorkStoreForTests())
    }
  })

  // Sol R1 P1 #1: Team Space's restore is a select that lands later. Chats clicked before it lands wins: the late
  // arrival neither snaps the window back to Team Space nor leaves Team Space's room on Chats.
  it('lets a newer Chats click supersede a Team Space restore that lands late', async () => {
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test')
    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)
    const assistant = controlsState.rooms[0]!
    const linh: MatrixRoom = {
      id: '!linh:test', name: 'Linh', membership: 'join', encrypted: true, direct: true,
      participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@linh:test', membership: 'join' }]
    }
    const channel: MatrixRoom = {
      id: '!launch:test', name: 'launch', membership: 'join', encrypted: false, roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }
    const dm: MatrixRoom = {
      id: '!dm-mai:test', name: 'Mai', membership: 'join', encrypted: true, roomType: MATRIX_COMPANY_CONVERSATION_TYPE,
      companyConversation: { companyId: 'company-a', conversationId: 'conversation-mai' },
      participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@mai:test', membership: 'join' }]
    }
    const state = (roomId: string): MatrixSnapshot => ({
      ...controlsState, companyWorkspaceEnabled: true, roomId, rooms: [assistant, linh, channel, dm]
    })
    const mainRail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const current = (name: string) => within(mainRail()).getByRole('button', { name }).getAttribute('aria-current')

    // Each screen has its own room: Linh for Chats, the DM for Team Space.
    emit(state(linh.id))
    await waitFor(() => expect(current('Chats')).toBe('page'))
    emit(state(dm.id))
    await waitFor(() => expect(current('Team space')).toBe('page'))
    fireEvent.click(within(mainRail()).getByRole('button', { name: 'Chats' }))
    emit(state(linh.id))
    await waitFor(() => expect(current('Chats')).toBe('page'))

    // Team Space asks for its DM; Chats is clicked before that selection lands.
    command.mockClear()
    fireEvent.click(within(mainRail()).getByRole('button', { name: 'Team space' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: dm.id }))
    fireEvent.click(within(mainRail()).getByRole('button', { name: 'Chats' }))
    await waitFor(() => expect(current('Chats')).toBe('page'))

    // The DM lands late: the window stays on Chats and hands Chats its own room back.
    command.mockClear()
    emit(state(dm.id))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: linh.id }))
    expect(current('Chats')).toBe('page')
    expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Message Mai' })).toBeNull()
    emit(state(linh.id))
    expect(await screen.findByRole('textbox', { name: 'Message Linh' })).toBeTruthy()
    expect(current('Chats')).toBe('page')
  })

  // Sol R1 P1 #3: the personal "You" notes are Chats' even when selected from outside while Team Space is on screen,
  // and never render in Team Space's pane; a company's notes stay in Team Space.
  it('takes the personal notes to Chats and keeps a company’s notes in Team Space', async () => {
    const companies = companyWorkspaceWithChannel('!launch:test')
    const { emit } = fixture(undefined, 'en', workplacePages(), vi.fn(async () => null), undefined, companies)
    const assistant = controlsState.rooms[0]!
    const notesRoom = (id: string): MatrixRoom => ({
      id, name: 'You', membership: 'join', encrypted: false, roomType: MATRIX_NOTES_SELF_ROOM_TYPE,
      participants: [{ userId: '@owner:test', membership: 'join' }]
    })
    const personalNotes = notesRoom('!personal-notes:test')
    const companyNotes = notesRoom('!company-notes:test')
    const channel: MatrixRoom = {
      id: '!launch:test', name: 'launch', membership: 'join', encrypted: false, roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }
    const scope = (roomId: string) => ({
      state: 'ready' as const, roomId, duplicates: [], quarantinedRoomIds: [], retiredRoomIds: [], pointerWritable: true
    })
    const state = (roomId: string): MatrixSnapshot => ({
      ...controlsState,
      companyWorkspaceEnabled: true,
      roomId,
      rooms: [assistant, personalNotes, companyNotes, channel],
      notesSelf: { ...scope(personalNotes.id), companies: { 'company-a': scope(companyNotes.id) } }
    })
    const mainRail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const current = (name: string) => within(mainRail()).getByRole('button', { name }).getAttribute('aria-current')
    const workspace = () => window.document.querySelector('[data-matrix-company-workspace]')

    emit(state(channel.id))
    await waitFor(() => expect(current('Team space')).toBe('page'))

    // The personal notes, selected from outside: Chats, and nothing of them inside Team Space.
    emit(state(personalNotes.id))
    await waitFor(() => expect(current('Chats')).toBe('page'))
    expect(workspace()).toBeNull()
    expect(await screen.findByRole('textbox', { name: 'Message You' })).toBeTruthy()

    // A company's notes: Team Space's, drawn in its pane.
    emit(state(companyNotes.id))
    await waitFor(() => expect(current('Team space')).toBe('page'))
    await waitFor(() => expect(workspace()).toBeTruthy())
    await waitFor(() => expect(workspace()!.querySelector('[data-slot="composer-root"]')).toBeTruthy())
  })

  // A notification or link into a personal chat while Team Space is on screen goes to Chats; into a Team Space room,
  // to Team Space. Neither screen is left showing the other's room or its own home with the chat nowhere.
  it('follows an outside selection to the screen the room belongs to', async () => {
    const companies = companyWorkspaceWithChannel('!launch:test')
    const { emit } = fixture(undefined, 'en', workplacePages(), vi.fn(async () => null), undefined, companies)
    const assistant = controlsState.rooms[0]!
    const linh: MatrixRoom = {
      id: '!linh:test', name: 'Linh', membership: 'join', encrypted: true, direct: true,
      participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@linh:test', membership: 'join' }]
    }
    const channel: MatrixRoom = {
      id: '!launch:test', name: 'launch', membership: 'join', encrypted: false, roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }
    const state = (roomId: string): MatrixSnapshot => ({
      ...controlsState, companyWorkspaceEnabled: true, roomId, rooms: [assistant, linh, channel]
    })
    const mainRail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    const current = (name: string) => within(mainRail()).getByRole('button', { name }).getAttribute('aria-current')

    emit(state(channel.id))
    await waitFor(() => expect(current('Team space')).toBe('page'))

    emit(state(linh.id))
    await waitFor(() => expect(current('Chats')).toBe('page'))
    expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
    expect(await screen.findByRole('textbox', { name: 'Message Linh' })).toBeTruthy()

    emit(state(channel.id))
    await waitFor(() => expect(current('Team space')).toBe('page'))
    expect(screen.queryByRole('textbox', { name: 'Message Linh' })).toBeNull()
  })

  // The same isolation for a company's "You" notes, which Team Space draws as its own room (#327) but Chats once took
  // for a personal chat: remembered as Chats' last chat and left open on the Chats screen.
  it('never keeps a company’s notes room as Chats’ room', async () => {
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test')
    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)
    const assistant = controlsState.rooms[0]!
    const notes: MatrixRoom = {
      id: '!company-notes:test',
      name: 'You',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_NOTES_SELF_ROOM_TYPE,
      participants: [{ userId: '@owner:test', membership: 'join' }]
    }
    const scope = (roomId: string) => ({
      state: 'ready' as const, roomId, duplicates: [], quarantinedRoomIds: [], retiredRoomIds: [], pointerWritable: true
    })
    const state = (roomId: string): MatrixSnapshot => ({
      ...controlsState,
      companyWorkspaceEnabled: true,
      roomId,
      rooms: [assistant, notes],
      notesSelf: { ...scope('!personal-notes:test'), companies: { 'company-a': scope(notes.id) } }
    })
    const mainRail = () => screen.getByRole('navigation', { name: 'Main navigation' })

    emit(state(assistant.id))
    await waitFor(() =>
      expect(within(mainRail()).getByRole('button', { name: 'Chats' }).getAttribute('aria-current')).toBe('page')
    )

    // Opening the company's notes (a link, or Team Space's sidebar) is Team Space's, and never Chats' last chat.
    emit(state(notes.id))
    await waitFor(() =>
      expect(within(mainRail()).getByRole('button', { name: 'Team space' }).getAttribute('aria-current')).toBe('page')
    )
    expect(JSON.parse(window.localStorage.getItem('atum.desktop.lastChatByAccount.v1') ?? '{}')).toEqual({
      '@owner:test': assistant.id
    })

    command.mockClear()
    fireEvent.click(within(mainRail()).getByRole('button', { name: 'Chats' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: assistant.id }))
    expect(screen.queryByRole('textbox', { name: 'Message You' })).toBeNull()
  })

  it('puts company chrome in a channel: its own menu, the rail dot and mention count, and channels in the palette only inside Team space', async () => {
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test')
    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)
    const assistant = controlsState.rooms[0]!

    const companyRoom: MatrixRoom = {
      id: '!launch:test',
      name: 'launch',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' },
      unreadNotifications: 2,
      highlights: 1
    }

    // Joined channels the selected company's directory does not list: another company's, and a
    // stale room of this company. ⌘K must offer neither.
    const foreignRoom: MatrixRoom = {
      ...companyRoom,
      id: '!beta-secret:test',
      name: 'beta-secret',
      companyChannel: { companyId: 'company-b', channelId: '00000000-0000-4000-8000-e7b998607ca3' },
      unreadNotifications: 0,
      highlights: 0
    }

    const staleRoom: MatrixRoom = {
      ...companyRoom,
      id: '!stale:test',
      name: 'stale-room',
      unreadNotifications: 0,
      highlights: 0
    }

    const companyState = {
      ...controlsState,
      companyWorkspaceEnabled: true,
      roomId: companyRoom.id,
      rooms: [assistant, companyRoom, foreignRoom, staleRoom]
    }

    emit(companyState)
    await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())
    const mainRail = screen.getByRole('navigation', { name: 'Main navigation' })

    // The rail's Team space carries the channel's mention count.
    expect(within(mainRail).getByRole('button', { name: 'Team space · Mentions you: 2' })).toBeTruthy()

    // A channel gets the company menu: no personal rename, pin, leave or delete, and no awareness line.
    const trigger = await screen.findByRole('button', { name: 'Conversation options' })
    expect(trigger.getAttribute('data-matrix-chat-menu')).toBe('company')
    fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
      'Open threads',
      'Channel details',
      'Add to favorites',
      'Notifications',
      'Mute channel'
    ])
    expect(window.document.querySelector('[data-matrix-chat-awareness]')).toBeNull()
    fireEvent.keyDown(window.document.activeElement ?? window, { key: 'Escape' })
    // The channel header keeps the # glyph, not an assistant avatar.
    expect(window.document.querySelector('[data-matrix-channel-glyph]')).toBeTruthy()

    // ⌘K lists the channel while Team space is on screen.
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
    const inWorkplace = await screen.findByRole('dialog', { name: 'Command palette' })
    expect(within(inWorkplace).getByText('Channels')).toBeTruthy()
    expect(within(inWorkplace).getByRole('option', { name: /launch/ })).toBeTruthy()
    expect(within(inWorkplace).queryByRole('option', { name: /beta-secret/ })).toBeNull()
    expect(within(inWorkplace).queryByRole('option', { name: /stale-room/ })).toBeNull()
    fireEvent.keyDown(inWorkplace, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull())

    // Home stays Home: the same palette has no channels once the person leaves Team space.
    fireEvent.click(within(mainRail).getByRole('button', { name: 'Chats' }))
    emit({ ...companyState, roomId: assistant.id })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull())
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
    const atHome = await screen.findByRole('dialog', { name: 'Command palette' })
    expect(within(atHome).queryByText('Channels')).toBeNull()
    expect(within(atHome).queryByRole('option', { name: /launch/ })).toBeNull()
  })

  it('moves between Workplace channels with Option+Arrow and to the next unread with Option+Shift+Arrow', async () => {
    const command = vi.fn(async () => null)
    const companies = companyWorkspaceWithChannel('!launch:test')
    const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)
    const assistant = controlsState.rooms[0]!
    const binding = { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }

    const rooms: MatrixRoom[] = [
      assistant,
      {
        id: '!launch:test',
        name: 'launch',
        membership: 'join',
        encrypted: false,
        roomType: MATRIX_COMPANY_CHANNEL_TYPE,
        companyChannel: binding
      },
      {
        id: '!mid:test',
        name: 'mid',
        membership: 'join',
        encrypted: false,
        roomType: MATRIX_COMPANY_CHANNEL_TYPE,
        companyChannel: binding
      },
      {
        id: '!ops:test',
        name: 'ops',
        membership: 'join',
        encrypted: false,
        roomType: MATRIX_COMPANY_CHANNEL_TYPE,
        companyChannel: binding,
        unreadNotifications: 1
      }
    ]

    emit({ ...controlsState, companyWorkspaceEnabled: true, roomId: '!launch:test', rooms })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())
    // The sidebar publishes the order these chords walk (the fixture directory lists one channel).
    await screen.findByRole('button', { name: 'Open # launch' })
    await waitFor(() => expect($companyChannelOrder.get()).toEqual(['!launch:test']))
    act(() => $companyChannelOrder.set(['!launch:test', '!mid:test', '!ops:test']))
    command.mockClear()

    fireEvent.keyDown(window, { key: 'ArrowDown', code: 'ArrowDown', altKey: true })
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: '!mid:test' }))
    command.mockClear()
    fireEvent.keyDown(window, { key: 'ArrowDown', code: 'ArrowDown', altKey: true, shiftKey: true })
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: '!ops:test' }))
  })

  describe('moving between companies from the keyboard', () => {
    const launch: MatrixRoom = {
      id: '!launch:test',
      name: 'launch',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }

    const title = () => window.document.querySelector('[data-matrix-company-title] h1')?.textContent

    const chord = (code: string, key: string) => fireEvent.keyDown(window, { key, code, metaKey: true, altKey: true })

    it('goes to the Nth company on ⌘⌥N and to the one before or after on ⌘⌥↑ and ⌘⌥↓, while Workplace is on screen', async () => {
      const command = vi.fn(async () => null)
      const companies = twoCompaniesWithChannel('!launch:test')
      const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)

      emit({
        ...controlsState,
        companyWorkspaceEnabled: true,
        roomId: launch.id,
        rooms: [controlsState.rooms[0]!, launch]
      })
      await waitFor(() => expect(title()).toBe('Alpha'))

      chord('Digit2', '2')
      await waitFor(() => expect(title()).toBe('Beta'))

      // The chords wrap, and ⌘⌥1 returns to the first.
      chord('ArrowDown', 'ArrowDown')
      await waitFor(() => expect(title()).toBe('Alpha'))
      chord('ArrowUp', 'ArrowUp')
      await waitFor(() => expect(title()).toBe('Beta'))
      chord('Digit1', '1')
      await waitFor(() => expect(title()).toBe('Alpha'))

      // Option+Arrow alone still walks channels, not companies.
      command.mockClear()
      fireEvent.keyDown(window, { key: 'ArrowDown', code: 'ArrowDown', altKey: true })
      expect(title()).toBe('Alpha')
    })

    it('does nothing at Home, where there are no companies on screen to move between', async () => {
      const companies = twoCompaniesWithChannel('!launch:test')

      const { emit } = fixture(
        undefined,
        'en',
        workplacePages(),
        vi.fn(async () => null),
        undefined,
        companies
      )

      const assistant = controlsState.rooms[0]!

      emit({ ...controlsState, companyWorkspaceEnabled: true, roomId: assistant.id, rooms: [assistant, launch] })
      await screen.findByRole('textbox', { name: COMPOSER })
      expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()

      chord('Digit2', '2')
      expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeNull()
    })

    it('leaves the window header to the company pages when the next company has no channel', async () => {
      const companies = twoCompaniesWithChannel('!launch:test')

      const { emit } = fixture(
        undefined,
        'en',
        workplacePages(),
        vi.fn(async () => null),
        undefined,
        companies
      )

      const header = () => window.document.querySelector<HTMLElement>('[data-matrix-header-identity]')!

      emit({
        ...controlsState,
        companyWorkspaceEnabled: true,
        roomId: launch.id,
        rooms: [controlsState.rooms[0]!, launch]
      })
      await waitFor(() => expect(header().textContent).toContain('launch'))
      expect(header().querySelector('[data-matrix-channel-glyph]')).toBeTruthy()

      chord('Digit2', '2')
      await waitFor(() => expect(title()).toBe('Beta'))
      await waitFor(() => expect(header().textContent).not.toContain('launch'))
      expect(header().textContent).not.toContain('Team space')
      expect(header().querySelector('[data-matrix-channel-glyph]')).toBeNull()
      expect(window.document.querySelector('[data-atum-main-header] [role="tablist"]')).toBeTruthy()
    })
  })

  describe('a channel the platform archived', () => {
    const launch = (): MatrixRoom => ({
      id: '!launch:test',
      name: 'launch',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    })

    it('has no box, whatever Matrix says about this person’s power to post', async () => {
      const command = vi.fn(async () => null)
      const companies = companyWorkspaceWithChannel('!launch:test', () => 'archived')
      const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)

      // Matrix would let this person post (`canSend` is true); the platform says the channel is archived.
      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!launch:test',
        rooms: [controlsState.rooms[0]!, launch()]
      })
      await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())

      expect(await screen.findByText(/Archived: read-only/)).toBeTruthy()
      expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
      // One banner, in place of the box: not also the generic "you can't write here" band.
      expect(window.document.querySelectorAll('[data-matrix-channel-archived]')).toHaveLength(1)
      expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
    })

    it('keeps the box closed, quietly, until the platform has said whether the channel is archived', async () => {
      let release!: () => void

      const gate = new Promise<void>(resolve => {
        release = resolve
      })

      const command = vi.fn(async () => null)
      const companies = companyWorkspaceWithLateDirectory('!launch:test', gate, () => 'archived')
      const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)

      // Matrix would let this person post; the directory has not answered yet, so nothing says the channel is archived.
      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!launch:test',
        rooms: [controlsState.rooms[0]!, launch()]
      })
      await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())

      // Until the Shell directory admits the room, no part of its transcript is drawn: no box, no banner, no error.
      expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Conversation options' })).toBeNull()
      expect(window.document.querySelector('[data-matrix-channel-archived]')).toBeNull()
      expect(
        within(window.document.querySelector('[data-matrix-company-workspace]') as HTMLElement).queryByRole('alert')
      ).toBeNull()

      // The answer: archived, so the banner stands in the box's place and nothing was ever sent.
      release()
      expect(await screen.findByText(/Archived: read-only/)).toBeTruthy()
      expect(window.document.querySelector('[data-matrix-channel-loading]')).toBeNull()
      expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()
      expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
    })

    it('opens the box once the platform says the channel is active', async () => {
      let release!: () => void

      const gate = new Promise<void>(resolve => {
        release = resolve
      })

      const companies = companyWorkspaceWithLateDirectory('!launch:test', gate, () => 'active')

      const { emit } = fixture(
        undefined,
        'en',
        workplacePages(),
        vi.fn(async () => null),
        undefined,
        companies
      )

      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!launch:test',
        rooms: [controlsState.rooms[0]!, launch()]
      })
      await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())
      expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()

      release()
      expect(await screen.findByRole('textbox', { name: COMPOSER })).toBeTruthy()
      expect(window.document.querySelector('[data-matrix-channel-loading]')).toBeNull()
    })

    it('keeps a thread’s box closed too while the channel’s state is unknown, then follows the answer', async () => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(true)
      let release!: () => void

      const gate = new Promise<void>(resolve => {
        release = resolve
      })

      const command = vi.fn(async () => null)
      const companies = companyWorkspaceWithLateDirectory('!launch:test', gate, () => 'archived')
      const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)

      const root = {
        id: '$root',
        sender: '@linh:test',
        body: 'Launch plan?',
        timestamp: 10,
        own: false,
        encrypted: false,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false
      }

      const reply = {
        ...root,
        id: '$reply',
        sender: '@owner:test',
        body: 'Tuesday works.',
        timestamp: 20,
        own: true,
        thread: true as const,
        threadRootId: '$root',
        replyTo: '$root'
      }

      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!launch:test',
        rooms: [controlsState.rooms[0]!, launch()],
        messages: [root],
        threads: [
          {
            root,
            replies: [reply],
            participantIds: ['@linh:test', '@owner:test'],
            replyCount: 1,
            lastActivityAt: 20,
            unread: false,
            highlights: 0,
            followed: true
          }
        ]
      })

      // Unknown: the whole transcript, its thread pane included, is withheld; nothing can be posted anywhere.
      await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())
      expect(screen.queryByRole('button', { name: 'Conversation options' })).toBeNull()
      expect(screen.queryByRole('textbox', { name: THREAD_COMPOSER })).toBeNull()

      release()
      fireEvent.keyDown(await screen.findByRole('button', { name: 'Conversation options' }), { key: 'Enter' })
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Open threads' }))
      const panel = window.document.querySelector<HTMLElement>('[data-matrix-thread-panel]')!
      fireEvent.click(await within(panel).findByRole('button', { name: /Launch plan/ }))

      await waitFor(() => expect(panel.querySelector('[data-matrix-channel-archived]')).toBeTruthy())
      expect(panel.querySelector('[data-matrix-channel-loading]')).toBeNull()
      expect(within(panel).queryByRole('textbox', { name: THREAD_COMPOSER })).toBeNull()
      expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
    })

    it('takes the box away when the platform archives the channel under an open one, and gives it back on restore', async () => {
      let state: 'active' | 'archived' = 'active'
      const command = vi.fn(async () => null)
      const companies = companyWorkspaceWithChannel('!launch:test', () => state)
      const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)

      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!launch:test',
        rooms: [controlsState.rooms[0]!, launch()]
      })
      fireEvent.change(await screen.findByRole('textbox', { name: COMPOSER }), { target: { value: 'one more thing' } })
      expect(window.document.querySelector('[data-matrix-channel-archived]')).toBeNull()

      state = 'archived'
      act(() => void window.dispatchEvent(new Event('focus')))
      expect(await screen.findByText(/Archived: read-only/)).toBeTruthy()
      expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()
      expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))

      state = 'active'
      act(() => void window.dispatchEvent(new Event('focus')))
      expect(await screen.findByRole('textbox', { name: COMPOSER })).toBeTruthy()
      expect(window.document.querySelector('[data-matrix-channel-archived]')).toBeNull()
    })
  })

  describe('a company conversation (a company DM)', () => {
    const dm = (): MatrixRoom => ({
      id: '!dm:test',
      name: 'Bảo',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CONVERSATION_TYPE,
      companyConversation: { companyId: 'company-a', conversationId: '00000000-0000-4000-8000-f6c6b8bb709f' }
    })

    it('has no box once the platform says it is read-only, whatever Matrix says about this person’s power to post', async () => {
      const command = vi.fn(async () => null)
      const companies = companyWorkspaceWithConversation('!dm:test', () => 'read_only')
      const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)

      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!dm:test',
        rooms: [controlsState.rooms[0]!, dm()]
      })
      await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())

      expect(await screen.findByText(/Read-only because someone left/)).toBeTruthy()
      expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
      expect(window.document.querySelectorAll('[data-matrix-conversation-read-only]')).toHaveLength(1)
      expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
    })

    it('keeps the box closed until the platform lists the conversation, then opens without default-state notices', async () => {
      let release!: () => void

      const gate = new Promise<void>(resolve => {
        release = resolve
      })

      const command = vi.fn(async () => null)
      const companies = companyWorkspaceWithConversation('!dm:test', () => 'active', gate)
      const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)

      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!dm:test',
        rooms: [controlsState.rooms[0]!, dm()]
      })
      await waitFor(() => expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy())

      // Not listed yet: the conversation's transcript is withheld, not drawn with a closed box.
      expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Conversation options' })).toBeNull()
      expect(window.document.querySelector('[data-matrix-conversation-read-only]')).toBeNull()

      release()
      expect(await screen.findByRole('textbox', { name: COMPOSER })).toBeTruthy()
      expect(window.document.querySelector('[data-matrix-channel-loading]')).toBeNull()
      expect(window.document.querySelector('[data-matrix-company-conversation-note]')).toBeNull()
      expect(window.document.querySelector('[data-matrix-company-not-encrypted]')).toBeNull()
      expect(window.document.body.textContent).not.toMatch(/end-to-end encrypted/)
      // Its own menu (not the personal chat's). Without the protected-file capability there is no ordinary-media fallback.
      expect(screen.getByRole('button', { name: 'Conversation options' })).toBeTruthy()
      expect(window.document.querySelector('[data-attach-closed]')).toBeTruthy()
    })

    it.each(['dm', 'group_dm'] as const)('sends a staged protected file in an active company %s', async kind => {
      const command = vi.fn(async () => '$file')
      const companies = companyWorkspaceWithConversation('!dm:test', () => 'active', undefined, kind)
      const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)
      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        companyDriveFilesEnabled: true,
        roomId: '!dm:test',
        rooms: [controlsState.rooms[0]!, dm()]
      })
      const input = await screen.findByLabelText('Attach file (up to 20 MB)')
      await waitFor(() => expect(window.document.querySelector('[data-attach-closed]')).toBeNull())
      const notes = new File(['private'], 'private.txt')
      Object.defineProperty(notes, 'arrayBuffer', { value: async () => new TextEncoder().encode('private').buffer })
      fireEvent.change(input, { target: { files: [notes] } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(command).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'attach', roomId: '!dm:test', name: 'private.txt'
      })))
    })

    it('offers no drop frame and stages no dropped or pasted file where the conversation’s attachments are closed', async () => {
      const command = vi.fn(async () => '$file')
      const companies = companyWorkspaceWithConversation('!dm:test', () => 'active')
      const { emit } = fixture(undefined, 'en', workplacePages(), command, undefined, companies)
      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!dm:test',
        rooms: [controlsState.rooms[0]!, dm()]
      })
      const box = await screen.findByRole('textbox', { name: COMPOSER })
      await waitFor(() => expect(window.document.querySelector('[data-attach-closed]')).toBeTruthy())
      const notes = new File(['private'], 'private.txt')

      const drag = {
        dataTransfer: {
          types: ['Files'],
          files: [notes],
          items: [{ kind: 'file', type: '', getAsFile: () => notes, webkitGetAsEntry: () => ({ isDirectory: false }) }],
          dropEffect: 'none'
        }
      }

      const zone = window.document.querySelector<HTMLElement>('[data-matrix-drop-zone="chat"]')!
      fireEvent.dragEnter(zone, drag)
      expect(window.document.querySelector('[data-matrix-drop-overlay]')).toBeNull()
      // The OS file is still kept from opening in the window.
      expect(fireEvent.dragOver(zone, drag)).toBe(false)
      expect(fireEvent.drop(zone, drag)).toBe(false)

      const paste = {
        clipboardData: {
          types: ['Files', 'text/plain'],
          files: [notes],
          items: [{ kind: 'file', type: '', getAsFile: () => notes }],
          getData: () => 'private.txt'
        }
      }

      expect(fireEvent.paste(box, paste)).toBe(true)
      expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()
      expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'attach' }))
    })

    it('is named for the other person in the header, from the platform’s record', async () => {
      const companies = companyWorkspaceWithConversation('!dm:test', () => 'active')

      const { emit } = fixture(
        undefined,
        'en',
        workplacePages(),
        vi.fn(async () => null),
        undefined,
        companies
      )

      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!dm:test',
        rooms: [controlsState.rooms[0]!, { ...dm(), name: 'room-name-from-matrix' }]
      })

      expect(await screen.findByRole('button', { name: 'Open conversation with Minh, Bảo' })).toBeTruthy()
      const face = window.document.querySelector('[data-matrix-conversation-glyph] .atum-avatar')
      expect(face).toBeTruthy()
      // The person's own squircle, not a person glyph (Slack shows the face in the header).
      expect(face?.textContent).toBe('M')
    })
  })

  // 0.20 (owner decision D1): agent chats are plain Matrix rooms.
  const plainAgentState: MatrixSnapshot = {
    ...controlsState,
    rooms: [{ ...controlsState.rooms[0]!, encrypted: false, plainAgent: true }],
    messages: [{ ...controlsState.messages[0]!, encrypted: false }]
  }

  it('offers Find the answer in a plain agent chat, with no notice about encryption', async () => {
    const { emit, bridge } = fixture()
    emit(plainAgentState)
    expect(screen.queryByText(/only sends messages in encrypted chats/)).toBeNull()
    openMessageActions()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Find the answer' }))
    await waitFor(() => expect(bridge.recoverHermes).toHaveBeenCalledOnce())
  })

  it('keeps the agent composer open in a plain agent chat', async () => {
    const { emit } = fixture()
    emit(plainAgentState)
    const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: 'xin chào' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(false))
  })

  it('opens an empty workspace from the titlebar and closes without linking a document', async () => {
    const { emit, bridge } = fixture()
    emit(controlsState)
    const opener = screen.getByRole('button', { name: 'Show side panel' })
    expect(opener.getAttribute('data-workspace-tab-count')).toBe('0')
    fireEvent.click(opener)
    await waitFor(() => expect(window.document.querySelector('[data-matrix-workbench-launcher]')).toBeTruthy())
    expect(bridge.previewDocument).not.toHaveBeenCalled()
    expect(bridge.document).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace' }))
    expect(screen.getByRole('button', { name: 'Show side panel' }).getAttribute('data-workspace-tab-count')).toBe('0')
    expect(window.document.activeElement).toBe(screen.getByRole('button', { name: 'Show side panel' }))
  })

  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // Layout r2 §2 (owner 2026-11-24): Chat's right panel is open by default, with the person's card, and
  // the person's own close is remembered for the next conversation.
  it('opens a person’s chat with their card beside it, and remembers when the person closes it', async () => {
    setMatrixRightPanel('chat', true)

    const command = vi.fn(async (value: Parameters<MatrixUiBridge['command']>[0]) =>
      value.kind === 'roomShared' ? { section: value.section, items: [], source: 'device', unreadable: 0 } : null
    )

    const { emit } = fixture(undefined, 'en', undefined, command)

    const linh = {
      id: '!linh:test',
      name: 'Linh',
      membership: 'join' as const,
      encrypted: true,
      direct: true,
      participants: [
        { userId: '@owner:test', membership: 'join' as const },
        { userId: '@linh:test', membership: 'join' as const }
      ]
    }

    emit({
      ...controlsState,
      roomId: '!linh:test',
      rooms: [...controlsState.rooms, linh],
      members: [{ userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }],
      messages: []
    })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-person-info="person"]')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Close workspace' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-person-info]')).toBeNull())
    expect(JSON.parse(window.localStorage.getItem('io.atum.rightPanel') ?? '{}').chat).toBe(false)
  })

  // Kit step 5 (owner 2026-11-24, primary-agent parity): an assistant's chat opens with its own card in
  // the right panel, the same card the sheet shows, minus only the sheet's Done and Message.
  it('opens the primary assistant’s chat with its card in the right panel, and the toggle brings it back', async () => {
    setMatrixRightPanel('chat', true)
    const { emit } = fixture()

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'main-a' })),
      agents: [
        {
          principal: 'main-a',
          userId: '@atum:test',
          ready: true,
          isDefault: true,
          atumModel: true,
          hermes: 'ready',
          answering: 'cloud'
        }
      ]
    } as MatrixSnapshot)

    await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info="main-a"]')).toBeTruthy())
    const panel = window.document.querySelector('[data-matrix-assistant-info="main-a"]')!
    expect(panel.querySelector('.atum-card-body[data-placement="panel"]')).toBeTruthy()
    expect(panel.querySelector('[data-assistant-card-done]')).toBeNull()
    expect(panel.querySelector('[data-assistant-card-message]')).toBeNull()
    // The primary is never retired, here or in the sheet: no Delete row.
    expect(panel.querySelector('[data-assistant-card-delete]')).toBeNull()
    // Owner 2026-12-14: one agent panel, in the side panel's tab strip with + beside the agent's tab.
    expect(window.document.querySelectorAll('[data-matrix-assistant-info]')).toHaveLength(1)
    const strip = () => window.document.querySelector<HTMLElement>('[data-atum-workspace-tabbar]')!
    expect(within(strip()).getAllByRole('tab')[0]?.getAttribute('aria-selected')).toBe('true')
    expect(strip().querySelector('[data-atum-workspace-add]')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close workspace' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info]')).toBeNull())
    expect(JSON.parse(window.localStorage.getItem('io.atum.rightPanel') ?? '{}').chat).toBe(false)

    fireEvent.click(await screen.findByRole('button', { name: 'Show right panel' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info="main-a"]')).toBeTruthy())
    expect(strip().querySelector('[data-atum-workspace-add]')).toBeTruthy()

    // + opens a new tab beside the agent's; its tab brings the same one panel back.
    fireEvent.click(strip().querySelector<HTMLElement>('[data-atum-workspace-add]')!)
    await waitFor(() => expect(within(strip()).getAllByRole('tab')).toHaveLength(2))
    expect(within(strip()).getAllByRole('tab')[1]?.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(within(strip()).getAllByRole('tab')[0]!)
    await waitFor(() => expect(within(strip()).getAllByRole('tab')[0]?.getAttribute('aria-selected')).toBe('true'))
    expect(window.document.querySelectorAll('[data-matrix-assistant-info="main-a"]')).toHaveLength(1)
  })

  it('opens on the agent beside a linked document and honours each repeated field request from other tabs', async () => {
    setMatrixRightPanel('chat', true)
    const { emit, bridge } = fixture()
    Object.assign(bridge, {
      assistants: { read: async (principal: string) => ({
        ok: true, card: { principal, displayName: 'Ari', isDefault: true, skills: [], soul: '', identityRevision: 1, definitionRevision: 1 }
      }) },
      routines: { read: async () => ({ ok: true, snapshot: { routines: [], legacyState: 'clear' } }) }
    })
    emit({
      ...controlsState,
      linkedDocument: { name: 'notes.txt', state: 'linked', revision: '1' },
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'main-a' })),
      agents: [
        { principal: 'main-a', name: 'Ari', userId: '@atum:test', ready: true, isDefault: true, atumModel: true, hermes: 'ready', answering: 'cloud' }
      ]
    } as MatrixSnapshot)

    const agent = () => screen.getByRole('tab', { name: 'Ari' })
    const documentTab = () => screen.getByRole('tab', { name: 'notes.txt' })
    const request = (focus: 'name' | 'routines') => act(() => openAssistantCard({ kind: 'agent', principal: 'main-a', focus }))
    await waitFor(() => expect(agent().getAttribute('aria-selected')).toBe('true'))
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      fireEvent.click(documentTab())
      fireEvent.keyDown(window, { key: 't', ...modifier })
      expect(screen.getByRole('tab', { name: 'New tab' }).getAttribute('aria-selected')).toBe('true')
      request('name')
      await waitFor(() => expect(window.document.activeElement?.matches('.atum-card-header input')).toBe(true))
      fireEvent.keyDown(window.document.activeElement!, { key: 'Escape' })
    }
    for (let index = 0; index < 2; index++) {
      fireEvent.click(documentTab())
      request('routines')
      await waitFor(() => expect(window.document.querySelector('[data-routines-panel]')).toBeTruthy())
      expect(agent().getAttribute('aria-selected')).toBe('true')
      fireEvent.click(window.document.querySelector('[data-assistant-card-routines]')!)
      expect(window.document.querySelector('[data-routines-panel]')).toBeNull()
    }

    fireEvent.click(documentTab())
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Show right panel' }))
    await waitFor(() => expect(agent().getAttribute('aria-selected')).toBe('true'))
    expect(documentTab().getAttribute('aria-selected')).toBe('false')
    expect(window.document.querySelector('[data-routines-panel]')).toBeNull()
    expect(JSON.parse(window.localStorage.getItem('io.atum.rightPanel') ?? '{}').chat).toBe(true)
  })

  // Owner 2026-11-26: the panel kept the card but lost the desk's controls, said "Lives on", and the
  // name opened a second popup with the same rows. One place now, with the controls back.
  it('keeps the agent’s controls in its panel, drops Lives on, and opens the panel (not a sheet) from its name', async () => {
    setMatrixRightPanel('chat', true)
    const command = vi.fn(async () => null)

    const sources = {
      read: vi.fn(async () => ({
        gates: { google: true, folders: true, messages: true, browser: true, location: true, team_spaces: true },
        sources: [],
        macs: [{ id: 'mini', name: 'Mac mini', thisMac: true, state: 'ready' as const }]
      })),
      set: vi.fn()
    } as unknown as NonNullable<MatrixUiBridge['agentSources']>

    const { emit } = fixture(undefined, 'en', undefined, command, undefined, undefined, sources)

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'main-a' })),
      agents: [
        { principal: 'main-a', userId: '@atum:test', ready: true, isDefault: true, atumModel: true, hermes: 'ready', answering: 'cloud' }
      ]
    } as MatrixSnapshot)

    const panel = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-matrix-assistant-info="main-a"]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(panel.querySelector('[data-assistant-card-place], [data-assistant-card-home]')).toBeNull()
    // Notifications are this chat's own mute.
    fireEvent.click(within(panel).getByRole('switch', { name: 'Notifications' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({ kind: 'mute', roomId: controlsState.rooms[0]!.id, muted: true })
    )

    // Your devices: the Macs it can use, one row that opens to each one's state. With one Mac the
    // row names it (revamp 2026-11-28: in use, else the Mac's name, else how many).
    const devices = await waitFor(() => {
      const found = panel.querySelector<HTMLElement>('[data-assistant-card-devices]')
      expect(found?.textContent).toContain('Mac mini')

      return found!
    })

    fireEvent.click(devices)
    await waitFor(() =>
      expect(window.document.querySelector('[data-assistant-card-devices-popover]')?.textContent).toContain('Mac mini')
    )
    fireEvent.keyDown(window.document.activeElement ?? window.document.body, { key: 'Escape' })

    // Its name in the chat header opens this panel, never the sheet.
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info]')).toBeNull())
    fireEvent.click(window.document.querySelector<HTMLElement>('[data-matrix-header-card]')!)
    await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info="main-a"]')).toBeTruthy())
    expect(window.document.querySelector('[data-assistant-card]')).toBeNull()
  })

  // Review 2026-11-26 (P2-5, P1-2): the panel read the primary's activity, so a second Mac-run agent's work
  // never showed there; and its Stop also stopped this Mac's device host, which may serve another agent.
  it('shows a secondary agent’s own work in its panel, and its Stop stops only that chat’s turn', async () => {
    setMatrixRightPanel('chat', true)
    const deviceStop = vi.fn(async () => ({ stopped: true }))
    Object.assign(window, { atumDevice: { status: vi.fn(async () => ({ active: true })), stop: deviceStop } })
    const { bridge, emit } = fixture()

    const lanRoom = {
      ...assistantFields,
      id: '!lan:test',
      name: 'Lan',
      membership: 'join' as const,
      encrypted: true,
      assistant: true,
      agentPrincipal: 'lan',
      participants: [
        { userId: '@owner:test', membership: 'join' as const },
        { userId: '@lan:test', membership: 'join' as const }
      ]
    }

    const working = (roomId: string) => ({ roomId, invocationId: `run-${roomId}`, state: 'running' as const, text: '', tools: [] })

    emit({
      ...controlsState,
      roomId: '!lan:test',
      rooms: [{ ...controlsState.rooms[0]!, agentPrincipal: 'main-a' }, lanRoom],
      messages: [],
      // The primary is idle in its own room; Lan works in hers, on this Mac.
      agentTurns: [{ roomId: '!lan:test', activity: working('!lan:test') }],
      agents: [
        { principal: 'main-a', userId: '@atum:test', ready: true, isDefault: true, atumModel: true, hermes: 'ready', answering: 'cloud' },
        { principal: 'lan', userId: '@lan:test', name: 'Lan', ready: true, isDefault: false, atumModel: true, hermes: 'ready', macRole: 'answering' }
      ]
    } as MatrixSnapshot)

    const panel = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-matrix-assistant-info="lan"]')
      expect(found?.querySelector('[data-agent-desk-now="working"]')).toBeTruthy()

      return found!
    })

    await act(async () => {
      fireEvent.click(within(panel).getByRole('button', { name: 'Stop' }))
    })

    expect(bridge.cancelHermes).toHaveBeenCalledWith('!lan:test')
    await act(async () => { await Promise.resolve() })
    expect(deviceStop).not.toHaveBeenCalled()
    Reflect.deleteProperty(window, 'atumDevice')
  })

  // Review 2026-11-26 (P2-3): a refused chat selection left the panel request pending, so a later visit
  // opened the panel (or renamed) unasked.
  it('drops an agent-panel request whose chat selection is refused, and a later visit leaves the panel as it was', async () => {
    setMatrixRightPanel('chat', false)

    const command = vi.fn(async (value: Parameters<MatrixUiBridge['command']>[0]) => {
      if (value.kind === 'select') {
        throw new Error('MATRIX_TEXT_DOCUMENT_UNAVAILABLE')
      }

      return null
    })

    const { emit } = fixture(undefined, 'en', undefined, command)

    const linh = {
      id: '!linh:test',
      name: 'Linh',
      membership: 'join' as const,
      encrypted: true,
      direct: true,
      participants: [
        { userId: '@owner:test', membership: 'join' as const },
        { userId: '@linh:test', membership: 'join' as const }
      ]
    }

    const state = {
      ...controlsState,
      rooms: [{ ...controlsState.rooms[0]!, agentPrincipal: 'main-a' }, linh],
      agents: [
        { principal: 'main-a', userId: '@atum:test', ready: true, isDefault: true, atumModel: true, hermes: 'ready', answering: 'cloud' }
      ]
    } as MatrixSnapshot

    emit({ ...state, roomId: '!linh:test', messages: [] })
    await waitFor(() => expect(screen.getAllByText('Linh').length).toBeGreaterThan(0))

    act(() => openAssistantCard({ kind: 'agent', principal: 'main-a', focus: 'name' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: '!assistant:test' }))
    await act(async () => { await Promise.resolve() })

    // Nothing changed: the panel preference stays off and no sheet stands in.
    expect(JSON.parse(window.localStorage.getItem('io.atum.rightPanel') ?? '{}').chat).toBe(false)
    expect(window.document.querySelector('[data-assistant-card]')).toBeNull()

    // Later, the person opens that chat themselves: the panel stays closed, as they left it.
    emit({ ...state, roomId: '!assistant:test' })
    await act(async () => { await Promise.resolve() })
    expect(window.document.querySelector('[data-matrix-assistant-info]')).toBeNull()
    expect(JSON.parse(window.localStorage.getItem('io.atum.rightPanel') ?? '{}').chat).toBe(false)
  })

  it('drops the assistant’s card panel on Drive, never leaving the chat’s workbench there, and brings it back in Chat', async () => {
    setMatrixRightPanel('chat', true)

    const drive = {
      read: vi.fn(async () => ({ state: 'ready', revision: 1, canGoBack: false, truncated: false, rows: [] })),
      subscribe: vi.fn(() => () => {}),
      taskStatus: vi.fn(async () => ({ state: 'unavailable' as const }))
    } as unknown as MatrixDriveBridge

    const { emit } = fixture(undefined, 'en', undefined, undefined, drive)

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'main-a' })),
      agents: [
        { principal: 'main-a', userId: '@atum:test', ready: true, isDefault: true, atumModel: true, hermes: 'ready', answering: 'cloud' }
      ]
    } as MatrixSnapshot)

    await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info="main-a"]')).toBeTruthy())
    fireEvent.click(await screen.findByRole('button', { name: 'Atum Drive' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info]')).toBeNull())
    await waitFor(() =>
      expect(
        [...window.document.querySelectorAll<HTMLElement>('[data-atum-workspace]')].every(node => node.hidden || node.closest('[hidden]'))
      ).toBe(true)
    )

    fireEvent.click(window.document.querySelector<HTMLElement>('[data-atum-nav-home]')!)
    await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info="main-a"]')).toBeTruthy())
  })

  // Re-check 2026-11-26: the shared Mac-plan views outlived the session, so signing back in reused them.
  it('empties the shared Mac-plan views on sign-out, and a new sign-in as the same person starts clean', async () => {
    const { emit } = fixture()
    emit(controlsState)

    const key = agentPlansKey('account:@owner:test', 'main-a')
    const stale = beginAgentPlansRead(key)
    settleAgentPlansRead(beginAgentPlansRead(key), {
      published: true,
      plans: { claude: { state: 'connected' } },
      selection: { provider: 'atum-work', plan: 'claude', model: 'claude-opus-5-5', revision: 2 }
    })
    expect($agentPlans.get()[key]).toBeTruthy()

    emit(signedOut)
    await waitFor(() => expect($agentPlans.get()).toEqual({}))

    // Back in as the same person: nothing from before, and a read begun before sign-out is ignored.
    emit(controlsState)
    settleAgentPlansRead(stale, { published: true, plans: {}, selection: null })
    expect($agentPlans.get()[key]).toBeUndefined()
  })

  // Review 2026-11-26: Settings › Assistants on Drive queued the request behind Drive, where it never opened.
  it('opens an assistant’s panel from Settings while Drive is in front: Drive goes and its chat comes with the panel', async () => {
    setMatrixRightPanel('chat', false)

    const drive = {
      read: vi.fn(async () => ({ state: 'ready', revision: 1, canGoBack: false, truncated: false, rows: [] })),
      subscribe: vi.fn(() => () => {}),
      taskStatus: vi.fn(async () => ({ state: 'unavailable' as const }))
    } as unknown as MatrixDriveBridge

    const { emit } = fixture(undefined, 'en', undefined, undefined, drive)

    emit({
      ...controlsState,
      rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'main-a' })),
      agents: [
        { principal: 'main-a', userId: '@atum:test', ready: true, isDefault: true, atumModel: true, hermes: 'ready', answering: 'cloud' }
      ]
    } as MatrixSnapshot)

    fireEvent.click(await screen.findByRole('button', { name: 'Atum Drive' }))
    await waitFor(() => expect(window.document.querySelector('[data-atum-nav-drive][aria-current="page"]')).toBeTruthy())

    // What Settings › Assistants does with the row it was clicked on.
    act(() => openAssistantCard({ kind: 'agent', principal: 'main-a' }))

    await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info="main-a"]')).toBeTruthy())
    expect(window.document.querySelector('[data-atum-nav-drive][aria-current="page"]')).toBeNull()
    expect(window.document.querySelector('[data-matrix-drive-browser]')).toBeNull()
    expect(window.document.querySelector('[data-assistant-card]')).toBeNull()
    expect(JSON.parse(window.localStorage.getItem('io.atum.rightPanel') ?? '{}').chat).toBe(true)
  })

  // Owner report (2026-11-29, 0.20.55): "weird broken layout for panels". With Work started, its retained
  // guest took the split's first column; the chat moved right and the assistant's panel wrapped under it.
  it('keeps the chat in the first column and the panel in the second while Work’s guest stays mounted', async () => {
    const work = {
      getSurfaceMode: vi.fn(async () => null),
      setSurfaceMode: vi.fn(async () => {}),
      onSurfaceModeChanged: vi.fn(() => () => {}),
      read: vi.fn(async () => ({
        view: 'ready' as const,
        protons: 'ok' as const,
        guest: { src: 'about:blank#work', partition: 'persist:atum-work-test' }
      })),
      subscribe: vi.fn(() => () => {}),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      readAgentPlans: vi.fn(async () => ({ published: true, plans: {}, selection: null }))
    } as unknown as NonNullable<MatrixUiBridge['work']>

    const { emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, { work })

    try {
      emit({
        ...controlsState,
        rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'main-a' })),
        agents: [
          { principal: 'main-a', userId: '@atum:test', ready: true, isDefault: true, atumModel: true, hermes: 'ready', answering: 'cloud' }
        ]
      } as MatrixSnapshot)
      act(() => openAssistantCard({ kind: 'agent', principal: 'main-a' }))
      await waitFor(() => expect(window.document.querySelector('[data-matrix-assistant-info="main-a"]')).toBeTruthy())
      // Work's guest is mounted, hidden, beside the chat (its session stays live).
      await waitFor(() => expect(window.document.querySelector('[data-atum-work-host] webview')).toBeTruthy())

      const split = window.document.querySelector<HTMLElement>('[data-atum-main-split]')!
      const panel = window.document.querySelector('[data-matrix-assistant-info="main-a"]')!.closest('[data-atum-workspace]')!
      const retained = window.document.querySelector('[data-atum-work-host]')!.closest('section')!
      // The split's columns are its in-flow children: the hidden Work view sits out of flow.
      const columns = [...split.children].filter(child => !(child as HTMLElement).hidden && child !== retained)

      expect(panel.getAttribute('data-atum-drawer')).toBe('false')
      expect(retained.hasAttribute('inert')).toBe(true)
      expect(retained.classList.contains('absolute')).toBe(true)
      // The split's card and column rules belong to its first child: the chat, never the hidden Work view.
      expect(split.firstElementChild?.hasAttribute('data-atum-chat')).toBe(true)
      expect(columns.slice(0, 2)).toEqual([split.querySelector(':scope > [data-atum-chat]'), panel])
    } finally {
      act(() => resetWorkStoreForTests())
    }
  })

  // REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10): a chat's workbench (a browser tab) left open, then
  // Work. Docked it painted a white card behind the Work view; compact or expanded it stayed an opaque overlay
  // over Work and its Escape still closed or un-expanded it. On Work it stays mounted but is never shown.
  it.each(['docked', 'expanded', 'compact'] as const)(
    'keeps a %s chat workbench mounted but hidden, inert and deaf to Escape while Work is on screen',
    async layout => {
      vi.stubGlobal('innerWidth', layout === 'compact' ? 700 : 1220)
      const work = {
        getSurfaceMode: vi.fn(async () => null),
        setSurfaceMode: vi.fn(async () => {}),
        onSurfaceModeChanged: vi.fn(() => () => {}),
        read: vi.fn(async () => ({
          view: 'ready' as const,
          protons: 'ok' as const,
          guest: { src: 'about:blank#work', partition: 'persist:atum-work-test' }
        })),
        subscribe: vi.fn(() => () => {}),
        open: vi.fn(async () => {}),
        retry: vi.fn(async () => {}),
        readAgentPlans: vi.fn(async () => ({ published: true, plans: {}, selection: null }))
      } as unknown as NonNullable<MatrixUiBridge['work']>

      const { emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, { work })
      const workspace = () =>
        window.document.querySelector('[data-matrix-workbench-launcher]')?.closest<HTMLElement>('[data-atum-workspace]') ?? null

      try {
        emit(controlsState)
        fireEvent.click(await screen.findByRole('button', { name: 'Show side panel' }))
        await waitFor(() => expect(workspace()?.hidden).toBe(false))

        if (layout === 'expanded') {
          fireEvent.click(screen.getByRole('button', { name: 'Expand' }))
        }

        const overFrame = layout !== 'docked'
        await waitFor(() =>
          expect(Boolean(window.document.querySelector('[data-atum-workspace-over-frame]'))).toBe(overFrame)
        )
        await waitFor(() => expect(window.document.querySelector('[data-atum-work-host] webview')).toBeTruthy())

        act(() => setWorkActive(true))
        await waitFor(() => expect(window.document.querySelector('[data-atum-work]')).toBeTruthy())

        // Mounted (its tabs survive), hidden and inert: nothing of the chat's panel covers or sits beside Work.
        expect(workspace()).toBeTruthy()
        expect(workspace()!.hidden).toBe(true)
        expect(workspace()!.hasAttribute('inert')).toBe(true)
        expect(window.document.querySelector('[data-atum-workspace-over-frame]')).toBeNull()
        expect(window.document.querySelector<HTMLElement>('[data-atum-main-split]')!.style.gridTemplateColumns).toBe(
          'minmax(0, 1fr) minmax(0, 0fr)'
        )
        expect(window.document.querySelector('[data-atum-main-split]')!.firstElementChild?.hasAttribute('data-atum-work')).toBe(true)

        // Escape meant for Work never reaches the chat's panel.
        fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' })

        act(() => setWorkActive(false))
        await waitFor(() => expect(workspace()?.hidden).toBe(false))
        expect(Boolean(window.document.querySelector('[data-atum-workspace-over-frame]'))).toBe(overFrame)
      } finally {
        act(() => resetWorkStoreForTests())
      }
    }
  )

  it('opens conversation info from the titlebar in a chat with a person, and the workbench in an assistant chat', async () => {
    const command = vi.fn(async (value: Parameters<MatrixUiBridge['command']>[0]) =>
      value.kind === 'roomShared' ? { section: value.section, items: [], source: 'device', unreadable: 0 } : null
    )

    const { emit } = fixture(undefined, 'en', undefined, command)

    const person: MatrixSnapshot = {
      ...controlsState,
      roomId: '!linh:test',
      rooms: [
        ...controlsState.rooms,
        {
          id: '!linh:test',
          name: 'Linh',
          membership: 'join',
          encrypted: true,
          direct: true,
          participants: [
            { userId: '@owner:test', membership: 'join' },
            { userId: '@linh:test', membership: 'join' }
          ]
        }
      ],
      members: [{ userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }],
      messages: []
    }

    emit(person)
    fireEvent.click(await screen.findByRole('button', { name: 'Show conversation info' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-person-info="person"]')).toBeTruthy())
    // The workbench stays mounted out of sight (its tabs keep their state), never shown beside it.
    expect(
      window.document.querySelector('[data-matrix-workbench-launcher]')?.closest<HTMLElement>('[data-atum-workspace]')?.hidden ?? true
    ).toBe(true)
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({ kind: 'roomShared', roomId: '!linh:test', section: 'files', limit: 3 })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-person-info]')).toBeNull())

    emit(controlsState)
    fireEvent.click(await screen.findByRole('button', { name: 'Show side panel' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-workbench-launcher]')).toBeTruthy())
    expect(window.document.querySelector('[data-matrix-person-info]')).toBeNull()
  })

  it('folds the roster away when the side panel would squeeze the chat, and brings it back on close', async () => {
    vi.stubGlobal('innerWidth', 1100)
    const { emit } = fixture()
    emit(controlsState)
    const slot = () => window.document.querySelector('[data-atum-roster-slot]')
    expect(slot()?.hasAttribute('inert')).toBe(false)
    // The header control wears the panel glyph, not a boxed plus that reads as "new chat".
    fireEvent.click(screen.getByRole('button', { name: 'Show side panel' }))
    await waitFor(() => expect(slot()?.hasAttribute('inert')).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace' }))
    await waitFor(() => expect(slot()?.hasAttribute('inert')).toBe(false))
  })

  // REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10): the side panel opened at half the window, far wider
  // than Work's 540 px right panel. It opens at Work's width; a narrower split keeps the chat's 440 px floor.
  it.each([
    [1350, 'minmax(0, 60fr) minmax(0, 40fr)'],
    [900, `minmax(0, ${100 - (460 / 900) * 100}fr) minmax(0, ${(460 / 900) * 100}fr)`]
  ])('opens the side panel at Work’s right-panel width on a %ipx split', async (split, columns) => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return {
        width: this.hasAttribute('data-atum-main-split') ? split : 0,
        height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({})
      } as DOMRect
    })
    const { emit } = fixture()
    emit(controlsState)
    fireEvent.click(screen.getByRole('button', { name: 'Show side panel' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-workbench-launcher]')).toBeTruthy())
    await waitFor(() =>
      expect(window.document.querySelector<HTMLElement>('[data-atum-main-split]')!.style.gridTemplateColumns).toBe(columns)
    )
  })

  it('leaves the roster where it is when the window has room for the side panel', async () => {
    const { emit } = fixture()
    emit(controlsState)
    fireEvent.click(screen.getByRole('button', { name: 'Show side panel' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-workbench-launcher]')).toBeTruthy())
    expect(window.document.querySelector('[data-atum-roster-slot]')?.hasAttribute('inert')).toBe(false)
  })

  it('keeps the workspace open across document revisions and preserves its tab when hidden', async () => {
    const { emit, bridge } = fixture()

    const state: MatrixSnapshot = {
      ...controlsState,
      linkedDocument: { name: 'notes.txt', state: 'linked', revision: '1' }
    }

    emit(state)
    fireEvent.click(screen.getByRole('button', { name: 'Show side panel' }))
    await screen.findByText('saved preview bytes')
    emit({ ...state, linkedDocument: { ...state.linkedDocument!, revision: '2' } })
    expect(screen.queryByRole('button', { name: 'Show side panel' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close workspace' }))
    const opener = screen.getByRole('button', { name: 'Show side panel' })
    expect(opener.getAttribute('data-workspace-tab-count')).toBe('1')
    const closed = vi.mocked(bridge.closeDocumentPreview).mock.calls.length
    fireEvent.click(opener)
    await screen.findByText('saved preview bytes')
    expect(bridge.closeDocumentPreview).toHaveBeenCalledTimes(closed)
    emit({ ...controlsState, roomId: '!other:test' })
    expect(screen.getByRole('button', { name: 'Show side panel' }).getAttribute('data-workspace-tab-count')).toBe('0')
  })

  it.each([
    ['en', 'Advanced', 'Message actions'],
    ['vi', 'Nâng cao', 'Thao tác tin nhắn'],
    ['zh', '高级', '消息操作'],
    ['zh-hant', '進階', '訊息操作'],
    ['ja', '詳細', 'メッセージの操作']
  ] as const)(
    'keeps secondary controls behind localized dialogs and menus in %s without dispatching anything',
    async (locale, setup, actions) => {
      const { emit, bridge } = legacyFixture(undefined, locale)
      emit(controlsState)

      expect(settingsSheet().hidden).toBe(true)
      openAccountSettings()
      showSettingsPane('assistant')
      expect(within(settingsSheet()).getByRole('heading', { name: setup })).toBeTruthy()
      closeAccountSettings()

      openAssistantOptions(locale)
      expect(screen.getByRole('dialog')).toBeTruthy()
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })

      const actionsTrigger = screen.getByRole('button', { name: new RegExp(`^${actions}`) })
      expect(actionsTrigger.getAttribute('aria-expanded')).toBe('false')
      fireEvent.keyDown(actionsTrigger, { key: 'Enter' })
      expect(actionsTrigger.getAttribute('aria-expanded')).toBe('true')

      expect(bridge.readDomain).not.toHaveBeenCalled()
      expect(bridge.enrollHermes).not.toHaveBeenCalled()
      expect(bridge.configureHermes).not.toHaveBeenCalled()
      expect(bridge.connectHermes).not.toHaveBeenCalled()
      expect(bridge.listenHermes).not.toHaveBeenCalled()
      expect(bridge.setContinuousListening).not.toHaveBeenCalled()
      expect(bridge.invokeHermes).not.toHaveBeenCalled()
      expect(bridge.recoverHermes).not.toHaveBeenCalled()
      // Atum Kit Settings shows your devices and recovery on the Account page: its device-list read
      // and the recovery panel's no-op cleanup on close are the only commands, both reads.
      expect(
        vi
          .mocked(bridge.command)
          .mock.calls.filter(([command]) => !['devices', 'recoveryDiscard'].includes((command as { kind?: string }).kind ?? ''))
      ).toEqual([])
      await act(async () => {})
    }
  )

  it("greets in an assistant's empty chat, and says a person's empty chat has no messages yet", async () => {
    const { emit } = fixture()
    emit({ ...controlsState, messages: [] })
    expect(await screen.findByText('What can I do for you today?')).toBeTruthy()
    expect(screen.queryByText('No messages yet.')).toBeNull()
    const person = { id: '!person:test', name: 'Linh', membership: 'join', encrypted: true, direct: true }
    emit({ ...controlsState, rooms: [...controlsState.rooms, person], roomId: person.id, messages: [] })
    expect(await screen.findByText('No messages yet.')).toBeTruthy()
    expect(screen.queryByText('What can I do for you today?')).toBeNull()
  })

  it('opens promoted Main from the single Atum primary row and reuses it from New message', async () => {
    const state = promotedMainSnapshot()
    const { bridge, view } = fixture(async () => state)
    // The degraded former root's assistant problem does not hold the launch.
    await waitFor(() => expect(window.document.querySelector('[data-slot="matrix-startup"]')).toBeNull())
    // The primary goes by its record's name (owner decision D1: it is renameable).
    const primary = await screen.findByRole('button', { name: /^Atum Main$/ })
    const roster = view.container.querySelector('[data-matrix-roster-conversations]')!
    expect(roster.querySelector('[data-matrix-agent]')?.getAttribute('data-matrix-agent')).toBe('main')
    expect(screen.getAllByRole('button', { name: /^Atum Main$/ })).toHaveLength(1)
    expect(bridge.command).not.toHaveBeenCalled()
    fireEvent.click(primary)
    await waitFor(() => expect(bridge.connectHermes).toHaveBeenCalledExactlyOnceWith('!main:test'))
    expect(bridge.command).toHaveBeenCalledExactlyOnceWith({ kind: 'select', roomId: '!main:test' })
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', metaKey: true })
    const start = await screen.findByRole('dialog', { name: 'Start a chat' })
    fireEvent.click(
      within(within(start).getByRole('group', { name: 'Assistants' })).getByRole('button', { name: /^Atum Main/ })
    )
    await waitFor(() => expect(bridge.connectHermes).toHaveBeenLastCalledWith('!main:test'))
    expect(bridge.command).toHaveBeenLastCalledWith({ kind: 'select', roomId: '!main:test' })
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'create' }))
  })

  it('greets Main with the Atum mark and projects the former root’s independent history state', async () => {
    const state = promotedMainSnapshot()
    // With Workplace pages the model chip has Advanced options, so it shows the lineup.
    const { emit, bridge, view } = fixture(async () => ({ ...state, roomId: '!main:test' }), 'en', workplacePages())
    await screen.findByText('What can I do for you today?')
    expect(view.container.querySelector('[data-matrix-greeting] [data-atum-eclipse-face]')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
    emit({ ...state, roomId: '!old:test' })
    // The header names the assistant the chat is with (its card's name), then the chat.
    expect(
      within(view.container.querySelector<HTMLElement>('[data-matrix-header-identity]')!).getByText(
        'Original assistant'
      )
    ).toBeTruthy()
    expect(view.container.querySelector('[data-matrix-greeting] [data-atum-eclipse-face]')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Model:/ })).toBeNull()
    const composer = screen.getByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Retain this old-room draft' } })
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true)
    expect(bridge.command).not.toHaveBeenCalled()
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    // The chip reads the room agent's own model, not the primary's (snapshotForRoom).
    emit({
      ...state,
      roomId: '!old:test',
      agents: state.agents!.map(agent => (agent.principal === 'old-root' ? { ...agent, atumModel: true } : agent)),
      rooms: state.rooms.map(each => (each.id === '!old:test' ? { ...each, model: 'nhat-thuc' as const } : each))
    })
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Model: GPT-6 Luna' })).toBeNull()
    // A background platform-role refresh does not replace the explicitly selected old chat.
    emit({ ...state, roomId: '!old:test', agents: state.agents!.map(agent => ({ ...agent })) })
    expect((screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement).value).toBe(
      'Retain this old-room draft'
    )
    expect(bridge.command).not.toHaveBeenCalled()
  })

  it('creates a chat with roster Main instead of choosing the former default when Main has no room/runtime', async () => {
    const state = promotedMainSnapshot()

    const { bridge } = fixture(async () => ({
      ...state,
      assistant: undefined,
      readiness: undefined,
      roomId: null,
      rooms: state.rooms.filter(room => room.id === '!old:test')
    }))

    // The rail names its badge after the place ("Chats · Waiting for you: 1", layout r2 G).
    fireEvent.click(await screen.findByRole('button', { name: /^Chats(?: · |$)/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Atum Main$/ }))
    await act(async () => {})
    // The roster primary can start a new chat without a local enrollment. Never enter the old history.
    expect(bridge.command).toHaveBeenCalledExactlyOnceWith({
      kind: 'create', name: '', invite: ['@main:test'], direct: true
    })
    expect(bridge.connectHermes).not.toHaveBeenCalled()
  })

  it("shows the conversation's model in the assistant composer only on Atum's own model", async () => {
    const { emit } = fixture(undefined, 'en', workplacePages())
    const room = { ...controlsState.rooms[0]!, agentPrincipal: 'agent-atum' }
    emit({ ...controlsState, rooms: [room] })
    expect(screen.queryByRole('button', { name: /^Model:/ })).toBeNull()
    emit({ ...controlsState, rooms: [room], atumModel: true })
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
    emit({ ...controlsState, atumModel: true, rooms: [{ ...room, model: 'nhat-thuc' }] })
    expect(screen.getByRole('button', { name: 'Model: GPT-6.1 Sol' })).toBeTruthy()
    await act(async () => {})
  })

  it("always shows the composer's model choice without a display preference", async () => {
    const { emit } = fixture(undefined, 'en', workplacePages())
    const room = { ...controlsState.rooms[0]!, agentPrincipal: 'agent-atum' }

    const withChoice = (): MatrixSnapshot => ({
      ...controlsState,
      rooms: [room],
      atumModel: true,
      displayPreferences: {
        appearance: { value: 'system', writable: true },
        textSize: { value: 100, writable: true }
      }
    })

    // Never chosen (what every account starts with): the chip shows, and the box still writes.
    emit(withChoice())
    expect(screen.getByRole('button', { name: 'Model: GPT-6 Luna' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: COMPOSER })).toBeTruthy()
    emit({ ...withChoice(), hermes: 'running' })
    expect(screen.getByRole('textbox', { name: COMPOSER }).getAttribute('placeholder')).toBe('Tell Atum what to change…')
    await act(async () => {})
  })

  // The kit's plain model menu sends account subscriptions to Settings without switching the
  // destination rail to Workplace or replacing the chat underneath.
  it("keeps the composer's subscription setup a detour from the chat when Workplace is on the rail", async () => {
    const pages: MatrixPagesBridge = {
      open: vi.fn(async () => ({ viewId: 'runtime-page' })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    const state: MatrixSnapshot = {
      ...controlsState,
      atumModel: true,
      companyWorkspaceEnabled: true,
      rooms: [{ ...controlsState.rooms[0]!, agentPrincipal: 'agent-atum' }],
      agents: [
        {
          principal: 'agent-atum',
          userId: '@atum:test',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ]
    }

    fixture(async () => state, 'en', pages, undefined, undefined, companyWorkspace())
    // The chip opens the kit's plain model menu, whose subscription entry is a button.
    fireEvent.click(await screen.findByRole('button', { name: 'Model: GPT-6 Luna' }))
    const modelCard = within(await screen.findByRole('dialog', { name: 'Model' }))
    fireEvent.click(modelCard.getByRole('button', { name: CONNECTIONS }))
    await waitFor(() => expect(settingsSheet().hidden).toBe(false))
    expect(
      settingsSheet().querySelector('[data-matrix-settings-pane="connections"]')?.getAttribute('aria-current')
    ).toBe('page')
    expect(settingsSheet().querySelector('[data-matrix-settings-section="subscriptions"]')).toBeTruthy()
    expect(pages.open).not.toHaveBeenCalled()
    const rail = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(rail).getByRole('button', { name: 'Chats' }).getAttribute('aria-current')).toBe('page')
    expect(within(rail).getByRole('button', { name: 'Team space' }).getAttribute('aria-current')).toBeNull()
    fireEvent.keyDown(window.document, { key: 'Escape' })
    expect(settingsSheet().hidden).toBe(true)
    expect(screen.getByRole('textbox', { name: COMPOSER })).toBeTruthy()
  })

  it.each([true, false])("opens the exact account-wide subscription section with managed model=%s", async managed => {
    const pages: MatrixPagesBridge = {
      open: vi.fn(async () => ({ viewId: 'runtime-page' })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    const state: MatrixSnapshot = {
      ...controlsState,
      atumModel: managed,
      rooms: [{ ...controlsState.rooms[0]!, agentPrincipal: 'agent-atum' }],
      agents: [
        {
          principal: 'agent-atum',
          userId: '@atum:test',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: managed
        }
      ]
    }

    fixture(async () => state, 'en', pages)
    fireEvent.click(await screen.findByRole('button', { name: managed ? 'Model: GPT-6 Luna' : 'Model' }))
    const modelCard = within(await screen.findByRole('dialog', { name: 'Model' }))
    fireEvent.click(modelCard.getByRole('button', { name: CONNECTIONS }))
    await waitFor(() => expect(settingsSheet().hidden).toBe(false))
    expect(
      settingsSheet().querySelector('[data-matrix-settings-pane="connections"]')?.getAttribute('aria-current')
    ).toBe('page')
    expect(settingsSheet().querySelector('[data-matrix-settings-section="subscriptions"]')).toBeTruthy()
    expect(settingsSheet().querySelector('[data-matrix-settings-destination="account"]')).toBeNull()
    expect(pages.open).not.toHaveBeenCalled()
    // A detour from the chat, not a Workplace: the rail keeps Home, and back is the chat.
    const rail = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(rail).queryByRole('button', { name: 'Team space' })).toBeNull()
    expect(within(rail).getByRole('button', { name: 'Chats' }).getAttribute('aria-current')).toBe('page')
    expect(screen.queryByRole('button', { name: 'Back to Team space' })).toBeNull()
    fireEvent.keyDown(window.document, { key: 'Escape' })
    expect(settingsSheet().hidden).toBe(true)
    expect(window.document.querySelector('[data-matrix-workplace]')).toBeNull()
    expect(screen.getByRole('textbox', { name: COMPOSER })).toBeTruthy()
  })

  // A cloud agent cannot open this Mac's agent-specific Connections page, but the account-wide
  // subscription entry remains useful and opens Settings instead.
  it('offers account subscriptions, not agent Connections, for an agent that answers in the cloud', async () => {
    const pages: MatrixPagesBridge = {
      open: vi.fn(async () => ({ viewId: 'runtime-page' })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    const state: MatrixSnapshot = {
      ...controlsState,
      atumModel: true,
      rooms: [{ ...controlsState.rooms[0]!, agentPrincipal: 'agent-atum' }],
      agents: [
        {
          principal: 'agent-atum',
          userId: '@atum:test',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true,
          answering: 'cloud'
        }
      ]
    }

    fixture(async () => state, 'en', pages)
    // No offer was read and nothing else names this cloud agent's model: the chip says the neutral
    // "Atum", never the everyday model as a guess (r2 P2).
    fireEvent.click(await screen.findByRole('button', { name: 'Model: Atum' }))
    const card = await screen.findByRole('dialog', { name: 'Model' })
    // The everyday row is current; GPT-6.1 Sol waits for R3.
    const rows = Array.from(card.querySelectorAll<HTMLButtonElement>('[data-matrix-model-route]'))
    expect(rows.map(row => row.getAttribute('aria-current'))).toEqual(['true', null])
    // A row the server does not offer yet is aria-disabled (focusable, never chosen).
    expect(rows[1].querySelector('[role="option"]')?.getAttribute('aria-disabled')).toBe('true')
    expect(rows[1].textContent).toMatch(/Coming soon/)
    const subscription = within(card).getByRole('button', { name: CONNECTIONS })
    fireEvent.click(subscription)
    await waitFor(() => expect(settingsSheet().hidden).toBe(false))
    expect(
      settingsSheet().querySelector('[data-matrix-settings-pane="connections"]')?.getAttribute('aria-current')
    ).toBe('page')
    expect(settingsSheet().querySelector('[data-matrix-settings-section="subscriptions"]')).toBeTruthy()
    expect(pages.open).not.toHaveBeenCalled()
  })

  // Reliability plan R5: the roster's `answering` stayed 'cloud' for an agent whose cloud is off and
  // Preserve user-visible identity, state and recovery behavior across connection changes.
  it.each(['answering', 'standby'] as const)(
    'offers Connections in the chat of a cloud-route agent the saved policy keeps on this Mac (%s)',
    async macRole => {
      const pages: MatrixPagesBridge = {
        open: vi.fn(async () => ({ viewId: 'runtime-page' })),
        setBounds: vi.fn(async () => ({ ok: true as const })),
        setVisibility: vi.fn(async () => ({ ok: true as const })),
        focus: vi.fn(async () => ({ ok: true as const })),
        close: vi.fn(async () => ({ ok: true as const })),
        onState: vi.fn(() => vi.fn())
      }

      const state: MatrixSnapshot = {
        ...controlsState,
        atumModel: true,
        rooms: [{ ...controlsState.rooms[0]!, agentPrincipal: 'agent-atum' }],
        agents: [
          {
            principal: 'agent-atum',
            userId: '@atum:test',
            name: 'Atum',
            isDefault: true,
            ready: true,
            hermes: 'ready',
            atumModel: true,
            answering: 'cloud',
            macRole
          }
        ]
      }

      fixture(async () => state, 'en', pages)
      // An answering Mac names its own model. A standby Mac is inert under cloud-only, so the cloud
      // answers, and with no offer read the chip says the neutral "Atum", never a guess (r2 P2).
      fireEvent.click(await screen.findByRole('button', { name: macRole === 'answering' ? 'Model: GPT-6 Luna' : 'Model: Atum' }))
      const card = await screen.findByRole('dialog', { name: 'Model' })
      expect(within(card).getByRole('button', { name: CONNECTIONS })).toBeTruthy()
    }
  )

  // 0.20.18 owner report: showing both the cloud and Mac choices made two rows look selected while
  // the composer named only the real answering home. The picker now shows that one home's catalog.
  it('shows and changes only the model a cloud agent uses while this Mac is its answering home', async () => {
    const chatgptRoute = matrixModelRouteId('openai-codex', 'gpt-5.6-luna')
    const gpt6Route = matrixModelRouteId('openai-codex', 'gpt-6-luna')

    const catalog: MatrixModelCatalog = {
      destination: 'this_mac',
      agentName: 'Alfred',
      current: chatgptRoute,
      unavailable: 0,
      routes: [
        {
          id: chatgptRoute,
          provider: 'openai-codex',
          model: 'gpt-5.6-luna',
          name: 'gpt-5.6-luna',
          providerLabel: 'ChatGPT',
          accountLabel: 'ChatGPT Plan',
          connection: 'plan',
          target: 'agent_default',
          destination: 'this_mac',
          efforts: [],
          current: true,
          ready: true
        },
        {
          id: gpt6Route,
          provider: 'openai-codex',
          model: 'gpt-6-luna',
          name: 'gpt-6-luna',
          providerLabel: 'ChatGPT',
          accountLabel: 'ChatGPT Plan',
          connection: 'plan',
          target: 'agent_default',
          destination: 'this_mac',
          efforts: [],
          current: false,
          ready: true
        }
      ],
      accounts: [
        {
          id: 'openai-codex',
          providerLabel: 'ChatGPT',
          accountLabel: 'ChatGPT Plan',
          connection: 'plan',
          ready: true,
          models: 2
        }
      ]
    }

    const modelCatalog = vi.fn(async () => catalog)

    const selectModelRoute = vi.fn(async (_roomId: string, routeId: string) => ({
      status: 'applied' as const,
      current: routeId
    }))

    const state: MatrixSnapshot = {
      ...controlsState,
      atumModel: true,
      localModel: { provider: 'openai-codex', model: 'gpt-5.6-luna' },
      rooms: [{ ...controlsState.rooms[0]!, agentPrincipal: 'alfred' }],
      agents: [
        {
          principal: 'alfred',
          userId: '@atum:test',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true,
          answering: 'cloud',
          macRole: 'answering',
          localModel: { provider: 'openai-codex', model: 'gpt-5.6-luna' }
        }
      ]
    }

    const { bridge, emit } = fixture()
    bridge.modelCatalog = modelCatalog
    bridge.selectModelRoute = selectModelRoute
    emit(state)
    fireEvent.click(await screen.findByRole('button', { name: 'Model: ChatGPT · GPT-5.6 Luna' }))
    const card = await screen.findByRole('dialog', { name: 'Model' })

    // The picker follows the answering home. This Mac's two ChatGPT routes are the whole list;
    // the cloud's separate Atum choice is edited only in the agent card's per-machine rows.
    await waitFor(() => expect(card.querySelectorAll('[data-matrix-model-route]')).toHaveLength(2))
    expect(card.querySelector('[data-model-picker-provider="openai-codex"] button')?.getAttribute('aria-pressed')).toBe(
      'true'
    )
    expect(card.querySelector('[data-model-picker-provider="atum"] button')).toBeNull()
    expect(card.querySelectorAll('[data-matrix-model-route][aria-current="true"]')).toHaveLength(1)
    expect(card.querySelector('[data-matrix-model-section-header]')).toBeNull()
    expect(card.querySelector('[data-matrix-model-target]')).toBeNull()

    fireEvent.click(card.querySelector<HTMLButtonElement>(`[data-matrix-model-route="${gpt6Route}"] [role="option"]`)!)
    expect(selectModelRoute).toHaveBeenCalledExactlyOnceWith('!assistant:test', gpt6Route, 'agent_default')
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'setModel' }))
    expect(await screen.findByRole('button', { name: 'Model: ChatGPT · GPT-6 Luna' })).toBeTruthy()
  })

  it("opens a Store listing's Skills Hub for its assistant and comes back to the Store's Skills shelf", async () => {
    const pages: MatrixPagesBridge = {
      open: vi.fn(async () => ({ viewId: 'skills-page' })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    const state: MatrixSnapshot = {
      ...controlsState,
      agents: [
        {
          principal: 'agent-atum',
          userId: '@atum:test',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ]
    }

    fixture(async () => state, 'en', pages)
    await screen.findByRole('textbox', { name: COMPOSER })
    act(() => $matrixStoreHubRequest.set(hubSkillRequest(HUB_INSTALL, 'agent-atum')))

    await waitFor(() =>
      expect(pages.open).toHaveBeenCalledWith({
        page: 'skills',
        agentPrincipal: 'agent-atum',
        locale: 'en',
        appearance: expect.any(String),
        hub: HUB_INSTALL.id
      })
    )
    expect($matrixStoreHubRequest.get()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the Store' }))
    await waitFor(() => expect(pages.close).toHaveBeenCalledWith('skills-page'))
    expect($matrixStoreShelfRequest.get()).toBe('skills')
    $matrixStoreShelfRequest.set(null)
  })

  it('keeps warnings in the conversation while healthy listening is one switch in reply settings', async () => {
    const { emit, bridge } = legacyFixture()
    emit({ ...controlsState, hermes: 'invalid' })
    expect(screen.getByText(/Your assistant couldn.t start on this Mac/).closest('details')).toBeNull()
    emit({
      ...controlsState,
      hermesListening: { state: 'listening', roomId: '!assistant:test', expiresAt: Date.now() + 60000, queued: 0 }
    })
    expect(screen.queryByRole('button', { name: 'Stop listening' })).toBeNull()
    expect(window.document.querySelector('[data-matrix-status-stack]')?.textContent).not.toContain(
      matrixActionCopy.en.listening
    )
    openAssistantOptions()
    const reply = within(screen.getByRole('dialog')).getByRole('switch', { name: 'Reply in this conversation' })
    expect(reply.getAttribute('aria-checked')).toBe('true')
    // Healthy listening is the switch itself: no status paragraph, no Stop button beside it.
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Stop listening' })).toBeNull()
    fireEvent.click(reply)
    await waitFor(() => expect(bridge.stopListeningHermes).toHaveBeenCalledExactlyOnceWith('!assistant:test'))
  })

  it('says nothing in the conversation about paused listening; its switch in reply settings stays on', async () => {
    const { emit, bridge } = legacyFixture()
    emit({
      ...controlsState,
      hermesListening: {
        state: 'paused',
        mode: 'continuous',
        roomId: '!assistant:test',
        expiresAt: Date.now() + 60000,
        queued: 0,
        reason: 'overflow'
      }
    })

    const stack = () => window.document.querySelector('[data-matrix-status-stack]')?.textContent ?? ''
    expect(stack()).not.toContain(matrixActionCopy.en.continuousListeningPaused)
    expect(screen.queryByRole('button', { name: 'Resume listening' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Stop listening' })).toBeNull()
    openAssistantOptions()
    const dialog = within(screen.getByRole('dialog'))
    // Paused but on: the switch stays on, with no recovery button beside it; the rare paths
    // wait under Advanced, and cannot start a second watch.
    const reply = dialog.getByRole('switch', { name: 'Reply in this conversation' })
    expect(reply.getAttribute('aria-checked')).toBe('true')
    expect(dialog.queryByRole('button', { name: 'Resume listening' })).toBeNull()
    expect(dialog.queryByText(matrixActionCopy.en.continuousListeningPaused)).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Advanced' }))
    expect((dialog.getByRole('button', { name: 'Only for the next 15 minutes' }) as HTMLButtonElement).disabled).toBe(
      true
    )

    // The person's durable off is the switch.
    fireEvent.click(reply)
    await waitFor(() =>
      expect(bridge.setContinuousListening).toHaveBeenCalledExactlyOnceWith('!assistant:test', false, 'en')
    )
  })

  it('shows nothing for an interrupted automatic request: it recovers by itself', async () => {
    const { emit, bridge } = fixture()
    emit({
      ...controlsState,
      hermesListening: {
        state: 'listening',
        mode: 'continuous',
        roomId: '!assistant:test',
        expiresAt: Date.now() + 60000,
        queued: 0,
        interruptedEventId: '$do-not-display'
      }
    })
    const stack = window.document.querySelector('[data-matrix-status-stack]')?.textContent ?? ''
    expect(stack).not.toContain('interrupted')
    expect(stack).not.toContain('$do-not-display')
    expect(screen.queryByRole('button', { name: 'Resume listening' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Stop listening' })).toBeNull()
    expect(bridge.setContinuousListening).not.toHaveBeenCalled()
    expect(bridge.invokeHermes).not.toHaveBeenCalled()
    expect(bridge.recoverHermes).not.toHaveBeenCalled()
    await act(async () => {})
  })

  it('says a Stop this Mac could not save in reply settings, where the switch presses Stop again', async () => {
    const { emit, bridge } = legacyFixture()
    emit({
      ...controlsState,
      hermesListening: {
        state: 'paused',
        mode: 'continuous',
        roomId: '!assistant:test',
        expiresAt: 0,
        queued: 0,
        reason: 'storage'
      }
    })
    expect(window.document.querySelector('[data-matrix-status-stack]')?.textContent ?? '').not.toMatch(
      /couldn.t save that/
    )
    openAssistantOptions()
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText(matrixActionCopy.en.listeningPausedStorage)).toBeTruthy()
    fireEvent.click(dialog.getByRole('switch', { name: 'Reply in this conversation' }))
    await waitFor(() => expect(bridge.setContinuousListening).toHaveBeenCalledWith('!assistant:test', false, 'en'))
  })

  it.each(['vi', 'en', 'ja', 'zh', 'zh-hant'] as const)(
    'notes in %s reply settings, and only there, that this Mac keeps handing the assistant over',
    async locale => {
      const { emit } = legacyFixture(async () => signedOut, locale)

      const agent = {
        principal: 'default',
        userId: '@atum:test',
        isDefault: true,
        ready: true,
        hermes: 'ready' as const,
        atumModel: true
      }

      const note = matrixChatCopy(locale).replyHandover('Atum')

      emit({ ...controlsState, agents: [agent] })
      openAssistantOptions(locale)
      expect(within(screen.getByRole('dialog')).queryByText(note)).toBeNull()
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

      emit({ ...controlsState, agents: [{ ...agent, answeringTrouble: 'handover' }] })
      expect(screen.queryByText(note)).toBeNull()
      openAssistantOptions(locale)
      expect(within(screen.getByRole('dialog')).getByText(note)).toBeTruthy()
      // A note, never a button.
      expect(
        within(screen.getByRole('dialog'))
          .getAllByRole('button')
          .some(each => each.textContent === note)
      ).toBe(false)
    }
  )

  it.each(['default', 'named'] as const)('never says a %s agent listening outcome in any chat', async kind => {
    const { emit } = fixture()

    const listening = {
      state: 'stopped' as const,
      roomId: '!failed:test',
      expiresAt: 0,
      queued: 0,
      result: 'publication_pending' as const
    }

    for (const roomId of ['!assistant:test', '!failed:test']) {
      emit({
        ...controlsState,
        roomId,
        rooms: [...controlsState.rooms, { ...controlsState.rooms[0]!, id: '!failed:test', name: 'Failed agent room' }],
        hermesListening: kind === 'default' ? listening : undefined,
        agents:
          kind === 'named'
            ? [
                {
                  principal: 'other',
                  userId: '@other:test',
                  name: 'Other agent',
                  isDefault: false,
                  ready: true,
                  hermes: 'ready',
                  atumModel: true,
                  listening
                }
              ]
            : undefined
      })
      expect(screen.queryByText(matrixActionCopy.en.actionPending)).toBeNull()
      expect(screen.queryByText(new RegExp(`${matrixActionCopy.en.listeningStopped} · Failed agent room`))).toBeNull()
    }

    await act(async () => {})
  })

  it.each(['found', 'error'] as const)('retains recovery %s after its message menu closes', async outcome => {
    const { emit, bridge } = fixture()
    let finish!: () => void
    vi.mocked(bridge.recoverHermes).mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          finish = () => (outcome === 'found' ? resolve({ state: 'unknown' }) : reject(new Error('synthetic')))
        })
    )
    emit(controlsState)
    openMessageActions()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Find the answer' }))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await act(async () => finish())

    const notice = await screen.findByText(
      outcome === 'found' ? /No earlier answer found/ : /Couldn.t look for the earlier answer/
    )

    expect(notice.closest('[data-slot="aui_user-message-root"]')).toBeTruthy()
    expect(bridge.recoverHermes).toHaveBeenCalledOnce()
    expect(bridge.invokeHermes).not.toHaveBeenCalled()
  })

  it('does not disguise a former member or a federated namesake as the agent', async () => {
    const { emit } = fixture()
    const message = controlsState.messages[0]!
    const group = { id: '!group:test', name: 'Team', membership: 'join' as const, encrypted: true }
    emit({
      ...controlsState,
      roomId: group.id,
      rooms: [...controlsState.rooms, group],
      messages: [
        { ...message, own: false, sender: '@former:test', body: 'Former member', id: '$former' },
        { ...message, own: false, sender: '@atum:foreign.test', body: 'Unrelated sender', id: '$foreign' }
      ]
    })
    expect(screen.getByText('former')).toBeTruthy()
    expect(screen.getByText('@atum:foreign.test')).toBeTruthy()
    await act(async () => {})
  })

  it('names people by the name the room knows them by, never by a raw address', async () => {
    const { emit } = fixture()
    const message = controlsState.messages[0]!
    const group = { id: '!group:test', name: 'Team', membership: 'join' as const, encrypted: true }
    emit({
      ...controlsState,
      roomId: group.id,
      rooms: [...controlsState.rooms, group],
      members: [
        { userId: '@owner:test', name: 'Owner', membership: 'join', canRemove: false },
        { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false },
        { userId: '@sam:test', name: 'Sam', membership: 'join', canRemove: false },
        // A new person's ID is opaque; the SDK adds it to a name two members share.
        {
          userId: '@user-7b1e0c9d8a7f6e5d4c3b2a1f0e9d8c7b:test',
          name: 'Sam (@user-7b1e0c9d8a7f6e5d4c3b2a1f0e9d8c7b:test)',
          membership: 'join',
          canRemove: false
        },
        { userId: '@atum:foreign.test', name: 'Atum', membership: 'join', canRemove: false }
      ],
      messages: [
        { ...message, own: false, sender: '@linh:test', body: 'From Linh', id: '$linh' },
        {
          ...message,
          own: false,
          sender: '@user-7b1e0c9d8a7f6e5d4c3b2a1f0e9d8c7b:test',
          body: 'From the second Sam',
          id: '$sam'
        },
        { ...message, own: false, sender: '@atum:foreign.test', body: 'From elsewhere', id: '$foreign' }
      ]
    })
    expect(screen.getByText('Linh')).toBeTruthy()
    expect(screen.queryByText('@linh:test')).toBeNull()
    // Two people share a name: with no verified handle, a short mark tells them apart, never the ID.
    expect(screen.getByText('Sam (#7b1e)')).toBeTruthy()
    expect(screen.queryByText(/user-7b1e0c9d/)).toBeNull()
    // Another server's "Atum" keeps its address in view.
    expect(screen.getByText('Atum (@atum:foreign.test)')).toBeTruthy()
    expect(window.document.querySelector('[data-slot="aui_assistant-message-root"] [title^="@"]')).toBeNull()
    await act(async () => {})
  })

  it('keeps document pending state and failure until room controls can safely close', async () => {
    const { emit, bridge } = legacyFixture()
    let reject!: (error: Error) => void

    vi.mocked(bridge.document).mockImplementation(
      () =>
        new Promise<void>((_resolve, fail) => {
          reject = fail
        })
    )

    emit({ ...controlsState, linkedDocument: { name: 'notes.txt', state: 'linked' } })
    openAssistantOptions()
    const dialog = screen.getByRole('dialog')
    expect(screen.getAllByRole('button', { name: 'Remove document' })).toHaveLength(1)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove document' }))
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeTruthy()
    await act(async () => reject(new Error('synthetic')))
    expect(within(dialog).getByText(/Choose a file under 20 MB/)).toBeTruthy()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('clears hidden setup secrets without discarding pending setup or triggering another save', async () => {
    const { emit, bridge } = localRuntimeSettingsFixture()
    let finish!: (value: { state: 'ready' }) => void
    vi.mocked(bridge.configureHermes).mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve
        })
    )
    emit(controlsState)
    openAssistantSetup()
    toggleDetails('Use your own model')
    fireEvent.change(screen.getByLabelText('Service address'), {
      target: { value: 'https://model.test/v1' }
    })
    fireEvent.change(screen.getByLabelText('Model name'), { target: { value: 'test-model' } })
    fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'test-only-key' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    showSettingsPane('general')
    await waitFor(() => expect((screen.getByLabelText(/API key/) as HTMLInputElement).value).toBe(''))
    showSettingsPane('assistant')
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()
    expect(bridge.configureHermes).toHaveBeenCalledOnce()
    await act(async () => finish({ state: 'ready' }))
    expect(screen.getByText(/^Saved\. Your assistant now answers/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'another-test-key' } })
    closeAccountSettings()
    await waitFor(() => expect((screen.getByLabelText(/API key/) as HTMLInputElement).value).toBe(''))
    openAccountSettings()
    emit({ ...controlsState, identity: { userId: '@bob:test', deviceId: 'B' } })
    expect(settingsSheet().hidden).toBe(true)
    expect((screen.getByLabelText('Model name') as HTMLInputElement).value).toBe('')
  })

  it('keeps Retry (run in place) and read-only recovery bound to the original unanswered message', async () => {
    const { emit, bridge } = fixture()
    emit(controlsState)
    openMessageActions()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Retry' }))
    await screen.findByText('Cancelled. Nothing was run.')
    expect(bridge.invokeHermes).toHaveBeenCalledWith('!assistant:test', '$request', 'en')
    openMessageActions()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Find the answer' }))
    await screen.findByText('No earlier answer found. Nothing was run again.')
    expect(bridge.recoverHermes).toHaveBeenCalledWith('!assistant:test', '$request')
    expect(bridge.invokeHermes).toHaveBeenCalledOnce()
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    expect(bridge.command).not.toHaveBeenCalled()
  })

  // REQ-LUNA-RETRY-01: a cloud assistant has no in-place run on this Mac; main refuses one.
  const cloudControls: MatrixSnapshot = {
    ...controlsState,
    rooms: controlsState.rooms.map(each => ({ ...each, agentPrincipal: 'cloud-t' })),
    agents: [
      { principal: 'cloud-t', userId: '@atum:test', ready: true, isDefault: true, atumModel: true, hermes: 'ready', answering: 'cloud' }
    ]
  }

  // REQ-AGENT-INCOGNITO-01 (`atum.chat-memory/1`, Desktop C1b): the header shows a confirmed pause, and a
  // protected send leaves the box only after a fresh single-room read matches (§9.2).
  describe('per-chat memory pause', () => {
    const paused = {
      roomId: '!assistant:test',
      eligible: true,
      capability: { enforced: true },
      state: 'excluded',
      generation: 2,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    } as const

    function chatMemoryFixture(state = cloudControls) {
      const readRoom = vi.fn<NonNullable<MatrixUiBridge['chatMemory']>['readRoom']>(async () => ({ outcome: 'ok', room: paused }))

      const chatMemory: NonNullable<MatrixUiBridge['chatMemory']> = {
        list: vi.fn(async () => ({ outcome: 'ok' as const, revision: 0, rooms: [] })),
        readRoom,
        set: vi.fn(async () => ({ outcome: 'unknown' as const, reason: 'timeout' as const }))
      }

      const f = fixture(async () => state, 'en', undefined, undefined, undefined, undefined, undefined, { chatMemory })

      return { ...f, readRoom }
    }

    const resumed = { ...paused, state: 'included' as const, generation: 3 }
    const pillName = 'Memory paused for this chat. Open details.'

    it('keeps a held draft behind the guard on Enter and drops its override on editing', async () => {
      const { bridge, readRoom } = chatMemoryFixture()
      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      readRoom.mockResolvedValue({ outcome: 'ok', room: resumed })
      const composer = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
      fireEvent.change(composer, { target: { value: 'Hold this' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      const choice = await screen.findByRole('button', { name: 'Send with memory on' })
      fireEvent.keyDown(composer, { key: 'Enter' })
      await act(async () => {})
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
      expect(composer.value).toBe('Hold this')
      fireEvent.change(composer, { target: { value: 'Another draft' } })
      expect(screen.queryByRole('button', { name: 'Send with memory on' })).toBeNull()
      fireEvent.click(choice)
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
    })

    it('uses the parent room authority for a thread reply and clears both badges on a hold', async () => {
      const root = cloudControls.messages[0]!

      const { bridge, readRoom } = chatMemoryFixture({
        ...cloudControls,
        threads: [{
          root,
          replies: [{ ...root, id: '$response', thread: true, threadRootId: root.id, replyTo: root.id, timestamp: 2 }],
          participantIds: [root.sender], replyCount: 1, lastActivityAt: 2, unread: false, highlights: 0, followed: true
        }]
      })

      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      fireEvent.click(window.document.querySelector<HTMLElement>('[data-matrix-thread-summary]')!)
      const panel = await screen.findByRole('complementary', { name: 'Threads' })
      expect(within(panel).getByText('Memory paused')).toBeTruthy()
      readRoom.mockClear()
      readRoom.mockResolvedValue({ outcome: 'ok', room: resumed })
      fireEvent.change(within(panel).getByRole('textbox', { name: THREAD_COMPOSER }), { target: { value: 'Thread words' } })
      fireEvent.click(within(panel).getByRole('button', { name: 'Send' }))
      await within(panel).findByRole('button', { name: 'Send with memory on' })
      expect(readRoom).toHaveBeenCalledExactlyOnceWith(paused.roomId, cloudControls.identity)
      expect(screen.queryByText('Memory paused')).toBeNull()
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
      expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
    })

    it('rejects duplicate submits and a delayed approval after an account switch', async () => {
      const { emit, bridge, readRoom } = chatMemoryFixture()
      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      let release!: () => void
      readRoom.mockClear()
      readRoom.mockImplementationOnce(() => new Promise(resolve => {
        release = () => resolve({ outcome: 'ok', room: paused })
      }))
      const composer = screen.getByRole('textbox', { name: COMPOSER })
      fireEvent.change(composer, { target: { value: 'Stay here' } })
      const send = screen.getByRole('button', { name: 'Send' })
      fireEvent.click(send)
      fireEvent.click(send)
      fireEvent.keyDown(composer, { key: 'Enter' })
      await waitFor(() => expect(readRoom).toHaveBeenCalledOnce())
      emit({ ...cloudControls, identity: { userId: '@other:test', deviceId: 'SECOND' } })
      await act(async () => release())
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
      expect(screen.queryByRole('button', { name: 'Send with memory on' })).toBeNull()
    })

    it('checks a staged file and its caption separately, retaining the caption when memory resumes', async () => {
      const { bridge, readRoom } = chatMemoryFixture()
      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      readRoom.mockClear()
      readRoom.mockResolvedValueOnce({ outcome: 'ok', room: paused }).mockResolvedValue({ outcome: 'ok', room: resumed })
      const file = new File(['notes'], 'notes.txt')
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('notes').buffer })
      fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [file] } })
      const composer = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
      fireEvent.change(composer, { target: { value: 'Caption' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await screen.findByRole('button', { name: 'Send with memory on' })
      expect(readRoom).toHaveBeenCalledTimes(2)
      expect(bridge.command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'attach', name: 'notes.txt' }))
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
      expect(composer.value).toBe('Caption')
    })

    it('limits an unprotected override to one attachment and checks again for the caption', async () => {
      const { bridge, readRoom } = chatMemoryFixture()
      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      readRoom.mockClear()
      readRoom.mockResolvedValue({ outcome: 'ok', room: resumed })
      const file = new File(['notes'], 'notes.txt')
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('notes').buffer })
      fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [file] } })
      const composer = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
      fireEvent.change(composer, { target: { value: 'Caption' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Send with memory on' }))
      await waitFor(() => expect(bridge.command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'attach' })))
      await screen.findByRole('button', { name: 'Send with memory on' })
      expect(readRoom).toHaveBeenCalledTimes(2)
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
      expect(composer.value).toBe('Caption')
    })

    it('abandons a cancelled edit while its fresh read is pending', async () => {
      const { bridge, readRoom } = chatMemoryFixture()
      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      const composer = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
      fireEvent.keyDown(composer, { key: 'ArrowUp' })
      await waitFor(() => expect(composer.value).toBe('Existing request'))
      fireEvent.change(composer, { target: { value: 'Revised' } })
      let release!: () => void
      readRoom.mockImplementationOnce(() => new Promise(resolve => {
        release = () => resolve({ outcome: 'ok', room: paused })
      }))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(release).toBeTypeOf('function'))
      fireEvent.keyDown(composer, { key: 'Escape' })
      await act(async () => release())
      expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'edit' }))
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
    })

    it('does not attach an unrelated draft or its files to a held transcript retry', async () => {
      const { bridge, readRoom } = chatMemoryFixture()
      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      readRoom.mockResolvedValue({ outcome: 'ok', room: resumed })
      const composer = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
      fireEvent.change(composer, { target: { value: 'Draft' } })
      const file = new File(['notes'], 'notes.txt')
      fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [file] } })
      openMessageActions()
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Retry' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Send with memory on' }))
      await waitFor(() => expect(bridge.sendAssistant).toHaveBeenCalledWith(paused.roomId, 'Existing request', 'en', TXN))
      expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'attach' }))
      expect(composer.value).toBe('Draft')
    })

    it('checks Try now on the SDK event without substituting the current draft', async () => {
      const eventId = '~!assistant:test:m1'
      const { bridge, readRoom } = chatMemoryFixture({
        ...cloudControls,
        messages: [{ ...cloudControls.messages[0]!, id: eventId, failed: true }]
      })
      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      readRoom.mockResolvedValue({ outcome: 'ok', room: resumed })
      const composer = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
      fireEvent.change(composer, { target: { value: 'Other words' } })
      fireEvent.click(screen.getByRole('button', { name: 'Try now' }))
      const choice = await screen.findByRole('button', { name: 'Send with memory on' })
      expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'resend' }))
      fireEvent.click(choice)
      await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'resend', roomId: paused.roomId, eventId }))
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
      expect(composer.value).toBe('Other words')
    })

    it('checks the opening message when the room is already showing a pause', async () => {
      const { emit, bridge, readRoom } = chatMemoryFixture()
      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      readRoom.mockClear()
      readRoom.mockResolvedValue({ outcome: 'ok', room: resumed })
      emit({
        ...cloudControls, messages: [], firstRunOpen: true, firstRunMarker: 'unseen', firstRunWelcome: 'open',
        ownProfile: { userId: '@owner:test', displayName: 'Minh', avatarMxc: null }
      })
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))
      await waitFor(() => expect($firstRunGreetingFailed.get().has(paused.roomId)).toBe(true))
      expect(readRoom).toHaveBeenCalledOnce()
      expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
      expect(bridge.sendTurn).not.toHaveBeenCalled()
    })

    it('checks a retried local turn before creating a successor', async () => {
      const { bridge, readRoom } = chatMemoryFixture({
        ...controlsState,
        localTurns: [{
          turnId: '00000000-0000-4000-8000-e79acd97ac88', roomId: paused.roomId, text: 'Do it', createdAt: 5,
          state: 'interrupted', synced: { question: true, answer: false }
        }]
      })
      await screen.findByRole('button', { name: pillName }, LAUNCH_OPENS)
      readRoom.mockResolvedValue({ outcome: 'ok', room: resumed })
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      await screen.findByRole('button', { name: 'Send with memory on' })
      expect(bridge.retryTurn).not.toHaveBeenCalled()
    })

    it('releases a protected send after a fresh check matches', async () => {
      const { bridge, readRoom } = chatMemoryFixture()
      expect(await screen.findByRole('button', { name: 'Memory paused for this chat. Open details.' }, LAUNCH_OPENS)).toBeTruthy()
      const reads = readRoom.mock.calls.length

      fireEvent.change(await screen.findByRole('textbox', { name: COMPOSER }), { target: { value: 'Paused words' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))

      await waitFor(() => expect(bridge.sendAssistant).toHaveBeenCalledWith('!assistant:test', 'Paused words', 'en', TXN))
      expect(readRoom.mock.calls.length).toBe(reads + 1)
    })

    it('holds a protected send once turning off has begun, keeps the words, and sends only when chosen', async () => {
      const { bridge, readRoom } = chatMemoryFixture()
      await screen.findByRole('button', { name: 'Memory paused for this chat. Open details.' }, LAUNCH_OPENS)
      readRoom.mockResolvedValue({ outcome: 'ok', room: { ...paused, state: 'resuming', generation: 3 } })

      const composer = await screen.findByRole('textbox', { name: COMPOSER })
      fireEvent.change(composer, { target: { value: 'Hold this one' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))

      expect(await screen.findByText('Memory is turning back on')).toBeTruthy()
      expect(screen.getByText('Your message wasn’t sent and is still in the composer.')).toBeTruthy()
      expect((screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement).value).toBe('Hold this one')
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
      expect(screen.queryByRole('button', { name: 'Memory paused for this chat. Open details.' })).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Send with memory on' }))
      await waitFor(() => expect(bridge.sendAssistant).toHaveBeenCalledWith('!assistant:test', 'Hold this one', 'en', TXN))
    })
  })

  it("asks a cloud assistant's unanswered message again through the message box, never in place on this Mac", async () => {
    const { emit, bridge } = fixture()
    emit(cloudControls)
    openMessageActions()
    const retry = await screen.findByRole('menuitem', { name: 'Retry' })
    expect(retry.getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(retry)
    await waitFor(() => expect(bridge.sendAssistant).toHaveBeenCalledWith('!assistant:test', 'Existing request', 'en', TXN))
    expect(bridge.invokeHermes).not.toHaveBeenCalled()
  })

  it("never runs a cloud assistant's thread reply in place on this Mac", async () => {
    const { emit, bridge } = fixture()
    const root = controlsState.messages[0]!

    const reply = {
      ...root,
      id: '$thread-reply',
      body: 'One more detail',
      timestamp: 2,
      thread: true as const,
      threadRootId: root.id,
      replyTo: root.id
    }

    emit({
      ...cloudControls,
      threads: [
        {
          root,
          replies: [reply],
          participantIds: ['@owner:test'],
          replyCount: 1,
          lastActivityAt: 2,
          unread: false,
          highlights: 0,
          followed: true
        }
      ]
    })

    const summary = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>(`[data-matrix-thread-summary="${root.id}"]`)
      expect(found).toBeTruthy()

      return found!
    })

    fireEvent.click(summary)

    const panel = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-matrix-thread-panel]')
      expect(found).toBeTruthy()

      return found!
    })

    const trigger = await waitFor(() => {
      const found = panel.querySelector<HTMLElement>('[data-matrix-message-id="$thread-reply"] [data-matrix-message-actions]')
      expect(found).toBeTruthy()

      return found!
    })

    fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(await screen.findByRole('menu')).toBeTruthy()
    const retry = screen.queryByRole('menuitem', { name: 'Retry' })

    if (retry) {
      fireEvent.click(retry)
    }

    expect(bridge.invokeHermes).not.toHaveBeenCalled()
  })

  it("runs a Mac-run second assistant's unanswered message in place on its own readiness", async () => {
    const { emit, bridge } = fixture()

    emit({
      ...controlsState,
      // The default assistant is not ready; the room's own assistant is.
      hermes: 'unavailable',
      roomId: '!second:test',
      rooms: [
        controlsState.rooms[0]!,
        {
          ...assistantFields,
          participants: [
            { userId: '@owner:test', membership: 'join' },
            { userId: '@second:test', membership: 'join' }
          ],
          id: '!second:test',
          name: 'Second',
          membership: 'join',
          encrypted: true,
          assistant: true,
          agentPrincipal: 'second'
        }
      ],
      agents: [
        { principal: 'main', userId: '@atum:test', ready: false, isDefault: true, atumModel: true, hermes: 'unavailable' },
        {
          principal: 'second',
          userId: '@second:test',
          ready: true,
          isDefault: false,
          atumModel: true,
          hermes: 'ready',
          readiness: { phase: 'ready', since: 1 }
        }
      ]
    })

    openMessageActions()
    const retry = await screen.findByRole('menuitem', { name: 'Retry' })
    expect(retry.getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(retry)
    await screen.findByText('Cancelled. Nothing was run.')
    expect(bridge.invokeHermes).toHaveBeenCalledWith('!second:test', '$request', 'en')
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
  })

  it("shows the assistant's notice about a held reply as a quiet line, and the reply still runs in place", async () => {
    const { emit, bridge } = fixture()

    const notice = {
      ...controlsState.messages[0]!,
      id: '$notice',
      sender: '@atum:test',
      own: false,
      body: matrixActionCopy.en.replyQuoteUnreadable,
      replyTo: '$request',
      notice: true,
      timestamp: 2
    }

    emit({ ...controlsState, messages: [...controlsState.messages, notice] })
    const line = await screen.findByText(matrixActionCopy.en.replyQuoteUnreadable)
    expect(line.closest('[data-matrix-notice]')).toBeTruthy()
    // Status, not an answer: no toolbar offers to ask the held reply again without its quote.
    expect(line.closest('[data-matrix-message-id]')!.querySelector('[data-matrix-message-more]')).toBeNull()

    // The held reply is still unanswered: Retry runs it in place, where its quote is read again.
    openMessageActions()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Retry' }))
    await screen.findByText('Cancelled. Nothing was run.')
    expect(bridge.invokeHermes).toHaveBeenCalledWith('!assistant:test', '$request', 'en')
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    expect(bridge.command).not.toHaveBeenCalled()
  })

  it('reports one message from someone else after a short confirmation, without moderation side effects', async () => {
    const { emit, bridge, view } = fixture()

    const message = {
      ...controlsState.messages[0]!,
      id: '$report',
      sender: '@bob:test',
      body: 'Do not send this text as report detail',
      own: false
    }

    emit({ ...controlsState, messages: [message] })
    const trigger = view.container.querySelector<HTMLButtonElement>('[data-matrix-report-message]')
    expect(trigger).toBeTruthy()
    fireEvent.keyDown(trigger!, { key: 'Enter' })
    expect(bridge.command).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Report' }))
    const confirm = screen.getByRole('dialog', { name: 'Report this message?' })
    expect(within(confirm).getByText(/doesn’t include the message text/)).toBeTruthy()
    expect(bridge.command).not.toHaveBeenCalled()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Report' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledExactlyOnceWith({
        kind: 'reportEvent',
        roomId: '!assistant:test',
        eventId: '$report',
        userId: '@bob:test'
      })
    )
    expect(await screen.findByText('Report sent.')).toBeTruthy()
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'ignore' }))
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'ban' }))
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'leave' }))
  })

  it("never offers Report on your own assistant's answers, which carry Copy instead", async () => {
    const { emit, view } = fixture()
    emit({
      ...controlsState,
      messages: [
        controlsState.messages[0]!,
        {
          ...controlsState.messages[0]!,
          id: '$answer',
          sender: '@atum:test',
          own: false,
          body: 'The answer',
          replyTo: '$request'
        }
      ]
    })

    expect(view.container.querySelector('[data-matrix-report-message]')).toBeNull()
    // No row under the answer (owner 11-18): Copy and Retry live in "…" with the rest.
    expect(view.container.querySelector('[data-matrix-answer-actions]')).toBeNull()

    const toolbar = view.container.querySelector<HTMLElement>(
      '[data-matrix-message-id="$answer"] [data-matrix-message-more]'
    )!

    expect(within(toolbar).queryByRole('button', { name: 'Copy' })).toBeNull()
    fireEvent.keyDown(toolbar.querySelector('[data-matrix-answer-menu]')!, { key: 'Enter' })
    expect(screen.getByRole('menuitem', { name: 'Copy' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Retry' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'Report' })).toBeNull()
  })

  it('keeps a failed report in its confirmation, where it can be sent again', async () => {
    const command = vi
      .fn<MatrixUiBridge['command']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(null)

    const { emit, view } = fixture(undefined, 'en', undefined, command)
    emit({
      ...controlsState,
      messages: [{ ...controlsState.messages[0]!, id: '$retry-report', sender: '@bob:test', own: false }]
    })

    fireEvent.keyDown(view.container.querySelector<HTMLButtonElement>('[data-matrix-report-message]')!, {
      key: 'Enter'
    })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Report' }))
    const confirm = screen.getByRole('dialog', { name: 'Report this message?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Report' }))
    await waitFor(() => expect(command).toHaveBeenCalledTimes(1))
    expect(await within(confirm).findByText('That didn’t work. Try again.')).toBeTruthy()
    expect(screen.queryByText('Report sent.')).toBeNull()

    fireEvent.click(within(confirm).getByRole('button', { name: 'Report' }))
    await waitFor(() => expect(command).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Report sent.')).toBeTruthy()
  })

  it.each([
    ['en', 'Report', 'Report this message?', 'Report sent.'],
    ['vi', 'Báo cáo', 'Báo cáo tin nhắn này?', 'Đã gửi báo cáo.'],
    ['ja', '報告', 'このメッセージを報告しますか？', '報告しました。'],
    ['zh', '举报', '举报这条消息？', '已举报。'],
    ['zh-hant', '檢舉', '檢舉這則訊息？', '已檢舉。']
  ] as const)('localizes the report confirmation in %s', async (locale, report, title, sent) => {
    const { emit, view } = fixture(undefined, locale)
    emit({
      ...controlsState,
      messages: [{ ...controlsState.messages[0]!, id: `$report-${locale}`, sender: '@bob:test', own: false }]
    })
    fireEvent.keyDown(view.container.querySelector<HTMLButtonElement>('[data-matrix-report-message]')!, {
      key: 'Enter'
    })
    fireEvent.click(screen.getByRole('menuitem', { name: report }))
    fireEvent.click(within(screen.getByRole('dialog', { name: title })).getByRole('button', { name: report }))
    expect(await screen.findByText(sent)).toBeTruthy()
  })

  it.each([false, true])(
    'preserves pending setup through closing Settings and layout changes (compact=%s)',
    async compact => {
      vi.stubGlobal('innerWidth', compact ? 700 : 1220)
      const { emit, bridge, view } = localRuntimeSettingsFixture()
      let finish!: (value: { state: 'ready' }) => void
      vi.mocked(bridge.configureHermes).mockImplementation(
        () =>
          new Promise(resolve => {
            finish = resolve
          })
      )
      emit(controlsState)
      openAccountSettings()
      showSettingsPane('privacy')
      // Leaving the security pane discards any recovery material it held.
      openAssistantSetup()
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'recoveryDiscard' })
      toggleDetails('Use your own model')
      const model = screen.getByLabelText('Model name') as HTMLInputElement
      const key = screen.getByLabelText(/API key/) as HTMLInputElement
      fireEvent.change(screen.getByLabelText('Service address'), {
        target: { value: 'https://model.test/v1' }
      })
      fireEvent.change(model, { target: { value: 'retained-model' } })
      fireEvent.change(key, { target: { value: 'test-only-key' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      closeAccountSettings()
      expect(key.value).toBe('')
      vi.stubGlobal('innerWidth', compact ? 1220 : 700)
      fireEvent(window, new Event('resize'))
      // ⌘, opens General like the avatar (plan 2026-11-27); the setup kept its state in Advanced.
      openAccountSettings()
      showSettingsPane('advanced')
      expect(screen.getByLabelText('Model name')).toBe(model)
      expect(model.value).toBe('retained-model')
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
      expect(bridge.cancelHermes).toHaveBeenCalledOnce()
      closeAccountSettings()
      await act(async () => finish({ state: 'ready' }))
      openAccountSettings()
      showSettingsPane('advanced')
      expect(screen.getByText(/^Saved\. Your assistant now answers/)).toBeTruthy()
      expect(bridge.configureHermes).toHaveBeenCalledOnce()
      // The account's registration is read each time its pane is shown, not on each render.
      expect(bridge.enrollment).toHaveBeenCalledTimes(3)
      expect(view.container.querySelectorAll('[data-atum-roster]')).toHaveLength(1)
      emit({ ...controlsState, identity: { userId: '@bob:test', deviceId: 'B' } })
      expect((screen.getByLabelText('Model name') as HTMLInputElement).value).toBe('')
      expect(screen.queryByText(/^Saved\. Your assistant now answers/)).toBeNull()
    }
  )

  it('retains pending enrollment and domain cancellation across closing Settings without starting another operation', async () => {
    const { emit, bridge } = fixture()
    let finish!: (value: Awaited<ReturnType<MatrixUiBridge['enrollHermes']>>) => void
    vi.mocked(bridge.enrollHermes).mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve
        })
    )
    emit(controlsState)
    openAssistantSetup()
    toggleDetails('Technical details')
    await screen.findByText('Not connected')
    fireEvent.click(screen.getByRole('button', { name: 'Connect assistant' }))
    closeAccountSettings()
    openAccountSettings()
    showSettingsPane('advanced')
    expect((screen.getByRole('button', { name: 'Connect assistant' }) as HTMLButtonElement).disabled).toBe(true)
    expect(bridge.enrollment).toHaveBeenCalledOnce()
    closeAccountSettings()
    vi.mocked(bridge.enrollment).mockResolvedValue({ state: 'ready', identity: null })
    await act(async () => finish({ state: 'ready', identity: null }))
    openAccountSettings()
    showSettingsPane('advanced')
    expect(screen.getByText('Connected on this Mac')).toBeTruthy()
    expect(bridge.enrollHermes).toHaveBeenCalledOnce()
    expect(bridge.enrollment).toHaveBeenCalledTimes(2)
    let finishRead!: (value: Awaited<ReturnType<MatrixUiBridge['readDomain']>>) => void
    vi.mocked(bridge.readDomain).mockImplementation(
      () =>
        new Promise(resolve => {
          finishRead = resolve
        })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Check your Atum account' }))
    closeAccountSettings()
    openAccountSettings()
    showSettingsPane('advanced')
    fireEvent.click(within(settingsSheet()).getByRole('button', { name: 'Cancel' }))
    expect(bridge.cancelDomain).toHaveBeenCalledOnce()
    await act(async () => finishRead({ issuer: 'https://id.test/', subject: 'owner', principal: 'discarded' }))
    expect(screen.queryByText(/Account ID: discarded/)).toBeNull()
    expect(bridge.readDomain).toHaveBeenCalledOnce()
  })

  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)(
    'distinguishes identical same-second message actions by localized position in %s',
    async locale => {
      const { emit, bridge, view } = fixture(undefined, locale)
      const messages = [controlsState.messages[0], { ...controlsState.messages[0], id: '$second', timestamp: 999 }]
      emit({ ...controlsState, messages })
      const actions = [...view.container.querySelectorAll<HTMLButtonElement>('[data-matrix-message-actions]')]
      expect(actions).toHaveLength(2)
      const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' })

      const positions = {
        en: ['Message 1', 'Message 2'],
        vi: ['Tin nhắn 1', 'Tin nhắn 2'],
        ja: ['メッセージ 1', 'メッセージ 2'],
        zh: ['第 1 条消息', '第 2 条消息'],
        'zh-hant': ['第 1 則訊息', '第 2 則訊息']
      }

      for (const [index, action] of actions.entries()) {
        expect(action.getAttribute('aria-label')).toBe(
          `${
            {
              en: 'Message actions',
              vi: 'Thao tác tin nhắn',
              ja: 'メッセージの操作',
              zh: '消息操作',
              'zh-hant': '訊息操作'
            }[locale]
          } · ${positions[locale][index]} · ${format.format(messages[index].timestamp)}`
        )
      }

      expect(actions[0].getAttribute('aria-label')).not.toBe(actions[1].getAttribute('aria-label'))
      expect(bridge.invokeHermes).not.toHaveBeenCalled()
      await act(async () => {})
    }
  )
  it('clears a previous rejected sign-in notice when the user retries', async () => {
    const { bridge, emit } = fixture()
    vi.mocked(bridge.signIn).mockRejectedValueOnce(new Error('matrix_operation_failed'))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }))
    await screen.findByRole('status')
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    emit({ ...signedOut, state: 'signing_in' })
    await waitFor(() =>
      expect(screen.queryByText('Could not complete the operation. Check the connection and try again.')).toBeNull()
    )
    emit(signedOut)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('Home and background roster updates preserve the foreground human conversation', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const rooms = [
      { ...assistantFields, id: '!assistant:test', name: 'Atum', assistant: true, membership: 'join', encrypted: true },
      { id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true }
    ]

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      rooms,
      roomId: '!human:test'
    }

    emit(state)
    fireEvent.click(await screen.findByRole('button', { name: 'Chats' }))
    emit({ ...state, rooms: rooms.map(room => ({ ...room, favourite: true, lastActiveAt: 1000 })) })
    expect(bridge.command).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    'searches the live roster without navigating or losing the draft (compact=%s)',
    async compact => {
      vi.stubGlobal('innerWidth', compact ? 700 : 1220)

      const state: MatrixSnapshot = {
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'DEVICE' },
        assistant: { userId: '@atum:test', deviceId: 'ATUM' },
        agents: [
          {
            principal: 'default',
            userId: '@atum:test',
            name: 'Điều phối',
            isDefault: true,
            ready: true,
            hermes: 'ready',
            atumModel: true
          }
        ],
        roomId: '!human:test',
        rooms: [
          { ...assistantFields, id: '!assistant:test', name: 'Budget', membership: 'join', encrypted: true },
          {
            id: '!human:test',
            name: 'Bản kê',
            membership: 'join',
            encrypted: true,
            favourite: true,
            unreadNotifications: 3
          },
          { id: '!other:test', name: 'Morgan', membership: 'join', encrypted: true }
        ]
      }

      const { bridge, emit, view } = fixture(async () => state)
      const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLInputElement
      fireEvent.change(composer, { target: { value: 'Keep this draft' } })

      if (compact) {
        fireEvent.click(screen.getByRole('button', { name: 'Show sidebar' }))
      }

      const roster = within(view.container.querySelector<HTMLElement>('[data-atum-roster]')!)
      const query = roster.getByRole('textbox', { name: 'Search everything' }) as HTMLInputElement
      fireEvent.change(query, { target: { value: '  BAN KE ' } })

      expect(roster.getByText('Bản kê')).toBeTruthy()
      expect(roster.getByRole('button', { name: 'Bản kê' })).toBeTruthy()
      expect(roster.getByText('Pinned')).toBeTruthy()
      expect(roster.getByLabelText('Unread notifications: 3')).toBeTruthy()
      expect(roster.queryByRole('button', { name: /^Điều phối$/ })).toBeNull()
      expect(roster.queryByText('Morgan')).toBeNull()
      expect(
        view.container.querySelector('[data-matrix-room="!human:test"] [aria-current]')?.getAttribute('aria-current')
      ).toBe('page')
      expect(composer.value).toBe('Keep this draft')
      expect(bridge.command).not.toHaveBeenCalled()

      // The primary is found by the name it goes by (owner decision D1: it is renameable).
      fireEvent.change(query, { target: { value: 'dieu phoi' } })
      expect(roster.getByRole('button', { name: /^Điều phối$/ })).toBeTruthy()
      // One row for the assistant: its chat is never listed under it.
      expect(roster.queryByText('Budget')).toBeNull()
      expect(composer.value).toBe('Keep this draft')
      expect(bridge.command).not.toHaveBeenCalled()

      // A real subscribed name update participates in the same filter immediately.
      fireEvent.change(query, { target: { value: 'budget revised' } })
      expect(roster.queryByRole('button', { name: /^Điều phối$/ })).toBeNull()
      emit({
        ...state,
        rooms: state.rooms.map(room => (room.id === '!assistant:test' ? { ...room, name: 'Budget revised' } : room))
      })
      expect(roster.getByRole('button', { name: /^Điều phối$/ })).toBeTruthy()
      expect(roster.queryByText('Budget revised')).toBeNull()
      fireEvent.click(roster.getByRole('button', { name: 'Clear search' }))
      expect(query.value).toBe('')
      expect(roster.getByText('Morgan')).toBeTruthy()
      expect(composer.value).toBe('Keep this draft')
      expect(bridge.command).not.toHaveBeenCalled()
    }
  )

  it('groups a directory person from the roster search and starts a direct chat', async () => {
    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [],
      roomId: null
    }

    const search = vi.fn(async () => ({
      ok: true as const,
      value: { limited: false, results: [{ userId: '@user-opaque:test', name: 'Poon Nguyen', handle: 'poon' }] }
    }))

    const command = vi.fn<MatrixUiBridge['command']>(async input => input.kind === 'create' ? '!poon:test' : null)

    const { view } = fixture(async () => state, 'en', undefined, command, undefined, undefined, undefined, {
      people: {
        search,
        privacy: vi.fn(async () => ({ ok: true as const, enabled: true })),
        setPrivacy: vi.fn(async enabled => ({ ok: true as const, enabled }))
      }
    })

    const query = await screen.findByRole('textbox', { name: 'Search everything' })
    const roster = within(query.closest<HTMLElement>('[data-atum-roster]')!)
    fireEvent.change(query, { target: { value: '@poon' } })

    const person = await roster.findByRole('button', { name: 'Poon Nguyen' })
    expect(roster.getByRole('heading', { name: 'People' })).toBeTruthy()
    expect(within(person).getByText('@poon')).toBeTruthy()
    expect(search).toHaveBeenCalledWith({ query: '@poon', limit: 20 })

    fireEvent.click(person)
    await waitFor(() => {
      expect(command).toHaveBeenCalledWith({ kind: 'create', name: '', invite: ['@user-opaque:test'], direct: true })
      expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: '!poon:test' })
    })
  })

  it('groups one plain query across assistant, people and company chats and hides a room after leave', async () => {
    const assistantId = '!assistant:example.test'
    const groupId = '!group:example.test'
    const companyRoomId = '!company:example.test'
    const channelId = '00000000-0000-4000-8000-676a3a34ff0f'

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:example.test', deviceId: 'DEVICE' },
      rooms: [
        { ...assistantFields, id: assistantId, name: 'Assistant chat', encrypted: false, membership: 'join' },
        { id: groupId, name: 'People group', encrypted: false, membership: 'join' },
        { id: companyRoomId, name: 'Company channel', encrypted: false, membership: 'join',
          roomType: MATRIX_COMPANY_CHANNEL_TYPE, companyChannel: { companyId: 'company-a', channelId } }
      ]
    }

    const hit = (roomId: string, eventId: string) => ({
      roomId, eventId, sender: '@sender:example.test', snippet: 'invoice 1042', at: 100
    })

    const command = vi.fn<MatrixUiBridge['command']>(async input => input.kind === 'rosterMessageSearch' ? {
      coverage: { eligibleRooms: input.roomIds.length, searchedRooms: input.roomIds.length, truncated: false },
      results: [hit(assistantId, '$assistant'), hit(groupId, '$group')]
    } : null)

    const companies = {
      ...companyWorkspaceWithChannel(companyRoomId),
      search: vi.fn<NonNullable<MatrixCompanyBridge['search']>>(async input => ({
        ok: true,
        value: {
          schemaVersion: 1, companyId: input.companyId, query: input.query,
          coverage: { eligibleRooms: 1, searchedRooms: 1, truncated: false },
          results: input.tab === 'files' ? [] : [
            { ...hit(companyRoomId, '$company'), channelId, channelName: 'Company channel' }
          ]
        }
      }))
    }

    const { emit } = fixture(async () => state, 'en', undefined, command, undefined, companies)
    const query = await screen.findByRole('textbox', { name: 'Search everything' })
    const roster = within(query.closest<HTMLElement>('[data-atum-roster]')!)

    fireEvent.change(query, { target: { value: 'invoice' } })

    for (const name of ['Assistant chat', 'People group', 'Company channel']) {
      const section = await roster.findByRole('region', { name })
      expect(within(section).getByRole('button', { name: /invoice 1042/ })).toBeTruthy()
    }

    expect(await roster.findByText('Searched 3 chats')).toBeTruthy()
    expect(within(roster.getByRole('region', { name: 'Company channel' })).getByText('Alpha')).toBeTruthy()
    emit({ ...state, rooms: state.rooms.filter(room => room.id !== groupId) })
    expect(roster.queryByRole('region', { name: 'People group' })).toBeNull()
  })

  it.each(['room', 'thread'])('routes a private roster query only to loaded history and rings the exact %s message', async target => {
    const roomId = '!private:example.test'
    const eventId = '$device-match'
    const term = 'device-only-canary'
    const threadRootId = target === 'thread' ? '$thread-root' : undefined
    const duplicate = { ...controlsState.messages[0]!, id: '$duplicate', body: term }
    const match = { ...duplicate, id: eventId }
    const root = { ...duplicate, id: '$thread-root', body: 'Thread root' }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:example.test', deviceId: 'DEVICE' },
      roomId,
      rooms: [{ id: roomId, name: 'Private group', encrypted: true, membership: 'join' }],
      messages: [duplicate, threadRootId ? root : match],
      ...(threadRootId ? { threads: [{
        root, replies: [{ ...match, thread: true, threadRootId }], participantIds: [root.sender], replyCount: 1,
        lastActivityAt: match.timestamp, unread: false, highlights: 0, followed: false
      }] } : {})
    }

    const peopleSearch = vi.fn()
    const companySearch = vi.fn()

    const command = vi.fn<MatrixUiBridge['command']>(async input => input.kind === 'rosterMessageSearch' ? {
      coverage: { eligibleRooms: 1, searchedRooms: 1, loadedMessages: 2, truncated: false, source: 'loaded_history' },
      results: [{ roomId, eventId, sender: '@sender:example.test', snippet: term, at: 100, threadRootId }]
    } : input.kind === 'selectSearchEvent' ? threadRootId ?? null : null)

    const { view } = fixture(async () => state, 'en', undefined, command, undefined,
      { ...companyWorkspaceWithChannel(roomId), search: companySearch }, undefined,
      { people: { search: peopleSearch, privacy: vi.fn(), setPrivacy: vi.fn() } })

    const query = (await screen.findByRole('textbox', { name: 'Search everything' })) as HTMLInputElement
    const roster = within(query.closest<HTMLElement>('[data-atum-roster]')!)

    fireEvent.change(query, { target: { value: 'scheduled plain' } })
    // The scope lives in the filter menu, never as a raw row on the roster (owner 2026-11-29).
    expect(roster.queryByRole('button', { name: 'Private · This device' })).toBeNull()
    expect(roster.queryByText('Plain chats')).toBeNull()
    fireEvent.pointerDown(roster.getByRole('button', { name: 'Filter' }), { button: 0, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Private · This device' }))
    expect(query.value).toBe('')
    fireEvent.change(query, { target: { value: term } })

    const hit = await roster.findByRole('button', { name: new RegExp(term) })

    expect(hit.querySelector('mark')?.textContent).toBe(term)
    expect(roster.getByText(/Loaded history only.*2 messages in 1 of 1 private chats/)).toBeTruthy()
    expect(command).toHaveBeenCalledWith({ kind: 'rosterMessageSearch', scope: 'device', roomIds: [roomId], query: term })
    expect(peopleSearch).not.toHaveBeenCalled()
    expect(companySearch).not.toHaveBeenCalled()

    fireEvent.click(hit)
    await waitFor(() => {
      const row = view.container.querySelector(`[data-matrix-message-id="${eventId}"]`)
      expect(row?.hasAttribute('data-matrix-highlight')).toBe(true)
      expect(Boolean(row?.closest('[data-matrix-thread-transcript]'))).toBe(Boolean(threadRootId))
    })
    expect(view.container.querySelector('[data-matrix-message-id="$duplicate"]')?.hasAttribute('data-matrix-highlight')).toBe(false)
  })

  it('uses a global handle result to find and identify that person’s existing chat', async () => {
    const personId = '@user-opaque:test'

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [{
        id: '!poon:test', name: 'Poon Nguyen', membership: 'join', encrypted: false, direct: true,
        participants: [
          { userId: '@owner:test', membership: 'join' },
          { userId: personId, membership: 'join' }
        ]
      }],
      roomId: null
    }

    const search = vi.fn(async () => ({
      ok: true as const,
      value: { limited: false, results: [{ userId: personId, name: 'Poon Nguyen', handle: 'poon' }] }
    }))

    const { view } = fixture(async () => state, 'en', undefined, undefined, undefined, undefined, undefined, {
      people: {
        search,
        privacy: vi.fn(async () => ({ ok: true as const, enabled: true })),
        setPrivacy: vi.fn(async enabled => ({ ok: true as const, enabled }))
      }
    })

    const query = await screen.findByRole('textbox', { name: 'Search everything' })
    const roster = within(query.closest<HTMLElement>('[data-atum-roster]')!)
    fireEvent.change(query, { target: { value: '@poon' } })

    const chat = await roster.findByRole('button', { name: 'Poon Nguyen' })
    expect(await within(chat).findByText('@poon')).toBeTruthy()
    expect(roster.queryByRole('heading', { name: 'People' })).toBeNull()
    expect(view.container.querySelector('[data-matrix-room="!poon:test"]')).toBeTruthy()
  })

  it('keeps a directory person visible while slower message and file sources finish empty', async () => {
    const room: MatrixRoom = {
      id: '!launch:test',
      name: 'launch',
      membership: 'join',
      encrypted: false,
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [room],
      roomId: null
    }

    const peopleSearch = vi.fn(async () => ({
      ok: true as const,
      value: { limited: false, results: [{ userId: '@user-opaque:test', name: 'Poon Nguyen' }] }
    }))

    let finishCompanySearch = () => {}

    const companyGate = new Promise<void>(resolve => {
      finishCompanySearch = resolve
    })

    const companySearch = vi.fn<NonNullable<MatrixCompanyBridge['search']>>(async input => {
      await companyGate

      return {
        ok: true as const,
        value: {
          schemaVersion: 1 as const,
          companyId: input.companyId,
          query: input.query,
          coverage: { eligibleRooms: 1, searchedRooms: 1, truncated: false },
          results: []
        }
      }
    })

    const companies = { ...companyWorkspaceWithChannel(room.id), search: companySearch }

    fixture(async () => state, 'en', undefined, undefined, undefined, companies, undefined, {
      people: {
        search: peopleSearch,
        privacy: vi.fn(async () => ({ ok: true as const, enabled: true })),
        setPrivacy: vi.fn(async enabled => ({ ok: true as const, enabled }))
      }
    })

    const query = await screen.findByRole('textbox', { name: 'Search everything' })
    const roster = within(query.closest<HTMLElement>('[data-atum-roster]')!)
    fireEvent.change(query, { target: { value: 'Poon' } })

    await waitFor(() => expect(peopleSearch).toHaveBeenCalledOnce())
    expect(await roster.findByRole('button', { name: 'Poon Nguyen' })).toBeTruthy()
    expect(roster.getByRole('status').textContent).toBe('Searching…')

    finishCompanySearch()
    await waitFor(() => expect(companySearch).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(roster.queryByRole('status')).toBeNull())
    expect(roster.getByRole('button', { name: 'Poon Nguyen' })).toBeTruthy()
  })

  it('drops an older people response after the query changes', async () => {
    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [],
      roomId: null
    }

    const replies = new Map<string, (name: string) => void>()

    const search = vi.fn<NonNullable<MatrixUiBridge['people']>['search']>(input =>
      new Promise(resolve => {
        replies.set(input.query, name => resolve({
          ok: true as const,
          value: { limited: false, results: [{ userId: `@${name.toLowerCase()}:test`, name }] }
        }))
      }))

    fixture(async () => state, 'en', undefined, undefined, undefined, undefined, undefined, {
      people: {
        search,
        privacy: vi.fn(async () => ({ ok: true as const, enabled: true })),
        setPrivacy: vi.fn(async enabled => ({ ok: true as const, enabled }))
      }
    })

    const query = await screen.findByRole('textbox', { name: 'Search everything' })
    const roster = within(query.closest<HTMLElement>('[data-atum-roster]')!)

    fireEvent.change(query, { target: { value: 'Poon' } })
    await waitFor(() => expect(search).toHaveBeenCalledWith({ query: 'Poon', limit: 20 }))

    fireEvent.change(query, { target: { value: 'Linh' } })
    await waitFor(() => expect(search).toHaveBeenCalledWith({ query: 'Linh', limit: 20 }))

    replies.get('Linh')?.('Linh Tran')
    expect(await roster.findByRole('button', { name: 'Linh Tran' })).toBeTruthy()
    replies.get('Poon')?.('Poon Nguyen')
    await act(async () => {})

    expect(roster.queryByRole('button', { name: 'Poon Nguyen' })).toBeNull()
    expect(roster.getByRole('button', { name: 'Linh Tran' })).toBeTruthy()
  })

  it('does not re-request an unchanged people query on repeated sync ticks', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [],
      roomId: null
    }

    const search = vi.fn(async () => ({ ok: true as const, value: { limited: false, results: [] } }))

    const { emit } = fixture(async () => state, 'en', undefined, undefined, undefined, undefined, undefined, {
      people: {
        search,
        privacy: vi.fn(async () => ({ ok: true as const, enabled: true })),
        setPrivacy: vi.fn(async enabled => ({ ok: true as const, enabled }))
      }
    })

    const query = await screen.findByRole('textbox', { name: 'Search everything' })

    fireEvent.change(query, { target: { value: 'Poon' } })
    await act(async () => void (await vi.advanceTimersByTimeAsync(251)))
    expect(search).toHaveBeenCalledOnce()

    for (let tick = 0; tick < 5; tick += 1) {
      emit({ ...state, rooms: [], messages: [] })
      await act(async () => void (await vi.advanceTimersByTimeAsync(251)))
    }

    expect(search).toHaveBeenCalledOnce()
  })

  it('resets roster search across account switches and sign-out without restoring another account query', async () => {
    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [
        { id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true },
        { id: '!other:test', name: 'Avery', membership: 'join', encrypted: true }
      ],
      roomId: '!human:test'
    }

    const { bridge, emit } = fixture(async () => state)
    const search = () => screen.getByRole('textbox', { name: 'Search everything' }) as HTMLInputElement
    await screen.findByRole('textbox', { name: 'Search everything' })
    fireEvent.change(search(), { target: { value: 'Morgan' } })
    expect(screen.queryByRole('button', { name: 'Avery' })).toBeNull()

    emit({ ...state, identity: { userId: '@other:test', deviceId: 'OTHER' } })
    expect(search().value).toBe('')
    expect(screen.getByRole('button', { name: 'Avery' })).toBeTruthy()
    fireEvent.change(search(), { target: { value: 'Avery' } })
    emit(state)
    expect(search().value).toBe('')
    expect(screen.getByRole('button', { name: 'Morgan' })).toBeTruthy()
    fireEvent.change(search(), { target: { value: 'Morgan' } })
    emit(signedOut)
    expect(screen.queryByRole('textbox', { name: 'Search everything' })).toBeNull()
    emit(state)
    expect(search().value).toBe('')
    expect(screen.getByRole('button', { name: 'Avery' })).toBeTruthy()
    expect(bridge.command).not.toHaveBeenCalled()
  })

  it('waits for SDK restoration readiness before choosing an assistant on a fresh foreground', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'connecting',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      rooms: [
        {
          ...assistantFields,
          id: '!assistant:test',
          name: 'Atum',
          assistant: true,
          membership: 'join',
          encrypted: true
        }
      ]
    }

    emit(state)
    expect(bridge.command).not.toHaveBeenCalled()
    emit({ ...state, state: 'ready', roomId: '!restored:test' })
    expect(bridge.command).not.toHaveBeenCalled()
  })

  /** A chat row's context menu: Mark as unread, Rename, Pin, Mute, Leave (or Delete). */
  function openChatMenu(name: string) {
    fireEvent.contextMenu(screen.getByRole('button', { name }))
  }

  it("pins from a chat's menu without selecting it, rolls back on failure, and resets across accounts", async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [{ id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true }]
    }

    emit(state)
    let reject!: (error: Error) => void
    vi.mocked(bridge.command).mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail
        })
    )
    await screen.findByRole('button', { name: 'Morgan' })
    openChatMenu('Morgan')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin' }))
    expect(bridge.command).toHaveBeenCalledExactlyOnceWith({
      kind: 'favourite',
      roomId: '!human:test',
      favourite: true
    })
    openChatMenu('Morgan')
    // Shown at once, and not offered again until sync says so.
    expect(screen.getByRole('menuitem', { name: 'Unpin' }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await act(async () => reject(new Error('raw server data')))
    openChatMenu('Morgan')
    expect(screen.getByRole('menuitem', { name: 'Pin' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(await screen.findByText('That didn’t work. Try again.')).toBeTruthy()
    expect(screen.queryByText(/raw server data/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('That didn’t work. Try again.')).toBeNull()
    emit({ ...state, identity: { userId: '@bob:test', deviceId: 'BOB' }, rooms: [] })
    expect(screen.queryByText('Morgan')).toBeNull()
  })

  it.each([true, false])('keeps pin feedback until sync, with bounded recovery when echo=%s', async echo => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const room = { id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [room]
    }

    emit(state)
    await screen.findByRole('button', { name: 'Morgan' })
    vi.useFakeTimers()
    openChatMenu('Morgan')
    await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: 'Pin' })))
    openChatMenu('Morgan')
    expect(screen.getByRole('menuitem', { name: 'Unpin' }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin' }))
    expect(bridge.command).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })

    if (echo) {
      emit({ ...state, rooms: [{ ...room, favourite: true }] })
      openChatMenu('Morgan')
      expect(screen.getByRole('menuitem', { name: 'Unpin' }).getAttribute('aria-disabled')).toBeNull()
    } else {
      await act(async () => vi.advanceTimersByTime(5000))
      openChatMenu('Morgan')
      expect(screen.getByRole('menuitem', { name: 'Pin' }).getAttribute('aria-disabled')).toBeNull()
    }
  })

  it('Home fallback follows visible pin order when there is no assistant or selected conversation', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [
        { id: '!other:test', name: 'Other', membership: 'join', encrypted: true },
        { id: '!pin:test', name: 'Pinned', membership: 'join', encrypted: true, favourite: true }
      ]
    })
    fireEvent.click(screen.getByRole('button', { name: 'Chats' }))
    expect(bridge.command).toHaveBeenCalledExactlyOnceWith({ kind: 'select', roomId: '!pin:test' })
  })

  it('limits new pins without hiding existing cross-client favourites or disabling unpin', async () => {
    const { emit, view, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [
        { id: '!loose:test', name: 'Loose', membership: 'join', encrypted: true },
        ...Array.from({ length: 6 }, (_, index) => ({
          id: `!pin${index}:test`,
          name: `Pinned ${index}`,
          favourite: true,
          membership: 'join',
          encrypted: true
        }))
      ]
    })
    await screen.findByRole('button', { name: 'Loose' })
    openChatMenu('Loose')
    const limited = screen.getByRole('menuitem', { name: 'Pin up to 5 chats' })
    expect(limited.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(limited)
    expect(bridge.command).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    openChatMenu('Pinned 0')
    expect(screen.getByRole('menuitem', { name: 'Unpin' }).getAttribute('aria-disabled')).toBeNull()
    expect(view.container.querySelector('[data-matrix-room]')?.getAttribute('data-matrix-room')).toBe('!pin0:test')
  })
  it('does not shrink a restored signed-in window before the first real snapshot', async () => {
    let resolve!: (value: MatrixSnapshot) => void

    const { bridge } = fixture(
      () =>
        new Promise(done => {
          resolve = done
        })
    )

    expect(bridge.setWindowMode).not.toHaveBeenCalled()
    await act(async () =>
      resolve({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'DEVICE' } })
    )
    await waitFor(() => expect(bridge.setWindowMode).toHaveBeenCalledWith('normal'))
    expect(bridge.setWindowMode).not.toHaveBeenCalledWith('auth')
  })
  it('keeps the account at the rail foot and its face unmarked in every state', async () => {
    const { emit, bridge } = fixture()
    const ready: MatrixSnapshot = { ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } }
    emit(ready)
    const account = await screen.findByRole('button', { name: 'Account: owner' })
    expect(account.closest('[data-atum-destination-rail]')).toBeTruthy()
    expect(account.querySelector('[data-tone]')).toBeNull()
    expect(window.document.querySelector('[data-atum-roster] [data-matrix-rail-account]')).toBeNull()

    emit({ ...ready, state: 'offline' })
    expect(account.querySelector('[data-tone]')).toBeNull()
    fireEvent.pointerDown(account, { button: 0 })
    const menu = await screen.findByRole('menu')
    // The handle repeats the name here, so it is not shown twice.
    expect(within(menu).getByText('owner')).toBeTruthy()
    expect(within(menu).queryByText('@owner')).toBeNull()
    expect(within(menu).getByRole('status').textContent).toBe('Offline · reconnecting')
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Reconnect' }))
    expect(bridge.retry).toHaveBeenCalledOnce()
  })

  it('opens Settings from the account menu and ⌘, and makes the window behind it inert', async () => {
    const { emit } = fixture()
    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } })
    const account = await screen.findByRole('button', { name: 'Account: owner' })
    const shell = window.document.querySelector('[data-matrix-shell-layer]')!
    expect(settingsSheet().hidden).toBe(true)
    expect(settingsSheet().hasAttribute('inert')).toBe(true)
    expect(shell.hasAttribute('inert')).toBe(false)

    fireEvent.pointerDown(account, { button: 0 })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Settings/ }))
    const dialog = screen.getByRole('dialog', { name: 'General' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(shell.hasAttribute('inert')).toBe(true)
    // Focus is on the sheet itself: no row draws a ring until the keyboard moves.
    expect(window.document.activeElement).toBe(dialog)

    fireEvent.keyDown(window.document, { key: 'Escape' })
    expect(settingsSheet().hidden).toBe(true)
    expect(shell.hasAttribute('inert')).toBe(false)
    await waitFor(() => expect(window.document.activeElement).toBe(account))

    openAccountSettings()
    showSettingsPane('general')
    expect(screen.getByRole('dialog', { name: 'General' })).toBeTruthy()
    fireEvent.click(within(settingsSheet()).getByRole('button', { name: 'Close' }))
    expect(settingsSheet().hidden).toBe(true)
  })

  it('keeps one fixed Settings navigation and a pane into named sections of rows', async () => {
    const sourceGates = {
      google: true,
      folders: true,
      messages: true,
      browser: true,
      location: true,
      team_spaces: true
    }

    const agentSources = {
      read: vi.fn(async () => ({
        macs: [],
        gates: sourceGates,
        sources: [
          ['google.mail', 'google'],
          ['google.calendar', 'google'],
          ['google.drive', 'google'],
          ['mac.files', 'folders'],
          ['mac.message-metadata', 'messages'],
          ['mac.browser-history', 'browser'],
          ['mac.location', 'location'],
          ['matrix.owner-rooms', 'team_spaces']
        ].map(([kind, optOutGate]) => ({
          kind,
          optOutGate,
          grantable: true,
          availability: 'available' as const,
          status: 'ready' as const
        }))
      })),
      set: vi.fn()
    }

    const { emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, agentSources)

    const settingsState: MatrixSnapshot = {
      ...controlsState,
      displayPreferences: {
        appearance: { value: 'system', writable: true },
        textSize: { value: 100, writable: true },
        notifications: { value: true, writable: true },
        sound: { value: true, writable: true }
      }
    }

    emit(settingsState)
    await screen.findByRole('button', { name: 'Account: owner' })
    openAccountSettings()
    const nav = within(settingsSheet()).getByRole('navigation', { name: 'Settings' })

    const destinations = [...nav.querySelectorAll('[data-matrix-settings-pane]')].map(row =>
      row.getAttribute('data-matrix-settings-pane')
    )

    // One Settings window (plan 2026-11-27): the full index, App then Screens.
    expect(destinations).toEqual([...SETTINGS_APP_SECTIONS, ...SETTINGS_SCREEN_SECTIONS])
    expect(within(nav).getAllByRole('group')).toHaveLength(2)

    for (const name of ['General', 'Account', 'Connections', 'Devices & Macs', 'Billing & Protons', 'Chat', 'Work', 'Discover']) {
      expect(within(nav).getByRole('button', { name })).toBeTruthy()
    }

    // Main's source controls and account subscriptions share the one Connections section.
    showSettingsPane('connections')
    const knowledge = screen.getByRole('dialog', { name: 'Connections' })
    const sourceControls = await within(knowledge).findByRole('region', { name: 'What Atum can read' })
    expect(
      within(sourceControls)
        .getAllByRole('switch')
        .map(row => row.getAttribute('aria-label'))
    ).toEqual(['Google', 'Mac folders', 'Messages', 'Browser', 'Location', 'Team spaces'])
    expect(within(knowledge).queryByText(/Forget what Atum learned/)).toBeNull()

    // Account-wide: opening another assistant's chat neither re-reads nor resets these switches.
    const reads = agentSources.read.mock.calls.length
    emit({
      ...settingsState,
      roomId: '!alfred:test',
      rooms: [
        ...settingsState.rooms,
        {
          ...assistantFields,
          id: '!alfred:test',
          name: 'Alfred',
          membership: 'join',
          encrypted: true,
          assistant: true,
          agentPrincipal: 'cloud-alfred'
        }
      ]
    })
    await waitFor(() => expect(within(sourceControls).getAllByRole('switch')).toHaveLength(6))
    // At most the composer's one-time Mac sources check (once per account in this window); the
    // switches themselves are not re-read.
    expect(agentSources.read.mock.calls.length - reads).toBeLessThanOrEqual(1)
    expect(within(knowledge).queryByText(/this assistant/i)).toBeNull()

    // Each setting is a row in the section it belongs to, never a loose paragraph.
    showSettingsPane('appearance')
    const appearance = screen.getByRole('dialog', { name: 'Appearance' })
    const display = within(appearance).getByRole('region', { name: 'Look' })
    expect(within(display).getByRole('radiogroup', { name: 'Text size' })).toBeTruthy()
    showSettingsPane('notifications')
    const notifications = within(screen.getByRole('dialog', { name: 'Notifications' })).getByRole('region', { name: 'Notifications' })
    expect(within(notifications).getByRole('switch', { name: 'Notifications' })).toBeTruthy()
    expect(within(notifications).getByRole('switch', { name: 'Sounds' })).toBeTruthy()
  })

  it('opens each screen’s gear on its own section and the avatar on General (plan 2026-11-27)', async () => {
    const { emit } = fixture()
    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } })
    const account = await screen.findByRole('button', { name: 'Account: owner' })

    // The Chat gear: Settings › Screens › Chat, never the last remembered section.
    fireEvent.click(window.document.querySelector<HTMLElement>('[data-atum-roster-settings]')!)
    expect(within(settingsSheet()).getByRole('heading', { name: 'Chat', level: 2 })).toBeTruthy()
    closeAccountSettings()

    // The avatar after a gear: General, with the full index.
    fireEvent.pointerDown(account, { button: 0 })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Settings/ }))
    expect(within(settingsSheet()).getByRole('heading', { name: 'General', level: 2 })).toBeTruthy()
    closeAccountSettings()

    // A gear drawn outside the window (Team Space's) asks by request.
    act(() => requestMatrixSettings('teamSpace'))
    expect(within(settingsSheet()).getByRole('heading', { name: 'Team Space', level: 2 })).toBeTruthy()
    closeAccountSettings()

    // ⌘, opens like the avatar.
    openAccountSettings()
    expect(within(settingsSheet()).getByRole('heading', { name: 'General', level: 2 })).toBeTruthy()
  })

  it('hands Settings › Work to Work’s own page and comes back to the same chat draft (plan slice 4, mockup st-11)', async () => {
    const ready: MatrixWorkProjection = { view: 'ready', protons: 'ok' }
    const listeners = new Set<(projection: MatrixWorkProjection | null) => void>()
    const push = (projection: MatrixWorkProjection) => act(() => listeners.forEach(listener => listener(projection)))

    const work = {
      subscribe: vi.fn((listener: (projection: MatrixWorkProjection | null) => void) => {
        listeners.add(listener)

        return () => void listeners.delete(listener)
      }),
      read: vi.fn(async () => ready),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      getSurfaceMode: vi.fn(async () => null),
      onSurfaceModeChanged: vi.fn(() => () => {}),
      setSurfaceMode: vi.fn(async () => {}),
      openPlanConnect: vi.fn(async () => {}),
      setWork: vi.fn(async () => {}),
      openSettings: vi.fn(async () => {}),
      leaveSettings: vi.fn(async () => true)
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      roomId: '!human:test',
      rooms: [{ id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true, direct: true }]
    }

    fixture(async () => state, 'en', undefined, undefined, undefined, undefined, undefined, {
      work: work as unknown as NonNullable<MatrixUiBridge['work']>
    })

    try {
      const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
      fireEvent.change(composer, { target: { value: 'Keep this draft' } })

      // From the avatar's Settings, over the chat: Screens › Work › one of Work's own pages.
      openAccountSettings()
      showSettingsPane('work')
      fireEvent.click(within(settingsSheet()).getByRole('button', { name: 'Threads & composer' }))
      expect(work.openSettings).toHaveBeenCalledWith('chat', { trip: expect.any(Number) })
      expect(settingsSheet().hidden).toBe(true)
      expect($workActive.get()).toBe(true)

      // The view routed to its page: the Work page offers the way back, once.
      push({ ...ready, settingsRoute: true })
      const back = await screen.findByRole('button', { name: 'Back to Work settings' })
      expect(screen.getAllByRole('button', { name: 'Back to Work settings' })).toHaveLength(1)

      fireEvent.click(back)
      expect(work.leaveSettings).toHaveBeenCalledOnce()
      await waitFor(() => expect(settingsSheet().hidden).toBe(false))
      expect(within(settingsSheet()).getByRole('heading', { name: 'Work', level: 2 })).toBeTruthy()
      expect($workActive.get()).toBe(false)

      // Close returns to the chat Settings was opened over, with the draft as it was left.
      closeAccountSettings()
      const restored = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
      expect(restored.value).toBe('Keep this draft')
      expect(work.openSettings).toHaveBeenCalledOnce()
    } finally {
      act(() => {
        endWorkSettingsTrip()
        resetWorkStoreForTests()
      })
    }
  })

  it('shrinks a call to its mini view on Work, and Return to call comes back to the call’s chat (Sol R1 P1 #2)', async () => {
    const ready: MatrixWorkProjection = { view: 'ready', protons: 'ok' }

    const work = {
      subscribe: vi.fn(() => () => {}),
      read: vi.fn(async () => ready),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      getSurfaceMode: vi.fn(async () => null),
      onSurfaceModeChanged: vi.fn(() => () => {}),
      setSurfaceMode: vi.fn(async () => {}),
      openPlanConnect: vi.fn(async () => {}),
      setWork: vi.fn(async () => {}),
      openSettings: vi.fn(async () => {}),
      leaveSettings: vi.fn(async () => true)
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      roomId: '!human:test',
      rooms: [{ id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true, direct: true }]
    }

    fixtureCalls = fakeCallSource({
      rooms: { '!human:test': eligibleRoom },
      call: activeCall({ roomId: '!human:test', roomName: 'Morgan' })
    }).source

    const layer = (name: string) => document.querySelector(`[data-call-layer="${name}"]`)

    try {
      fixture(async () => state, 'en', undefined, undefined, undefined, undefined, undefined, {
        work: work as unknown as NonNullable<MatrixUiBridge['work']>
      })

      await screen.findByRole('textbox', { name: COMPOSER })
      await waitFor(() => expect($work.get()).toBeTruthy())
      expect(layer('full')).not.toBeNull()

      // Work keeps the chat's room selected behind it; the call still leaves the screen to Work.
      act(() => setWorkActive(true))
      await waitFor(() => expect(layer('mini')).not.toBeNull())
      expect(layer('full')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Return to call' }))
      await waitFor(() => expect($workActive.get()).toBe(false))
      await waitFor(() => expect(layer('full')).not.toBeNull())
      expect(layer('mini')).toBeNull()
    } finally {
      fixtureCalls = undefined
      act(() => resetWorkStoreForTests())
    }
  })

  it('does not open Settings while signed out', async () => {
    fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    fireEvent.keyDown(window, { key: ',', code: 'Comma', metaKey: true })
    expect(window.document.querySelector('[data-matrix-settings]')).toBeNull()
  })

  it('opens the real human photo editor from Account and retires its scope on sign-out', async () => {
    const { emit, bridge } = fixture()
    bridge.profiles = {
      read: vi.fn(async () => ({ userId: '@owner:test', displayName: 'Owner', avatarMxc: null, avatarUrl: null })),
      open: vi.fn(async () => ({ scope: 'human-editor' })),
      change: vi.fn(),
      close: vi.fn(async () => {}),
      member: vi.fn(async userId => ({ userId, avatarUrl: null }))
    }
    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } })
    await screen.findByRole('button', { name: 'Account: owner' })
    openAccountSettings()
    showSettingsPane('account')
    fireEvent.click(within(settingsSheet()).getByRole('button', { name: 'Edit profile' }))
    const editor = await screen.findByRole('dialog', { name: 'Edit profile' })
    expect(editor.className).toContain('atum-sheet')
    expect(editor.className).toContain('max-w-[520px]')
    expect(settingsSheet().hidden).toBe(true)
    expect(window.document.querySelector('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(true)
    await waitFor(() => expect(bridge.profiles!.read).toHaveBeenCalledWith({ kind: 'human' }))
    fireEvent.keyDown(editor, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit profile' })).toBeNull())
    await waitFor(() =>
      expect(window.document.activeElement).toBe(screen.getByRole('button', { name: 'Account: owner' }))
    )
    openAccountSettings()
    showSettingsPane('account')
    fireEvent.click(within(settingsSheet()).getByRole('button', { name: 'Edit profile' }))
    await screen.findByRole('dialog', { name: 'Edit profile' })
    await waitFor(() => expect(bridge.profiles!.open).toHaveBeenCalledTimes(2))
    emit(signedOut)
    await screen.findByRole('button', { name: 'Continue with Google' })
    await waitFor(() => expect(bridge.profiles!.close).toHaveBeenCalledWith('human-editor'))
    expect(screen.queryByRole('dialog', { name: 'Edit profile' })).toBeNull()
    expect(bridge.createAgent).not.toHaveBeenCalled()
  })

  it('opens the assistant card from the roster on any Mac, and closes it when the assistant leaves', async () => {
    const { emit, bridge } = fixture()
    const principal = '00000000-0000-4000-8000-bd7662a5eeb4'

    const assistants = {
      read: vi.fn(async () => ({
        ok: true as const,
        card: {
          principal,
          displayName: 'Lan',
          isDefault: false,
          soul: '# Lan\n\n## What you do\n\nMeetings.',
          inherited: false,
          skills: [],
          definitionRevision: 2,
          identityRevision: 1
        }
      })),
      save: vi.fn(),
      avatar: vi.fn()
    }

    bridge.assistants = assistants

    const lan: MatrixAgentView = {
      principal,
      userId: '@lan:test',
      name: 'Lan',
      isDefault: false,
      // Not set up yet: the card still opens (it edits the account's record).
      ready: false,
      hermes: 'unavailable',
      atumModel: false
    }

    const ready = { ...controlsState, agents: [lan] }
    emit(ready)
    fireEvent.contextMenu(await screen.findByRole('button', { name: 'Lan' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit assistant… Lan' }))
    await screen.findByRole('dialog', { name: 'Lan info' })
    await waitFor(() => expect(assistants.read).toHaveBeenCalledWith(principal))
    // About shows what it helps with as prose; the raw field opens from Edit (revamp 2026-11-28).
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy()
    expect(window.document.querySelector('[data-assistant-card-about]')).toBeTruthy()
    expect(screen.getByText('Not ready yet')).toBeTruthy()

    emit({ ...ready, agents: [] })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Lan info' })).toBeNull())
    expect(bridge.createAgent).not.toHaveBeenCalled()
  })

  it('confirms signing out from Settings, offering the recovery key first when none is saved', async () => {
    const { bridge, emit } = fixture(async () => ({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      security: { recovery: 'idle', storage: 'absent' }
    }))

    await screen.findByRole('button', { name: 'Account: owner' })
    openAccountSettings()
    showSettingsPane('account')
    fireEvent.click(within(settingsSheet()).getByRole('button', { name: 'Sign out' }))
    const confirm = await screen.findByRole('dialog', { name: 'Sign out of Atum on this Mac?' })
    expect(settingsSheet().hidden).toBe(true)
    expect(bridge.signOut).not.toHaveBeenCalled()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Set up recovery key first' }))
    await waitFor(() => expect(settingsSheet().hidden).toBe(false))
    expect(within(settingsSheet()).getByRole('heading', { name: 'Privacy & security' })).toBeTruthy()
    expect(bridge.signOut).not.toHaveBeenCalled()

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      security: { recovery: 'idle', storage: 'present' }
    })
    closeAccountSettings()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Account: owner' }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))
    const again = await screen.findByRole('dialog', { name: 'Sign out of Atum on this Mac?' })
    expect(within(again).getByText(/You’ll need your recovery key/)).toBeTruthy()
    fireEvent.click(within(again).getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(bridge.signOut).toHaveBeenCalledOnce())
  })

  it('asks to save a key only this Mac keeps before signing out, and shows it in Privacy & Security', async () => {
    const quiet = {
      ...signedOut,
      state: 'ready' as const,
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      security: { recovery: 'idle' as const, storage: 'present' as const, custody: 'device' as const }
    }

    const { bridge, emit } = fixture(async () => quiet)

    const recovery = {
      // A sample, never a real key.
      reveal: vi.fn(async () => 'EsTc Samp leKe yNot ReaL 0000 1111 2222 3333 4444 5555 6666'),
      written: vi.fn(async () => {})
    }

    bridge.recoveryKey = recovery

    fireEvent.pointerDown(await screen.findByRole('button', { name: 'Account: owner' }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))
    const confirm = await screen.findByRole('dialog', { name: 'Sign out of Atum on this Mac?' })
    expect(within(confirm).getByText(/saved only on this Mac/)).toBeTruthy()
    expect(within(confirm).getByRole('button', { name: 'Sign out anyway' })).toBeTruthy()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Save your recovery key first' }))

    // Privacy opens on the key itself, ready to write down.
    await waitFor(() => expect(settingsSheet().hidden).toBe(false))
    expect(within(settingsSheet()).getByRole('heading', { name: 'Privacy & security' })).toBeTruthy()
    const privacy = settingsSheet()
    await waitFor(() => expect(recovery.reveal).toHaveBeenCalledOnce())
    expect(within(privacy).getByText('Saved on this Mac')).toBeTruthy()
    const key = (await within(privacy).findByLabelText('Recovery key')) as HTMLTextAreaElement
    expect(key.value).toMatch(/^EsTc/)
    expect(bridge.signOut).not.toHaveBeenCalled()

    const done = within(privacy).getByRole('button', { name: 'Done' })
    expect(done).toHaveProperty('disabled', true)
    fireEvent.click(within(privacy).getByRole('checkbox', { name: 'I’ve written it down' }))
    fireEvent.click(done)
    await waitFor(() => expect(recovery.written).toHaveBeenCalledOnce())
    await waitFor(() => expect(within(privacy).queryByLabelText('Recovery key')).toBeNull())

    // Written down: signing out asks only the ordinary question.
    emit({ ...quiet, security: { recovery: 'idle', storage: 'present' } })
    closeAccountSettings()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Account: owner' }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))
    const again = await screen.findByRole('dialog', { name: 'Sign out of Atum on this Mac?' })
    expect(within(again).getByText(/You’ll need your recovery key/)).toBeTruthy()
    expect(within(again).queryByRole('button', { name: 'Save your recovery key first' })).toBeNull()
  })

  it('invents no wallet, balance or checkout in the account menu without a provider', async () => {
    const { emit, bridge } = fixture()
    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } })
    const account = await screen.findByRole('button', { name: 'Account: owner' })
    fireEvent.pointerDown(account, { button: 0 })
    const signOut = await screen.findByRole('menuitem', { name: 'Sign out' })
    expect(screen.queryByRole('menuitem', { name: /Proton/ })).toBeNull()
    expect(window.document.querySelector('[data-matrix-balance]')).toBeNull()
    fireEvent.click(signOut)
    // Signing out is confirmed first.
    expect(bridge.signOut).not.toHaveBeenCalled()
    const confirm = await screen.findByRole('dialog', { name: 'Sign out of Atum on this Mac?' })
    // No recovery key confirmed on this account yet: the warning's version of the button.
    fireEvent.click(within(confirm).getByRole('button', { name: 'Sign out anyway' }))
    await waitFor(() => expect(bridge.signOut).toHaveBeenCalledOnce())
    expect(bridge.openTopUp).not.toHaveBeenCalled()
  })

  it('keeps technical identity but no local provider controls when the assistant domain appears', async () => {
    const { emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, {}, true)
    const ready: MatrixSnapshot = { ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } }
    emit(ready)
    await screen.findByRole('button', { name: 'Account: owner' })
    openAccountSettings()
    showSettingsPane('assistant')

    const advanced = () => settingsSheet().querySelector<HTMLElement>('[data-matrix-settings-destination="advanced"]')!
    expect(advanced().textContent).not.toContain('Use your own model')
    emit({ ...ready, domainEnabled: true })
    await waitFor(() => expect(within(advanced()).getByText('Technical details')).toBeTruthy())
    expect(within(advanced()).queryByText('Model')).toBeNull()
    expect(advanced().textContent).not.toContain('Use your own model')
    // No assistant has pages to open here, so there is no dead "For developers" row.
    expect(within(advanced()).queryByRole('heading', { name: 'For developers' })).toBeNull()
    expect(advanced().textContent).not.toMatch(/runs on this Mac|answers with Atum’s AI/iu)
    emit({ ...ready, domainEnabled: true, ownModel: true })
    await waitFor(() => expect(advanced().textContent).not.toMatch(/runs on this Mac|answers with your own model/iu))
  })

  it('moves native pages aside while the account menu or Settings is over them', async () => {
    const pages: MatrixPagesBridge = {
      open: vi.fn(async () => ({ viewId: 'settings-page' })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    const ready: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      agents: [
        {
          principal: 'agent-1',
          userId: '@agent:test',
          name: 'Assistant',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ]
    }

    fixture(
      async () => ({ ...ready, companyWorkspaceEnabled: true }),
      'en',
      pages,
      undefined,
      undefined,
      companyWorkspace()
    )
    await screen.findByRole('button', { name: 'Account: owner' })
    openScheduledPage()
    const last = () => vi.mocked(pages.setVisibility).mock.lastCall?.[0]
    await waitFor(() => expect(last()).toEqual({ viewId: 'settings-page', visible: true, overlayActive: false }))

    openAccountSettings()
    await waitFor(() => expect(last()).toEqual({ viewId: 'settings-page', visible: false, overlayActive: true }))
    closeAccountSettings()
    await waitFor(() => expect(last()).toEqual({ viewId: 'settings-page', visible: true, overlayActive: false }))

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Account: owner' }), { button: 0 })
    await waitFor(() => expect(last()).toEqual({ viewId: 'settings-page', visible: false, overlayActive: true }))
  })

  it('keeps the account on the rail in a compact window, beside the roster drawer', async () => {
    vi.stubGlobal('innerWidth', 700)
    const { emit, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'DEVICE' } })
    const account = await screen.findByRole('button', { name: 'Account: owner' })
    expect(account.closest('[data-atum-destination-rail]')).toBeTruthy()
    fireEvent.pointerDown(account, { button: 0 })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Settings/ }))
    expect(settingsSheet().hidden).toBe(false)
    // The avatar opens General; on a narrow window that is the full index itself.
    expect(within(settingsSheet()).getByRole('heading', { name: 'General' })).toBeTruthy()
    expect(settingsSheet().querySelector('.atum-settings-revamp')?.hasAttribute('data-narrow-detail')).toBe(false)
    expect(within(settingsSheet()).getByRole('button', { name: 'Account' })).toBeTruthy()
    closeAccountSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Show sidebar' }))
    expect(view.container.querySelector('[data-atum-roster]')?.getAttribute('data-atum-drawer')).toBe('true')
    expect(view.container.querySelector('[data-atum-roster]')?.classList.contains('w-(--atum-l-roster)')).toBe(true)
  })

  it('makes a group from the compact roster’s “+” and closes the drawer after success', async () => {
    vi.stubGlobal('innerWidth', 700)
    const { emit, view, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [
        {
          id: '!alice:test',
          name: 'Alice',
          membership: 'join',
          encrypted: true,
          direct: true,
          participants: [
            { userId: '@owner:test', membership: 'join' },
            { userId: '@alice:test', membership: 'join' }
          ]
        }
      ]
    })
    fireEvent.click(screen.getByRole('button', { name: 'Show sidebar' }))
    const trigger = screen.getByRole('button', { name: 'New…' })
    expect(trigger.closest('[data-matrix-settings]')).toBeNull()
    // The "+" is a menu of what Chat can make; New group opens its sheet.
    await chooseFromNewMenu('New group')
    expect(bridge.command).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog', { name: 'New group' })
    fireEvent.change(within(dialog).getByLabelText('Group name'), { target: { value: 'Friends' } })
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Alice' }))
    // Nobody is asked for a Matrix address, but a whole one still works for someone who knows it.
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Search names, or enter an @name' }), {
      target: { value: '@bob:test' }
    })
    // Found on purpose, so ticked straight away.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Find @bob:test on Atum' }))
    expect((within(dialog).getByRole('checkbox', { name: '@bob:test' }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create group' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New group' })).toBeNull())
    expect(vi.mocked(bridge.command).mock.calls.filter(([command]) => command.kind === 'create')).toEqual([
      [{ kind: 'create', name: 'Friends', invite: ['@alice:test', '@bob:test'], direct: false }]
    ])
    expect(view.container.querySelector('[data-atum-roster-drawer]')?.hasAttribute('inert')).toBe(true)
  })

  it('makes a group of your assistants from the “+”, lists it with the chats and opens it again', async () => {
    const policy = {
      policy: { v: 1, agents: {} },
      usage: { v: 1, day: new Date().toISOString().slice(0, 10), turns: 0 }
    }

    const command = vi.fn<MatrixUiBridge['command']>(async input =>
      input.kind === 'create' ? '!planning:test' : input.kind === 'groupPolicy' ? policy : null
    )

    const { emit, view } = fixture(undefined, 'en', undefined, command)
    await screen.findByRole('button', { name: 'Continue with Google' })

    const agents: MatrixAgentView[] = [
      { principal: 'atum', userId: '@atum:test', isDefault: true, ready: true, hermes: 'ready', atumModel: true },
      ...['Bea', 'Cam'].map(name => ({
        principal: name.toLowerCase(),
        userId: `@${name.toLowerCase()}:test`,
        name,
        isDefault: false,
        ready: true,
        hermes: 'ready' as const,
        atumModel: true
      }))
    ]

    const linh = {
      id: '!linh:test',
      name: 'Linh',
      membership: 'join',
      encrypted: true,
      direct: true,
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: '@linh:test', membership: 'join' }
      ]
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      agents,
      roomId: linh.id,
      rooms: [
        { ...assistantFields, id: '!atum:test', name: 'Atum', assistant: true, membership: 'join', encrypted: true },
        linh
      ]
    }

    emit(state)
    await chooseFromNewMenu('New group')
    const dialog = await screen.findByRole('dialog', { name: 'New group' })
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Bea' }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Cam' }))
    fireEvent.change(within(dialog).getByLabelText('Group name'), { target: { value: 'Planning' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create group' }))
    // One create: main tells your assistants apart from people and has each join.
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({
        kind: 'create',
        name: 'Planning',
        invite: ['@bea:test', '@cam:test'],
        direct: false
      })
    )
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New group' })).toBeNull())

    // Matrix selects the new group; the roster lists it with the other conversations.
    const planning = {
      id: '!planning:test',
      name: 'Planning',
      membership: 'join',
      encrypted: true,
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: '@bea:test', membership: 'join' },
        { userId: '@cam:test', membership: 'join' }
      ]
    }

    emit({ ...state, rooms: [...state.rooms, planning], roomId: planning.id, messages: [] })

    const row = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-matrix-room="!planning:test"]')
      expect(found).not.toBeNull()

      return found!
    })

    // Assistants are ordinary group participants: no separate Everyone / assistant routing tabs.
    expect(screen.queryByRole('group', { name: 'Send to' })).toBeNull()

    // Back to another chat, then the group's row opens it again.
    emit({ ...state, rooms: [...state.rooms, planning], roomId: linh.id })
    fireEvent.click(within(row).getByRole('button'))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: planning.id }))
  })

  it('unmounts member management when the selected room or account changes', async () => {
    const { emit, bridge, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [{ id: '!a:test', name: 'Friends', encrypted: true, membership: 'join', canInvite: true }],
      roomId: '!a:test',
      members: []
    }

    emit(state)
    const trigger = screen.getByRole('button', { name: 'Members (0)' })
    expect(trigger.closest('[data-atum-main-header]')).toBeTruthy()
    fireEvent.click(trigger)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add members' }))
    fireEvent.change(
      within(screen.getByRole('dialog', { name: 'Add members' })).getByRole('textbox', {
        name: 'Search names, or enter an @name'
      }),
      { target: { value: '@draft:test' } }
    )
    expect(bridge.command).not.toHaveBeenCalled()
    emit({ ...state, roomId: null })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(view.container.querySelector('[data-matrix-membership]')).toBeNull()
    await waitFor(() => expect($appViewOverlayCount.get()).toBe(0))
    emit(state)
    fireEvent.click(screen.getByRole('button', { name: 'Members (0)' }))
    // The add picker's draft went with the room: it opens empty.
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add members' }))
    expect(
      (
        within(screen.getByRole('dialog', { name: 'Add members' })).getByRole('textbox', {
          name: 'Search names, or enter an @name'
        }) as HTMLInputElement
      ).value
    ).toBe('')
    emit({ ...state, identity: { userId: '@other:test', deviceId: 'DEVICE' } })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect($appViewOverlayCount.get()).toBe(0))
  })

  it('replaces inline invitation controls with header membership after native join sync', async () => {
    const { emit, bridge, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const room = { id: '!invite:test', name: 'Friends', encrypted: true, membership: 'invite' }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [room],
      roomId: room.id
    }

    emit(state)
    fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }))
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'join', roomId: room.id }))
    expect(screen.queryByRole('button', { name: 'Members (0)' })).toBeNull()
    emit({ ...state, rooms: [{ ...room, membership: 'join' }] })
    expect(screen.getByRole('button', { name: 'Members (0)' }).closest('[data-atum-main-header]')).toBeTruthy()
    expect(view.container.querySelector('section[data-matrix-membership]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).toBeNull()
  })

  it('opens the start sheet from Cmd+N in a compact window, and a pick leaves the drawer shut', async () => {
    vi.stubGlobal('innerWidth', 700)
    const { emit, view, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      rooms: [
        { ...assistantFields, id: '!atum:test', name: 'Atum', assistant: true, membership: 'join', encrypted: true },
        {
          id: '!alice:test',
          name: 'Alice',
          membership: 'join',
          encrypted: true,
          direct: true,
          participants: [
            { userId: '@owner:test', membership: 'join' },
            { userId: '@alice:test', membership: 'join' }
          ]
        }
      ]
    })
    const drawer = () => view.container.querySelector<HTMLElement>('[data-atum-roster-drawer]')!
    await waitFor(() => expect(drawer().hasAttribute('inert')).toBe(true))
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', metaKey: true })
    // New message is the roster's own start sheet, the same as its "+", group creation included.
    const start = await screen.findByRole('dialog', { name: 'Start a chat' })
    expect(within(start).getByRole('button', { name: 'New group' })).toBeTruthy()
    fireEvent.click(within(within(start).getByRole('group', { name: 'People' })).getByRole('button', { name: 'Alice' }))
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!alice:test' }))
    await act(async () => {})
    // Going to a chat shuts the drawer; it never opens it over the chat.
    expect(drawer().hasAttribute('inert')).toBe(true)
    expect(screen.queryByRole('dialog')).toBeNull()
    // The same for your assistant, whose one conversation opens through its own path.
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', metaKey: true })
    const again = await screen.findByRole('dialog', { name: 'Start a chat' })
    fireEvent.click(
      within(within(again).getByRole('group', { name: 'Assistants' })).getByRole('button', { name: /^Atum/ })
    )
    await waitFor(() => expect(bridge.connectHermes).toHaveBeenCalledWith('!atum:test'))
    expect(bridge.command).toHaveBeenLastCalledWith({ kind: 'select', roomId: '!atum:test' })
    expect(drawer().hasAttribute('inert')).toBe(true)
  })

  it('assistant navigation closes the compact drawer', async () => {
    vi.stubGlobal('innerWidth', 700)
    const { emit, view, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      roomId: '!current:test',
      rooms: [
        { ...assistantFields, id: '!old:test', name: 'Old', assistant: true, membership: 'join', encrypted: true },
        {
          ...assistantFields,
          id: '!current:test',
          name: 'Current',
          assistant: true,
          membership: 'join',
          encrypted: true
        }
      ]
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Show sidebar' }))
    // The assistant is one row in the drawer; it opens its one conversation.
    await waitFor(() => expect(view.container.querySelector('[data-matrix-agent]')).toBeTruthy())
    expect(view.container.querySelector('[data-matrix-room="!old:test"]')).toBeNull()
    fireEvent.click(
      within(view.container.querySelector<HTMLElement>('[data-matrix-agent]')!).getAllByRole('button')[0]!
    )

    await waitFor(() =>
      expect(view.container.querySelector<HTMLElement>('[data-atum-roster-drawer]')?.style.display).toBe('none')
    )
    expect(view.container.querySelector('[data-atum-roster-drawer]')?.hasAttribute('inert')).toBe(true)
    expect(
      vi.mocked(bridge.command).mock.calls.filter(([command]) => ['create', 'select'].includes(command.kind))
    ).toEqual([[{ kind: 'select', roomId: '!current:test' }]])
  })

  it.each(['direct', 'group'])(
    'requires explicit app targeting in %s and retains publication-only retry without resending',
    async mode => {
      const { emit, bridge } = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })
      const send = vi.fn(async () => ({ eventId: '$app-request', result: { state: 'publication_pending' as const } }))
      const invoke = vi.fn(async () => ({ state: 'published' as const, eventId: '$app-reply' }))
      bridge.apps = { send, invoke, onReturn: () => () => {} } as unknown as MatrixUiBridge['apps']

      const app: AppDescriptor = {
        app: 'river',
        app_id: '00000000-0000-4000-8000-11e594f48195',
        app_version_id: '00000000-0000-4000-8000-e79acd97ac88',
        name: { en: 'River' },
        subtitle: null,
        description: null,
        icon: null,
        accent: null,
        affiliation: null,
        verified: true,
        availability: 'available',
        roster_default: false,
        roster_order: 0,
        supported_modes: ['direct'],
        has_surface: false,
        link: { mode: 'external_account', state: 'linked' }
      }

      const state: MatrixSnapshot = {
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'D' },
        apps: { state: 'ready', apps: [app], connections: {} },
        appParticipants: [{ appId: app.app_id, userId: '@river:test', ready: true }],
        roomId: '!app:test',
        rooms: [
          {
            id: '!app:test',
            name: 'App room',
            membership: 'join',
            encrypted: true,
            ...(mode === 'group'
              ? { roomType: 'io.atum.app_group.v1', appGroup: { owner: '@owner:test', app: '@river:test' } }
              : {}),
            participants: [
              { userId: '@owner:test', membership: 'join' },
              { userId: '@river:test', membership: 'join' },
              ...(mode === 'group' ? [{ userId: '@other:test', membership: 'join' }] : [])
            ]
          }
        ]
      }

      emit(state)
      const composer = await screen.findByRole('textbox', { name: COMPOSER })
      fireEvent.change(composer, { target: { value: 'Ambient hello' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() =>
        expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: '!app:test', body: 'Ambient hello', transactionId: TXN })
      )
      expect(send).not.toHaveBeenCalled()
      fireEvent.click(within(screen.getByRole('group', { name: 'Send to' })).getByRole('button', { name: 'River' }))
      expect(screen.getByText('Saved personal context: off · Agent instructions remain on')).toBeTruthy()
      fireEvent.change(composer, { target: { value: 'Addressed hello' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(send).toHaveBeenCalledWith(app.app_id, '!app:test', 'Addressed hello', 'en'))
      fireEvent.click(await screen.findByRole('button', { name: 'Retry reply delivery' }))
      await waitFor(() => expect(invoke).toHaveBeenCalledWith(app.app_id, '!app:test', '$app-request'))
      expect(send).toHaveBeenCalledOnce()
      // Delivered: the app's reply shows it; the notice is for a screen reader only.
      await waitFor(() =>
        expect(window.document.querySelector('[data-matrix-app-notice="published"]')?.className).toBe('sr-only')
      )
      expect(bridge.sendAssistant).not.toHaveBeenCalled()

      if (mode === 'group') {
        emit({ ...state, identity: { userId: '@other:test', deviceId: 'OTHER' } })
        expect(screen.queryByRole('group', { name: 'Send to' })).toBeNull()
        emit(state)
        fireEvent.click(within(screen.getByRole('group', { name: 'Send to' })).getByRole('button', { name: 'River' }))
      }

      emit({ ...state, appParticipants: [] })
      fireEvent.change(composer, { target: { value: 'Must not silently become ambient' } })
      expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true)
      // A different room with the same app still requires a fresh recipient choice.
      emit({ ...state, roomId: '!other:test', rooms: [{ ...state.rooms[0], id: '!other:test' }] })
      expect(screen.queryByText('Saved personal context: off · Agent instructions remain on')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Retry reply delivery' })).toBeNull()
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), {
        target: { value: 'New room ambient' }
      })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() =>
        expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: '!other:test', body: 'New room ambient', transactionId: TXN })
      )
      expect(send).toHaveBeenCalledOnce()
    }
  )

  it('keeps a staged file out of an app recipient’s send and sends it once the conversation is chosen again', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const send = vi.fn(async () => ({ eventId: '$app-request', result: { state: 'published' as const, eventId: '$app-reply' } }))
    bridge.apps = { send, invoke: vi.fn(), onReturn: () => () => {} } as unknown as MatrixUiBridge['apps']
    vi.mocked(bridge.command).mockImplementation(async input => (input.kind === 'attach' ? '$file' : null))

    const app: AppDescriptor = {
      app: 'river',
      app_id: '00000000-0000-4000-8000-11e594f48195',
      app_version_id: '00000000-0000-4000-8000-e79acd97ac88',
      name: { en: 'River' },
      subtitle: null,
      description: null,
      icon: null,
      accent: null,
      affiliation: null,
      verified: true,
      availability: 'available',
      roster_default: false,
      roster_order: 0,
      supported_modes: ['direct'],
      has_surface: false,
      link: { mode: 'external_account', state: 'linked' }
    }

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'D' },
      apps: { state: 'ready', apps: [app], connections: {} },
      appParticipants: [{ appId: app.app_id, userId: '@river:test', ready: true }],
      roomId: '!app:test',
      rooms: [{
        id: '!app:test',
        name: 'App room',
        membership: 'join',
        encrypted: true,
        roomType: 'io.atum.app_group.v1',
        appGroup: { owner: '@owner:test', app: '@river:test' },
        participants: [
          { userId: '@owner:test', membership: 'join' },
          { userId: '@river:test', membership: 'join' },
          { userId: '@other:test', membership: 'join' }
        ]
      }]
    })

    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    const notes = new File(['notes'], 'notes.txt')
    Object.defineProperty(notes, 'arrayBuffer', { value: async () => new TextEncoder().encode('notes').buffer })
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [notes] } })
    expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(1)

    const recipients = () => within(screen.getByRole('group', { name: 'Send to' }))
    fireEvent.click(recipients().getByRole('button', { name: 'River' }))
    // Addressed to the app: the staged file is out of sight and never posted to the room on the way.
    expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()
    fireEvent.change(composer, { target: { value: 'Addressed hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(send).toHaveBeenCalledWith(app.app_id, '!app:test', 'Addressed hello', 'en'))
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'attach' }))

    // Back to the conversation: the file is still staged and goes as it would have.
    fireEvent.click(recipients().getAllByRole('button')[0]!)
    await waitFor(() => expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'attach', roomId: '!app:test', name: 'notes.txt' }))
    )
    await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull())
    expect(send).toHaveBeenCalledOnce()
  })

  it.each([
    ['meeting', 'joins'],
    ['shared', 'joins'],
    ['meeting', 'addressed'],
    // The room's policy can't be read (an older Mac's store, a failed read): nothing is promised.
    ['meeting', 'unreadable']
  ] as const)(
    'uses the policy-aware composer in %s / %s without changing server addressing',
    async (mode, participation) => {
      const roomId = `!meeting-${mode}-${participation}:test`

      const policy = {
        policy: { v: 1, agents: { '@mochi:test': { mode: participation } } },
        usage: { v: 1, day: new Date().toISOString().slice(0, 10), turns: 12 }
      }

      const command = vi.fn(async (input: { kind: string }) => {
        if (input.kind === 'groupPolicy' && participation === 'unreadable') {
          throw new Error('matrix_group_policy_unreadable')
        }

        return input.kind === 'groupPolicy' ? policy : null
      })

      const { emit } = fixture(undefined, 'en', undefined, command)
      await screen.findByRole('button', { name: 'Continue with Google' })

      const agents = ['Mochi', 'Bailey'].map(name => ({
        principal: name.toLowerCase(),
        userId: `@${name.toLowerCase()}:test`,
        name,
        isDefault: false,
        ready: true,
        hermes: 'ready' as const,
        atumModel: true
      }))

      const state: MatrixSnapshot = {
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'D' },
        agents,
        roomId,
        rooms: [
          {
            id: roomId,
            name: 'Meeting',
            membership: 'join',
            encrypted: true,
            participants: [
              { userId: '@owner:test', membership: 'join' },
              ...agents.map(agent => ({ userId: agent.userId, membership: 'join' as const })),
              ...(mode === 'shared' ? [{ userId: '@foreign:test', membership: 'join' as const }] : [])
            ]
          }
        ]
      }

      emit(state)
      const composer = await screen.findByRole('textbox', { name: COMPOSER })
      // Group delivery is standard chat behavior; assistants are addressed by @mention or reply.
      expect(screen.queryByRole('group', { name: 'Send to' })).toBeNull()

      if (participation === 'unreadable') {
        await waitFor(() => expect(command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'groupPolicy' })))
        expect(screen.queryByText(/up to 2 assistants answer each message/)).toBeNull()
        expect(window.document.querySelector('[data-matrix-group-usage]')).toBeNull()
      }

      fireEvent.change(composer, { target: { value: 'Hello all' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'send', roomId, body: 'Hello all', transactionId: TXN }))
      fireEvent.change(composer, { target: { value: '@Mochi and @Bailey please check' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() =>
        expect(command).toHaveBeenCalledWith({
          kind: 'send',
          roomId,
          body: '@Mochi and @Bailey please check',
          mentions: ['@mochi:test', '@bailey:test'],
          transactionId: TXN
        })
      )
    }
  )

  it('asks your own assistant in a group through a standard mention, without routing tabs', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const bea = {
      principal: 'bea-principal',
      userId: '@bea:test',
      name: 'Bea',
      isDefault: false,
      ready: true,
      hermes: 'ready' as const,
      atumModel: true
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'D' },
      agents: [bea],
      roomId: '!trip:test',
      rooms: [
        {
          id: '!trip:test',
          name: 'Trip',
          membership: 'join',
          encrypted: true,
          participants: [
            { userId: '@owner:test', membership: 'join' },
            { userId: '@bea:test', membership: 'join' },
            { userId: '@linh:test', membership: 'join' }
          ]
        }
      ]
    }

    emit(state)
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    // An ordinary message to the group names nobody: the assistant isn't asked.
    fireEvent.change(composer, { target: { value: 'Hello all' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: '!trip:test', body: 'Hello all', transactionId: TXN })
    )
    expect(screen.queryByRole('group', { name: 'Send to' })).toBeNull()
    fireEvent.change(composer, { target: { value: '@Bea Plan day two' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({
        kind: 'send',
        roomId: '!trip:test',
        body: '@Bea Plan day two',
        mentions: ['@bea:test'],
        transactionId: TXN
      })
    )
    expect(bridge.sendAssistant).not.toHaveBeenCalled()

    // A group of just you and your assistant keeps the same standard composer.
    emit({ ...state, rooms: [{ ...state.rooms[0]!, participants: state.rooms[0]!.participants!.slice(0, 2) }] })
    expect(screen.queryByRole('group', { name: 'Send to' })).toBeNull()
  })

  it('routes assistant composer sends through the idempotent assistant bridge', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      hermes: 'ready',
      roomId: '!assistant:test',
      rooms: [
        {
          ...assistantFields,
          id: '!assistant:test',
          name: 'Atum',
          membership: 'join',
          encrypted: true,
          direct: true,
          assistant: true
        }
      ]
    })

    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Plan the next task' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() =>
      expect(bridge.sendAssistant).toHaveBeenCalledWith('!assistant:test', 'Plan the next task', 'en')
    )
    expect(bridge.command).not.toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'send', roomId: '!assistant:test' })
    )

    // The reply posting is announced to a screen reader, never left as stray text under the box.
    const notice = await waitFor(() => {
      const element = window.document.querySelector('[data-matrix-invocation-notice="published"]')
      expect(element).not.toBeNull()

      return element as HTMLElement
    })

    expect(notice.textContent).toBe('Reply posted.')
    expect(notice.getAttribute('role')).toBe('status')
    expect(notice.className).toBe('sr-only')
  })

  it("puts the words back and says why when a message to the founder can't go yet", async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const refused = vi.mocked(bridge.command)
    refused.mockImplementation(async command => {
      if ((command as { kind?: string }).kind === 'send') {
        throw new Error("Error invoking remote method 'matrix:ui': Error: matrix_founder_unready")
      }

      return null
    })

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      roomId: '!human:test',
      rooms: [{ id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true, direct: true }]
    })

    const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: 'Is there a Windows app?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await screen.findByText("Founder can't receive messages yet. Nothing was sent; try again in a little while.")
    await waitFor(() =>
      expect((screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement).value).toBe(
        'Is there a Windows app?'
      )
    )
    expect(screen.queryByText('That didn’t work. Try again.')).toBeNull()
  })

  it('brings the chat Contact us chose to the front, even from Workplace with the roster folded', async () => {
    // Workplace is on the rail only with a company workspace (fix/rail-no-workplace).
    const { emit } = fixture(undefined, 'en', workplacePages(), undefined, undefined, companyWorkspace())
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      domainEnabled: true,
      companyWorkspaceEnabled: true,
      hermes: 'ready',
      roomId: '!founder:test',
      rooms: [
        {
          ...assistantFields,
          id: '!assistant:test',
          name: 'Atum',
          membership: 'join',
          encrypted: true,
          assistant: true
        },
        { id: '!founder:test', name: 'Founder', membership: 'join', encrypted: true, direct: true }
      ],
      agents: [
        {
          principal: 'agent-1',
          userId: '@atum:test',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ]
    })

    await screen.findByRole('textbox', { name: COMPOSER })
    openScheduledPage()
    await waitFor(() => expect(window.document.querySelector('[data-matrix-workplace-page="scheduled"]')).toBeTruthy())
    expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()

    act(() => requestFounderChat())

    await screen.findByRole('textbox', { name: COMPOSER })
    expect(window.document.querySelector('[data-matrix-workplace-page="scheduled"]')).toBeNull()
  })

  // 0.20: new people chats and groups are plain. They send with no warning; an encrypted one too.
  it.each([false, true])('sends in a people chat (encrypted: %s) with no encryption notice', async encrypted => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      roomId: '!human:test',
      rooms: [{ id: '!human:test', name: 'Linh', membership: 'join', encrypted, direct: true }]
    })
    const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
    expect(screen.queryByText(/only sends messages in encrypted chats/)).toBeNull()
    fireEvent.change(composer, { target: { value: 'Chào Linh' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: '!human:test', body: 'Chào Linh', transactionId: TXN })
    )
  })

  it('sends personal notes as an ordinary DM without asking an agent to answer', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      roomId: '!notes:test',
      rooms: [{
        id: '!notes:test',
        name: 'Spoofable room name',
        membership: 'join',
        encrypted: false,
        roomType: MATRIX_NOTES_SELF_ROOM_TYPE,
        participants: [{ userId: '@owner:test', membership: 'join' }]
      }],
      notesSelf: {
        state: 'ready',
        roomId: '!notes:test',
        duplicates: [],
        quarantinedRoomIds: [],
        retiredRoomIds: [],
        pointerWritable: true
      }
    })

    const composer = (await screen.findByRole('textbox', { name: 'Message You' })) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: 'Remember the launch checklist' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({
      kind: 'send',
      roomId: '!notes:test',
      body: 'Remember the launch checklist',
      transactionId: TXN
    }))
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  it.each(['matrix_operation_failed', 'matrix_identity_review_required'])(
    'preserves the composer draft after strict-policy %s without resending',
    async refusal => {
      const { emit, bridge } = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })
      emit({
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'OWNER' },
        deviceIsolation: { value: 'signed', writable: true },
        roomId: '!human:test',
        rooms: [{ id: '!human:test', name: 'Friend', membership: 'join', encrypted: true, direct: true }]
      })
      const composer = await screen.findByRole('textbox', { name: COMPOSER })
      vi.mocked(bridge.command).mockImplementation(async command => {
        if (command.kind === 'send') {
          throw new Error(refusal)
        }

        return null
      })
      fireEvent.change(composer, { target: { value: 'Keep these words' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() =>
        expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: '!human:test', body: 'Keep these words', transactionId: TXN })
      )
      await waitFor(() => expect((composer as HTMLTextAreaElement).value).toBe('Keep these words'))
      expect(vi.mocked(bridge.command).mock.calls.filter(([command]) => command.kind === 'send')).toHaveLength(1)
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
    }
  )

  it('keeps human and listening assistant sends on Matrix regular-message delivery', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const human = { id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true, direct: true }

    const assistant = {
      ...assistantFields,
      id: '!assistant:test',
      name: 'Atum',
      membership: 'join',
      encrypted: true,
      direct: true,
      assistant: true
    }

    const base: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      rooms: [assistant, human],
      members: [
        { userId: '@owner:test', name: 'Owner', membership: 'join', canRemove: false },
        { userId: '@morgan:test', name: 'Morgan', membership: 'join', canRemove: true }
      ]
    }

    emit({ ...base, roomId: human.id })
    let composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Hi Morgan' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: human.id, body: 'Hi Morgan', transactionId: TXN })
    )
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Connect your assistant here' })).toBeNull()
    expect(screen.queryByRole('button', { name: matrixActionCopy.en.listenHermes })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open a document…' })).toBeNull()
    // A chat with one person has its conversation menu, and no members list to open.
    expect(screen.getByRole('button', { name: 'Conversation options' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Members/ })).toBeNull()

    emit({
      ...base,
      roomId: assistant.id,
      hermesListening: { state: 'listening', roomId: assistant.id, expiresAt: Date.now() + 60_000, queued: 0 }
    })
    composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Listen to this' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: assistant.id, body: 'Listen to this', transactionId: TXN })
    )
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /^Members/ })).toBeNull()
  })

  it('keeps a human selection through sync, and exposes only real assistant navigation', async () => {
    const { emit, bridge, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const assistant = {
      ...assistantFields,
      id: '!assistant:test',
      name: 'Atum',
      membership: 'join',
      encrypted: true,
      assistant: true
    }

    const human = { id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true, direct: true }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      rooms: [assistant, human],
      roomId: human.id
    }

    emit(state)
    await waitFor(() => expect(bridge.command).not.toHaveBeenCalled())
    expect(view.container.querySelector('[data-matrix-rail-account]')).toBeTruthy()

    // No app workspace: the Store is not on the rail at all (never a disabled placeholder), so
    // nothing in the rail can start a command.
    expect(view.container.querySelector('[data-atum-nav-discover]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'The store isn’t available right now' })).toBeNull()
    // Nor do the chats end in a Discover row that leads nowhere (REQ-CHATS-DISCOVER-FOOTER-01).
    expect(view.container.querySelector('[data-atum-roster-discover]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Chats' }))
    expect(bridge.command).not.toHaveBeenCalled()

    // Main clears the selection: Chat goes back to the last conversation, Morgan, not to Atum.
    emit({ ...state, roomId: null })
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: human.id }))
  })

  it.each([{ kind: 'app', appId: 'saved-app' }, { kind: 'discover' }] as const)(
    'selects the Hermes room when a saved %s destination survives while the app workspace is gated off',
    async destination => {
      const { emit, bridge } = fixture()

      const assistant = {
        ...assistantFields,
        id: '!assistant:test',
        name: 'Atum',
        membership: 'join',
        encrypted: true,
        assistant: true
      }

      emit({
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'DEVICE' },
        assistant: { userId: '@atum:test', deviceId: 'ATUM' },
        rooms: [assistant],
        destination
      })

      await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: assistant.id }))
    }
  )

  it('retains an app destination when the app workspace is live instead of selecting Hermes', async () => {
    const { emit, bridge } = fixture()

    const assistant = {
      ...assistantFields,
      id: '!assistant:test',
      name: 'Atum',
      membership: 'join',
      encrypted: true,
      assistant: true
    }

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      rooms: [assistant],
      destination: { kind: 'app', appId: 'saved-app' },
      apps: { state: 'ready', apps: [], connections: {} }
    })

    await act(async () => {})
    expect(bridge.command).not.toHaveBeenCalled()
  })

  it('keeps the Store selected on the rail while an app from it is open, not Home', async () => {
    const { emit } = fixture()

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      destination: { kind: 'app', appId: 'saved-app' },
      apps: { state: 'ready', apps: [], connections: {} }
    })

    // The rail's places: the chats' own Discover row (REQ-CHATS-DISCOVER-FOOTER-01) is not one.
    const rail = () => screen.getByRole('navigation', { name: 'Main navigation' })
    await waitFor(() => expect(within(rail()).getByRole('button', { name: 'Discover' }).getAttribute('aria-current')).toBe('page'))
    expect(within(rail()).getByRole('button', { name: 'Chats' }).getAttribute('aria-current')).toBeNull()
  })

  it('retries a pending assistant room, then uses the one permitted first-contact route', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    vi.mocked(bridge.command).mockResolvedValueOnce('!created:test')
    vi.mocked(bridge.connectHermes).mockRejectedValueOnce(new Error('sync is behind'))
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' }
    })

    const assistant = await screen.findByRole('button', { name: 'Atum' })
    fireEvent.click(assistant)
    await waitFor(() => expect(bridge.connectHermes).toHaveBeenCalledWith('!created:test'))
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      roomId: '!created:test',
      // Partial sync has seen the new room but not the assistant's membership.
      rooms: [{ id: '!created:test', name: 'Pending', membership: 'join', encrypted: true }]
    })
    fireEvent.click(assistant)
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!created:test' }))
    expect(bridge.command).toHaveBeenCalledTimes(2)

    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', metaKey: true })
    const start = await screen.findByRole('dialog', { name: 'Start a chat' })
    fireEvent.click(
      within(within(start).getByRole('group', { name: 'Assistants' })).getByRole('button', { name: /^Atum/ })
    )
    await waitFor(() => expect(bridge.command).toHaveBeenCalledTimes(3))
    expect(bridge.command).toHaveBeenLastCalledWith({
      kind: 'create',
      name: '',
      invite: ['@atum:test'],
      direct: true
    })
  })

  it('retires the pre-sync assistant retry pointer so a left room cannot trap the shortcut', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' }
    }

    emit(state)
    vi.mocked(bridge.command).mockResolvedValueOnce('!created:test')
    vi.mocked(bridge.connectHermes).mockRejectedValueOnce(new Error('sync is behind'))
    fireEvent.click(await screen.findByRole('button', { name: 'Atum' }))
    await waitFor(() => expect(bridge.connectHermes).toHaveBeenCalledWith('!created:test'))
    emit({
      ...state,
      roomId: '!created:test',
      rooms: [
        {
          ...assistantFields,
          id: '!created:test',
          name: 'Previous',
          assistant: true,
          encrypted: true,
          membership: 'leave'
        }
      ]
    })
    vi.mocked(bridge.command).mockClear().mockResolvedValueOnce('!new:test')
    fireEvent.click(screen.getByRole('button', { name: 'Atum' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'create', name: '', invite: ['@atum:test'], direct: true })
    )
    expect(bridge.command).not.toHaveBeenCalledWith({ kind: 'select', roomId: '!created:test' })
  })

  it('blocks direct assistant sending and explicit runs while setup is pending or listening', async () => {
    const { emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const room = {
      ...assistantFields,
      id: '!assistant:test',
      name: 'Atum',
      membership: 'join',
      encrypted: true,
      assistant: true
    }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      roomId: room.id,
      rooms: [room],
      hermes: 'unconfigured',
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      messages: [
        {
          id: '$request',
          sender: '@owner:test',
          body: 'Plan this',
          timestamp: 1,
          own: true,
          encrypted: true,
          decryptionFailed: false,
          pending: false,
          failed: false,
          attachment: false
        }
      ]
    }

    emit(state)
    expect(((await screen.findByRole('button', { name: 'Send' })) as HTMLButtonElement).disabled).toBe(true)
    openMessageActions()
    emit({
      ...state,
      hermes: 'ready',
      hermesListening: { state: 'listening', roomId: room.id, expiresAt: Date.now() + 60_000, queued: 0 }
    })
    // Retry runs an unanswered message in place: not while the room is being listened to.
    expect((await screen.findByRole('menuitem', { name: 'Retry' })).getAttribute('aria-disabled')).toBe('true')
  })

  it.each([undefined, { userId: '@replacement:test', deviceId: 'NEW' }])(
    'keeps former assistant history read-only with absent/replaced enrollment (%s)',
    async assistant => {
      const { emit, bridge } = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })

      const old = {
        ...assistantFields,
        id: '!old:test',
        name: 'Old assistant',
        membership: 'join',
        encrypted: true,
        assistant: true
      }

      const state: MatrixSnapshot = {
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'OWNER' },
        assistant,
        hermes: 'ready',
        rooms: [old],
        roomId: old.id,
        messages: [
          {
            id: '$old',
            sender: '@owner:test',
            body: 'Old request',
            timestamp: 1,
            own: true,
            encrypted: true,
            decryptionFailed: false,
            pending: false,
            failed: false,
            attachment: false
          }
        ]
      }

      emit(state)
      expect(await screen.findByText(/This chat is not connected to your current assistant/)).toBeTruthy()
      expect(screen.getByText('Old request')).toBeTruthy()
      expect(screen.queryByText(/Members \(/)).toBeNull()

      expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true)
      // History only: Copy, never Retry or Edit and resend.
      openMessageActions()
      expect(screen.getByRole('menuitem', { name: 'Copy' })).toBeTruthy()
      expect(screen.queryByRole('menuitem', { name: 'Retry' })).toBeNull()
      expect(screen.queryByRole('menuitem', { name: 'Edit and resend' })).toBeNull()
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
      // And no reply settings for an assistant it is no longer connected to.
      fireEvent.keyDown(screen.getByRole('button', { name: 'Conversation options' }), { key: 'Enter' })
      expect(screen.queryByRole('menuitem', { name: 'Reply settings…' })).toBeNull()
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })

      expect(bridge.command).not.toHaveBeenCalled()
      expect(bridge.sendAssistant).not.toHaveBeenCalled()
      expect(bridge.invokeHermes).not.toHaveBeenCalled()
      expect(bridge.connectHermes).not.toHaveBeenCalled()
      expect(bridge.setContinuousListening).not.toHaveBeenCalled()

      if (assistant) {
        const current = {
          ...old,
          id: '!current:test',
          name: 'Current assistant',
          participants: [assistantFields.participants[0], { userId: assistant.userId, membership: 'invite' }]
        }

        emit({ ...state, rooms: [old, current], roomId: null })
        await waitFor(() =>
          expect(bridge.command).toHaveBeenCalledExactlyOnceWith({ kind: 'select', roomId: current.id })
        )
      }
    }
  )

  it.each([false, true])(
    'keeps accept and decline available on ordinary typed assistant invitations without the private marker (assistant hint: %s)',
    async assistant => {
      const { emit, bridge } = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })

      const room = {
        ...assistantFields,
        id: '!invite:test',
        name: 'Invited',
        membership: 'invite',
        encrypted: true,
        assistant
      }

      emit({
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'OWNER' },
        rooms: [room],
        roomId: room.id
      })
      expect(screen.queryByText(/This chat is not connected to your current assistant/)).toBeNull()
      const accept = await screen.findByRole('button', { name: 'Accept invitation' })
      expect(accept.hasAttribute('disabled')).toBe(false)
      fireEvent.click(screen.getByRole('button', { name: 'Decline invitation' }))
      fireEvent.click(screen.getByRole('button', { name: 'Confirm decline' }))
      await waitFor(() => expect(bridge.command).toHaveBeenCalledExactlyOnceWith({ kind: 'leave', roomId: room.id }))
    }
  )

  it('lets the owner leave retired history without exposing invitation or member-management controls', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const room = {
      ...assistantFields,
      id: '!old:test',
      name: 'Old',
      membership: 'join',
      encrypted: true,
      assistant: true,
      canInvite: true
    }

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      rooms: [room],
      roomId: room.id
    })
    // Assistant conversations are managed by the assistant, not personal chat actions.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Conversation options' }), { key: 'Enter' })
    expect(screen.queryByRole('menuitem', { name: 'Members' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Leave group' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Delete chat' })).toBeNull()
    expect(bridge.command).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /^Members/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Invite' })).toBeNull()
  })

  it('does not reuse a pre-sync creation retry after the enrolled assistant changes', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      assistant: { userId: '@old:test', deviceId: 'OLD' }
    }

    vi.mocked(bridge.command).mockResolvedValueOnce('!old:test').mockResolvedValueOnce('!new:test')
    vi.mocked(bridge.connectHermes).mockRejectedValueOnce(new Error('sync pending'))
    emit(state)
    fireEvent.click(await screen.findByRole('button', { name: 'Atum' }))
    await waitFor(() => expect(bridge.connectHermes).toHaveBeenCalledWith('!old:test'))
    emit({ ...state, assistant: { userId: '@new:test', deviceId: 'NEW' } })
    const current = screen.getByRole('button', { name: 'Atum' })
    await waitFor(() => expect(current.hasAttribute('disabled')).toBe(false))
    fireEvent.click(current)
    await waitFor(() => expect(bridge.command).toHaveBeenCalledTimes(2))
    expect(bridge.command).toHaveBeenLastCalledWith({ kind: 'create', name: '', direct: true, invite: ['@new:test'] })
    await waitFor(() => expect(bridge.connectHermes).toHaveBeenLastCalledWith('!new:test'))
  })

  it("renders the assistant's posted answers as markdown, hides adjacent reply quotes, and retains non-adjacent context", async () => {
    const { emit, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const room = { id: '!assistant:test', name: 'Atum', membership: 'join', encrypted: true, assistant: true }

    const message = (id: string, sender: string, own: boolean, body: string) => ({
      id,
      sender,
      body,
      timestamp: 1,
      own,
      encrypted: true,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false
    })

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      roomId: room.id,
      rooms: [room],
      messages: [
        message('$question', '@owner:test', true, 'Is **this** bold?'),
        { ...message('$answer', '@atum:test', false, 'Here is **the answer**'), replyTo: '$question' },
        { ...message('$unloaded', '@atum:test', false, 'Reply to earlier history'), replyTo: '$not-loaded' }
      ]
    })

    expect((await screen.findByText('the answer')).closest('[data-streamdown="strong"]')).toBeTruthy()
    expect(view.container.textContent).toContain('Is **this** bold?')
    expect(view.container.textContent).not.toContain('@owner:test')
    expect(view.container.textContent).not.toContain('@atum:test')
    expect(view.container.querySelector('[data-slot="aui_user-message-root"]')).toBeTruthy()
    expect(view.container.querySelector('[data-slot="aui_user-bubble-actions"] > div')?.className).toContain(
      'composer-human-message'
    )
    expect(view.container.querySelector('[data-slot="aui_assistant-message-root"]')).toBeTruthy()
    expect(view.container.querySelector('[data-slot="aui_assistant-message-content"]')).toBeTruthy()
    const quotes = view.container.querySelectorAll('[data-matrix-reply-quote]')
    expect(quotes).toHaveLength(1)
    expect(quotes[0].textContent).toBe('Reply')
  })

  it('opens web links in answers in Atum’s own browser (owner 2026-11-27), not the system browser', async () => {
    const { bridge, emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const room = { id: '!assistant:test', name: 'Atum', membership: 'join', encrypted: true, assistant: true }
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      roomId: room.id,
      rooms: [room],
      messages: [
        {
          id: '$answer',
          sender: '@atum:test',
          body: 'See [the guide](https://example.com/guide).',
          timestamp: 1,
          own: false,
          encrypted: true,
          decryptionFailed: false,
          pending: false,
          failed: false,
          attachment: false
        }
      ]
    })

    fireEvent.click(await screen.findByRole('link', { name: /the guide/ }))
    // The workbench opens a browser tab on the page; main's system-browser door is not used.
    expect((await screen.findAllByText('example.com')).length).toBeGreaterThan(0)
    expect(bridge.openLink).not.toHaveBeenCalledWith('https://example.com/guide')
  })

  it('keeps a link that is not a web address as inert words in a message', async () => {
    const { bridge, emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const room = { id: '!assistant:test', name: 'Atum', membership: 'join', encrypted: true, assistant: true }
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      roomId: room.id,
      rooms: [room],
      messages: [
        {
          id: '$answer',
          sender: '@atum:test',
          body: 'Run [this](javascript:alert(document.domain)) or open [that](file:///etc/passwd).',
          timestamp: 1,
          own: false,
          encrypted: true,
          decryptionFailed: false,
          pending: false,
          failed: false,
          attachment: false
        }
      ]
    })

    const words = await screen.findByText('this')
    expect(words.closest('a')).toBeNull()
    expect(screen.getByText('that').closest('a')).toBeNull()
    expect(window.document.querySelector('[data-slot="aui_assistant-message-content"] a')).toBeNull()
    fireEvent.click(words)
    expect(bridge.openLink).not.toHaveBeenCalled()
  })

  it('shows the Atum atom alone before a turn has progress text, then only its answer', async () => {
    const { emit, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const room = { id: '!assistant:test', name: 'Atum', membership: 'join', encrypted: true, assistant: true }
    const typing = () => view.container.querySelector('[data-matrix-agent-typing]')

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      roomId: room.id,
      rooms: [room],
      hermesActivity: {
        roomId: room.id,
        eventId: '$request',
        invocationId: 'invoke-1',
        state: 'running',
        text: 'Preparing reply',
        tools: [{ name: 'Files', state: 'running' }]
      }
    }

    emit(state)
    await waitFor(() => expect(typing()).toBeTruthy())
    // It shares the transcript's scroll owner, where the answer will appear.
    const viewport = view.container.querySelector('[data-slot="aui_thread-viewport"]')!
    expect(viewport.contains(typing())).toBe(true)
    expect(typing()?.getAttribute('aria-label')).toBe('Atum is typing…')
    expect(typing()?.querySelector('[data-matrix-typing-bubble]')).toBeTruthy()
    expect(typing()?.querySelector('[data-atum-atom]')).toBeNull()
    expect(typing()?.querySelector('.atum-avatar')).toBeNull()
    // Roster row shows the compact inline three-dot typing indicator while active.
    expect(
      view.container.querySelector('[data-matrix-roster-conversations] [data-roster-typing]')
    ).toBeTruthy()
    expect(view.container.querySelector('[data-slot="aui_thread-viewport"]')?.textContent).not.toContain('Preparing reply')
    expect(screen.queryByText('Files')).toBeNull()
    emit({
      ...state,
      hermesActivity: { ...state.hermesActivity!, state: 'complete', text: 'Done' },
      messages: [
        {
          id: '$result',
          sender: '@atum:test',
          body: 'Done',
          timestamp: 2,
          own: false,
          encrypted: true,
          decryptionFailed: false,
          pending: false,
          failed: false,
          attachment: false,
          resultFor: '$request'
        }
      ]
    })
    await waitFor(() => expect(typing()).toBeNull())
    expect(screen.getByText('Done')).toBeTruthy()
  })

  it('draws an interim remark as an ordinary agent bubble, never as the answer', async () => {
    const { emit, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const room = {
      ...assistantFields,
      id: '!assistant:test',
      name: 'Atum',
      membership: 'join',
      encrypted: true,
      direct: true,
      assistant: true
    }

    const turnMessage = (id: string, body: string, extra: Record<string, unknown> = {}) => ({
      id,
      sender: '@atum:test',
      body,
      timestamp: 2,
      own: false,
      encrypted: true,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false,
      ...extra
    })

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      agents: [
        {
          principal: 'agent-atum',
          userId: '@atum:test',
          deviceId: 'ATUM',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ],
      roomId: room.id,
      rooms: [room],
      messages: [
        {
          ...turnMessage('$question', 'Find a quiet guesthouse.', { sender: '@owner:test', own: true, timestamp: 1 })
        },
        turnMessage('$interim', 'Để mình xem vài chỗ yên tĩnh quanh hồ nhé.', { interim: true })
      ]
    })

    const interim = await screen.findByText('Để mình xem vài chỗ yên tĩnh quanh hồ nhé.')
    const row = interim.closest<HTMLElement>('[data-matrix-message-id="$interim"]')!
    expect(row.querySelector('.matrix-chat-bubble')).toBeTruthy()
    // An interim remark is not the answer: no toolbar (reply, retry, read aloud) offers itself on it.
    expect(row.querySelector('[data-matrix-message-more]')).toBeNull()
    expect(view.container.querySelector('[data-matrix-agent-typing]')).toBeNull()
  })

  it('puts the one live working line under the typing bubble and drops it when the answer lands', async () => {
    const { emit, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const room = {
      ...assistantFields,
      id: '!assistant:test',
      name: 'Atum',
      membership: 'join',
      encrypted: true,
      direct: true,
      assistant: true
    }

    const turnMessage = (id: string, body: string, extra: Record<string, unknown> = {}) => ({
      id,
      sender: '@atum:test',
      body,
      timestamp: 2,
      own: false,
      encrypted: true,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false,
      ...extra
    })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      agents: [
        {
          principal: 'agent-atum',
          userId: '@atum:test',
          deviceId: 'ATUM',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ],
      roomId: room.id,
      rooms: [room],
      typing: ['@atum:test'],
      hermesActivity: {
        roomId: room.id,
        eventId: '$question',
        invocationId: 'invoke',
        state: 'running',
        text: '',
        tools: []
      },
      messages: [
        turnMessage('$question', 'Find a quiet guesthouse.', { sender: '@owner:test', own: true, timestamp: 1 }),
        turnMessage('$interim', 'Để mình xem vài chỗ yên tĩnh quanh hồ nhé.', { interim: true }),
        turnMessage('$working', 'Đang tìm guesthouse…\n✓ Tìm trên web\n• Kiểm tra phòng trống', {
          notice: true,
          progress: {
            profile: 'atum.agent-turns/1.3',
            scope: 'owner_private',
            phase: 'working',
            kind: 'todo',
            revision: 2
          }
        })
      ]
    }

    emit(state)

    const working = await waitFor(() => {
      const line = view.container.querySelector<HTMLElement>('[data-matrix-progress-line]')
      expect(line).toBeTruthy()

      return line!
    })

    const block = working.closest<HTMLElement>('[data-matrix-agent-working]')!
    const parts = [...block.children]
    // The incoming three-dot typing bubble sits above the optional quiet step line and step list.
    expect(block.hasAttribute('data-matrix-agent-typing')).toBe(true)
    expect(parts[0]!.querySelector('[data-matrix-typing-bubble]')).toBeTruthy()
    expect(block.querySelector('[data-atum-atom]')).toBeNull()
    expect(block.querySelector('.atum-avatar')).toBeNull()
    expect(parts[1]).toBe(working)
    expect(working.textContent).toContain('Đang tìm guesthouse…')
    expect(working.textContent).toContain('Tìm trên web')
    expect(within(working).getByRole('list').children).toHaveLength(2)
    expect(working.querySelector('[data-matrix-steps-list]')).toBeTruthy()
    // The live line is not also a transcript notice of its own.
    expect(view.container.querySelectorAll('[data-matrix-progress-line]')).toHaveLength(1)
    expect(view.container.querySelector('[data-matrix-message-id="$working"]')).toBeNull()

    emit({
      ...state,
      typing: [],
      hermesActivity: undefined,
      messages: [
        ...state.messages,
        turnMessage('$answer', 'Ba chỗ còn phòng nhé.', { replyTo: '$question', resultFor: '$question', timestamp: 3 })
      ]
    })
    await waitFor(() => expect(view.container.querySelector('[data-matrix-progress-line]')).toBeNull())
    expect(view.container.querySelector('[data-matrix-agent-typing]')).toBeNull()
    expect(screen.getByText('Ba chỗ còn phòng nhé.')).toBeTruthy()
    // The interim remark is still an ordinary message of the turn.
    expect(screen.getByText('Để mình xem vài chỗ yên tĩnh quanh hồ nhé.')).toBeTruthy()
  })

  it('never shows an ended or legacy status line, but keeps a real outcome notice', async () => {
    const { emit, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const room = {
      ...assistantFields,
      id: '!assistant:test',
      name: 'Atum',
      membership: 'join',
      encrypted: true,
      direct: true,
      assistant: true
    }

    const turnMessage = (id: string, body: string, extra: Record<string, unknown> = {}) => ({
      id,
      sender: '@atum:test',
      body,
      timestamp: 2,
      own: false,
      encrypted: true,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false,
      ...extra
    })

    const progress = (body: string, phase: 'working' | 'settled') =>
      turnMessage(`$${phase}-${body}`, body, {
        notice: true,
        progress: { profile: 'atum.agent-turns/1.3', scope: 'owner_private', phase, kind: 'todo', revision: 1 }
      })

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      agents: [
        {
          principal: 'agent-atum',
          userId: '@atum:test',
          deviceId: 'ATUM',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ],
      roomId: room.id,
      rooms: [room],
      messages: [
        turnMessage('$q1', 'Old question.', { sender: '@owner:test', own: true, timestamp: 1 }),
        progress('Đang đọc tài liệu…', 'settled'),
        turnMessage('$a1', 'Old answer.', { timestamp: 2, replyTo: '$q1', resultFor: '$q1' }),
        turnMessage('$q2', 'Another question.', { sender: '@owner:test', own: true, timestamp: 3 }),
        turnMessage('$legacy', 'Đã chờ máy Mac của bạn.', { notice: true }),
        turnMessage('$a2', 'Current answer.', { timestamp: 4, replyTo: '$q2', resultFor: '$q2' }),
        turnMessage('$away', 'MacBook mẫu đang tắt hoặc đã khoá.', { notice: true })
      ]
    })

    await screen.findByText('Current answer.')
    expect(screen.queryByText('Đang đọc tài liệu…')).toBeNull()
    expect(screen.queryByText('Đã chờ máy Mac của bạn.')).toBeNull()
    expect(screen.getByText('MacBook mẫu đang tắt hoặc đã khoá.')).toBeTruthy()
    expect(view.container.querySelector('[data-matrix-progress-line]')).toBeNull()
  })

  it('never shows the assistant typing for a run that is not in this chat (launch check, a group)', async () => {
    const { emit, view } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    const room = { id: '!assistant:test', name: 'Atum', membership: 'join', encrypted: true, assistant: true }
    const typing = () => view.container.querySelector('[data-matrix-agent-typing]')

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      roomId: room.id,
      rooms: [room],
      hermes: 'running'
    }

    emit(state)
    await screen.findByRole('textbox', { name: COMPOSER })
    expect(typing()).toBeNull()

    // A run in this chat does show it (the control for the two cases around it).
    emit({
      ...state,
      hermesActivity: { roomId: room.id, eventId: '$r', invocationId: 'r', state: 'running', text: '', tools: [] }
    })
    await waitFor(() => expect(typing()).toBeTruthy())

    emit({
      ...state,
      hermesActivity: { roomId: '!group:test', eventId: '$g', invocationId: 'g', state: 'running', text: '', tools: [] }
    })
    await waitFor(() => expect(typing()).toBeNull())
  })

  it.each(['published', 'unverified'] as const)(
    'finds a %s old result without a configured executor and never calls invoke',
    async state => {
      const { emit, bridge } = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })
      vi.mocked(bridge.recoverHermes).mockResolvedValue({
        state,
        eventId: '$reply',
        body: 'Already completed result'
      })
      emit({
        ...signedOut,
        state: 'ready',
        domainEnabled: true,
        hermes: 'unconfigured',
        identity: { userId: '@alice:test', deviceId: 'NEW' },
        roomId: '!a:test',
        rooms: [{ id: '!a:test', name: 'A', membership: 'join', encrypted: true, assistant: true }],
        messages: [
          {
            id: '$old',
            sender: '@alice:test',
            body: 'Old task',
            timestamp: 1,
            own: true,
            encrypted: true,
            decryptionFailed: false,
            pending: false,
            failed: false,
            attachment: false
          }
        ]
      })
      openMessageActions()
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Find the answer' }))
      expect(await screen.findByText('Already completed result')).toBeTruthy()

      if (state === 'unverified') {
        expect(screen.getByText('Saved answer (not verified on this Mac).')).toBeTruthy()
        expect(screen.queryByText(/Found the earlier answer/)).toBeNull()
      }

      expect(bridge.recoverHermes).toHaveBeenCalledWith('!a:test', '$old')
      expect(bridge.invokeHermes).not.toHaveBeenCalled()
      expect(bridge.enrollHermes).not.toHaveBeenCalled()
      emit({ ...signedOut })
      await waitFor(() => expect(screen.queryByText('Already completed result')).toBeNull())
    }
  )

  it('offers an explicit saved-document link, disables listening, and keeps late failures in their original room', async () => {
    const { emit, bridge } = legacyFixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      domainEnabled: true,
      hermes: 'ready',
      identity: { userId: '@alice:test', deviceId: 'A' },
      roomId: '!a:test',
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      rooms: [
        {
          ...assistantFields,
          participants: [{ userId: '@alice:test', membership: 'join' }, assistantFields.participants[1]],
          id: '!a:test',
          name: 'A',
          membership: 'join',
          encrypted: true,
          assistant: true
        },
        { id: '!b:test', name: 'B', membership: 'join', encrypted: true }
      ]
    }

    emit(state)
    openAssistantOptions()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Open a document…' }))
    await waitFor(() => expect(bridge.document).toHaveBeenCalledWith('!a:test', 'choose'))
    emit({ ...state, linkedDocument: { name: 'notes.txt', state: 'linked' } })
    expect(screen.getAllByText(/notes.txt/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/reads the saved file each time you ask/).length).toBeGreaterThan(0)
    // A linked document keeps replies on its own confirmed path: no listening while it is linked.
    const reply = () => within(screen.getByRole('dialog')).getByRole('switch', { name: 'Reply in this conversation' })

    const briefly = () =>
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Only for the next 15 minutes' })

    expect(reply().hasAttribute('disabled')).toBe(true)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Advanced' }))
    expect(briefly().hasAttribute('disabled')).toBe(true)
    let reject!: (error: Error) => void
    vi.mocked(bridge.document).mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail
        })
    )
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Choose another document…' }))
    emit({ ...state, roomId: '!b:test', linkedDocument: null })
    await act(async () => reject(new Error('old room')))
    expect(screen.queryByText(/notes.txt/)).toBeNull()
    expect(screen.queryByText(/Choose a file under 20 MB/)).toBeNull()
    emit({ ...state, linkedDocument: { name: 'notes.txt', state: 'reconnect_required' } })
    expect(screen.getByText('Choose this document again to keep using it.')).toBeTruthy()
    openAssistantOptions()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove document' }))
    await waitFor(() => expect(bridge.document).toHaveBeenCalledWith('!a:test', 'remove'))
    emit({ ...state, linkedDocument: null })
    expect(reply().hasAttribute('disabled')).toBe(false)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Advanced' }))
    expect(briefly().hasAttribute('disabled')).toBe(false)
  })

  it('isolates a pending document failure across users in the same room and hides an unreadable name', async () => {
    const { emit, bridge } = legacyFixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      domainEnabled: true,
      hermes: 'ready',
      identity: { userId: '@alice:test', deviceId: 'SAME' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      roomId: '!shared:test',
      rooms: [
        {
          ...assistantFields,
          participants: [{ userId: '@alice:test', membership: 'join' }, assistantFields.participants[1]],
          id: '!shared:test',
          name: 'Shared',
          membership: 'join',
          encrypted: true,
          assistant: true
        }
      ],
      linkedDocument: { name: 'alice.txt', state: 'linked' }
    }

    emit(state)
    let reject!: (error: Error) => void
    vi.mocked(bridge.document).mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail
        })
    )
    openAssistantOptions()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Choose another document…' }))
    emit({
      ...state,
      identity: { userId: '@bob:test', deviceId: 'SAME' },
      linkedDocument: { name: '', state: 'unavailable' }
    })
    await act(async () => reject(new Error('old account')))
    expect(screen.queryByText(/alice.txt|Choose a file under 20 MB|· Saved file/)).toBeNull()
    expect(screen.getByText('This document can’t be opened. Choose it again or remove it.')).toBeTruthy()
  })

  it('says Atum can’t be reached when the first snapshot fails, with Try again and a quiet sign-out, never the ways in', async () => {
    const { emit, bridge } = fixture(async () => {
      throw new Error('snapshot unavailable')
    })

    await screen.findByRole('heading', { name: 'Can’t reach Atum right now' })
    expect(screen.getByText('Check your connection, then try again.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
    // Nothing is known about an account here, so there is nothing to sign out of.
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(bridge.retry).toHaveBeenCalledOnce()
    emit(signedOut)
    expect(screen.queryByRole('heading', { name: 'Can’t reach Atum right now' })).toBeNull()
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('does not let a late startup failure replace a subscribed account snapshot', async () => {
    let reject!: (error: Error) => void

    const { emit } = fixture(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail
        })
    )

    emit({ ...signedOut, state: 'ready', identity: { userId: '@bob:test', deviceId: 'DEVICE' } })
    await act(async () => reject(new Error('old startup read')))
    expect(screen.getByRole('button', { name: 'Account: bob' })).toBeTruthy()
    expect(screen.queryByText('Could not complete the operation. Check the connection and try again.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
  })

  it('account handoff drops drafts, identity panels and late operation failures even with equal device IDs', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      domainEnabled: true,
      identity: { userId: '@alice:test', deviceId: 'DEVICE' },
      roomId: '!alice:test',
      rooms: [{ id: '!alice:test', name: 'Alice room', encrypted: true, membership: 'join' }]
    }

    emit(state)
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), {
      target: { value: '@draft:test' }
    })
    openAssistantSetup()
    toggleDetails('Technical details')
    fireEvent.click(screen.getByRole('button', { name: 'Check your Atum account' }))
    await screen.findByText('Account ID: principal')
    closeAccountSettings()
    let reject!: (error: Error) => void
    vi.mocked(bridge.command).mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail
        })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Alice room' }))
    emit({ ...state, identity: { userId: '@bob:test', deviceId: 'DEVICE' }, rooms: [] })
    expect(screen.queryByText('Account ID: principal')).toBeNull()
    await waitFor(() => expect(screen.queryByDisplayValue('@draft:test')).toBeNull())
    await act(async () => reject(new Error('old account stopped')))
    expect(screen.queryByText('That didn’t work. Try again.')).toBeNull()
    // A current-account failure must still be shown, then disappear on logout.
    // Use a root action, rather than relying on a child's error presentation.
    vi.mocked(bridge.signOut).mockRejectedValueOnce(new Error('offline'))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Account: bob' }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))
    const confirm = await screen.findByRole('dialog', { name: 'Sign out of Atum on this Mac?' })
    // Bob's recovery key is not confirmed yet: the warning's version of the button.
    fireEvent.click(within(confirm).getByRole('button', { name: 'Sign out anyway' }))
    await screen.findByText('Couldn’t sign out. Check your connection and try again.')
    emit(signedOut)
    await waitFor(() =>
      expect(screen.queryByText('Couldn’t sign out. Check your connection and try again.')).toBeNull()
    )
  })

  it('acknowledges only the conversation on screen in a focused window, with no manual read control', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    let focused = true
    vi.spyOn(window.document, 'hasFocus').mockImplementation(() => focused)
    const attend = vi.fn<NonNullable<MatrixUiBridge['attend']>>(async () => null)
    bridge.attend = attend

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@alice:test', deviceId: 'A' },
      rooms: [{ id: '!read:test', name: 'Read room', encrypted: true, membership: 'join', unreadNotifications: 3 }],
      roomId: '!read:test',
      messages: [
        {
          id: '$first',
          sender: '@alice:test',
          body: 'Hello',
          timestamp: 1,
          own: true,
          encrypted: true,
          decryptionFailed: false,
          pending: false,
          failed: false,
          attachment: false,
          readBy: ['@bob:test']
        }
      ]
    }

    emit(state)
    await waitFor(() => expect(attend).toHaveBeenLastCalledWith('!read:test'))
    // The badge is the server's count: it clears when sync says so, never optimistically.
    expect(screen.getByLabelText('Unread notifications: 3')).toBeTruthy()
    // Seen by, as the reader's face, named for screen readers — never a native title or a raw ID.
    const seen = window.document.querySelector('[data-matrix-seen]')!
    expect(seen.getAttribute('aria-label')).toBe('Seen by 1')
    expect(seen.getAttribute('title')).toBeNull()
    expect(seen.textContent).not.toContain('@bob:test')
    // The conversation menu has no manual read control either.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Conversation options' }), { key: 'Enter' })
    const menu = screen.getByRole('menu')
    expect(within(menu).queryByRole('menuitem', { name: /Mark.*read/i })).toBeNull()
    expect(within(menu).queryByText(/read receipt visible to everyone/)).toBeNull()
    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    // Another app in front: nothing is being read here.
    focused = false
    act(() => void window.dispatchEvent(new Event('blur')))
    await waitFor(() => expect(attend).toHaveBeenLastCalledWith(null))
    focused = true
    act(() => void window.dispatchEvent(new Event('focus')))
    await waitFor(() => expect(attend).toHaveBeenLastCalledWith('!read:test'))

    // Settings covers the transcript.
    openAccountSettings()
    await waitFor(() => expect(attend).toHaveBeenLastCalledWith(null))
    closeAccountSettings()
    await waitFor(() => expect(attend).toHaveBeenLastCalledWith('!read:test'))

    emit({ ...state, roomId: null })
    await waitFor(() => expect(attend).toHaveBeenLastCalledWith(null))
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'markRead' }))
  })

  it.each(['approval', 'clarify'] as const)(
    'stays quiet about time, says the last minute is short, and blocks late %s responses without answering automatically',
    async kind => {
      const { emit, bridge } = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })
      vi.useFakeTimers()

      const prompt: MatrixHermesPrompt =
        kind === 'approval'
          ? { id: 'a', deadlineAt: Date.now() + 90_000, kind, command: 'fixture', description: '', allowOnce: true }
          : { id: 'q', deadlineAt: Date.now() + 90_000, kind, question: 'Where?', choices: ['Here'] }

      const state: MatrixSnapshot = {
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'D' },
        hermes: 'running',
        rooms: [{ id: '!room:test', name: 'Input room', membership: 'join', encrypted: true }],
        roomId: '!room:test',
        hermesPrompts: { roomId: '!room:test', prompts: [prompt] }
      }

      emit(state)
      // With a minute and a half to go nothing about time is on the card: no stopwatch.
      expect(screen.queryByRole('timer')).toBeNull()
      act(() => vi.advanceTimersByTime(40_000))
      // The last minute says it is short, without counting.
      expect(screen.getByRole('timer').textContent).toBe(matrixActionCopy.en.promptDeadlineSoon)
      expect(screen.getByRole('timer').getAttribute('aria-live')).toBe('off')
      emit(state) // ordinary snapshots must not restart the timer
      expect(screen.getByRole('timer').textContent).toBe(matrixActionCopy.en.promptDeadlineSoon)
      // Clock crosses the deadline before the next renderer tick: the enabled
      // control must catch the synchronous guard and send no native response.
      vi.setSystemTime(Date.now() + 60_000)
      const action = screen.getByRole('button', { name: kind === 'approval' ? 'Allow' : /Skip/ })
      expect(action.closest('fieldset')?.disabled).toBe(false)
      await act(async () => {
        fireEvent.click(action)
      })
      expect(screen.getByRole('timer').textContent).toBe(matrixActionCopy.en.promptDeadlineEnded)
      expect(action.closest('fieldset')?.disabled).toBe(true)
      await act(async () => {
        fireEvent.click(action)
      })
      expect(bridge.respondHermes).not.toHaveBeenCalled()
      expect(bridge.invokeHermes).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
      expect(bridge.cancelHermes).toHaveBeenCalledOnce()
      emit({ ...state, hermesPrompts: undefined })
      expect(screen.queryByRole('timer')).toBeNull()
    }
  )

  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)(
    'retains and dismisses room-scoped expiry feedback in %s after input disappears',
    async locale => {
      const { emit, bridge } = fixture(undefined, locale)
      const copy = matrixActionCopy[locale]

      const state: MatrixSnapshot = {
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'D' },
        hermes: 'ready',
        rooms: [{ id: '!room:test', name: 'Input room', membership: 'join', encrypted: true }],
        roomId: '!other:test',
        hermesPromptNotice: { id: 'n1', roomId: '!room:test', reason: 'clarification_expired' }
      }

      emit(state)
      expect(screen.getByText(`Input room · ${copy.clarificationExpired}`)).toBeTruthy()
      expect(screen.queryByRole('region', { name: copy.hermesNeedsInput })).toBeNull()
      expect(bridge.command).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: copy.dismissPromptNotice }))
      emit(state)
      expect(screen.queryByText(`Input room · ${copy.clarificationExpired}`)).toBeNull()
      emit({ ...state, hermesPromptNotice: { id: 'n2', roomId: '!room:test', reason: 'deadline_expired' } })
      expect(screen.getByText(`Input room · ${copy.promptTurnExpired}`)).toBeTruthy()
      emit(signedOut)
      expect(screen.queryByText(`Input room · ${copy.promptTurnExpired}`)).toBeNull()
      expect(bridge.respondHermes).not.toHaveBeenCalled()
      expect(bridge.invokeHermes).not.toHaveBeenCalled()
    }
  )

  it("explicitly listens in one room, stops it from that room's switch, and never says it in a chat", async () => {
    const { emit, bridge } = legacyFixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const room = {
      ...assistantFields,
      id: '!room:test',
      name: 'Agent room',
      membership: 'join',
      encrypted: true,
      assistant: true
    }

    const other = { ...room, id: '!other:test', name: 'Other room' }

    const state: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      domainEnabled: true,
      hermes: 'ready',
      rooms: [room, other],
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      roomId: room.id
    }

    emit(state)
    openAssistantOptions()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Advanced' }))
    fireEvent.click(
      await within(screen.getByRole('dialog')).findByRole('button', { name: 'Only for the next 15 minutes' })
    )
    await waitFor(() => expect(bridge.listenHermes).toHaveBeenCalledExactlyOnceWith(room.id, 'en'))
    expect(bridge.setContinuousListening).not.toHaveBeenCalled()
    emit({
      ...state,
      roomId: other.id,
      hermesListening: { state: 'listening', roomId: room.id, expiresAt: Date.now() + 60000, queued: 0 }
    })
    // Another chat's reply settings say nothing of it; that chat's own switch stops it.
    openAssistantOptions()
    expect(within(screen.getByRole('dialog')).queryByText(matrixActionCopy.en.listening)).toBeNull()
    expect(within(screen.getByRole('dialog')).queryByText(matrixActionCopy.en.continuousListening)).toBeNull()
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Stop listening' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    emit({
      ...state,
      hermesListening: { state: 'listening', roomId: room.id, expiresAt: Date.now() + 60000, queued: 0 }
    })
    openAssistantOptions()
    const reply = within(screen.getByRole('dialog')).getByRole('switch', { name: 'Reply in this conversation' })
    expect(reply.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(reply)
    await waitFor(() => expect(bridge.stopListeningHermes).toHaveBeenCalledExactlyOnceWith(room.id))
    // An outcome nobody knows is never said in the chat.
    emit({
      ...state,
      hermesListening: {
        state: 'stopped',
        roomId: room.id,
        expiresAt: Date.now(),
        queued: 0,
        reason: 'unavailable',
        result: 'unknown'
      }
    })
    expect(screen.queryByText(/couldn.t confirm how this finished/)).toBeNull()
    emit(state)
    expect(bridge.listenHermes).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the default agent', '!default:test', undefined],
    ['another agent', '!other-agent:test', 'other-agent']
  ] as const)('enables continuous listening only for %s selected room', async (_name, roomId, agentPrincipal) => {
    const { emit, bridge } = legacyFixture()
    const assistantUserId = agentPrincipal ? '@other-agent:test' : '@atum:test'

    const room = {
      id: roomId,
      name: 'Agent room',
      membership: 'join' as const,
      encrypted: true,
      assistant: true,
      roomType: MATRIX_ASSISTANT_ROOM_TYPE,
      participants: [
        { userId: '@owner:test', membership: 'join' as const },
        { userId: assistantUserId, membership: 'join' as const }
      ],
      ...(agentPrincipal ? { agentPrincipal } : {})
    }

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      hermes: 'ready',
      roomId,
      rooms: [room],
      agents: agentPrincipal
        ? [
            {
              principal: 'default',
              userId: '@atum:test',
              isDefault: true,
              ready: true,
              hermes: 'ready',
              atumModel: true
            },
            {
              principal: agentPrincipal,
              userId: assistantUserId,
              isDefault: false,
              ready: true,
              hermes: 'ready',
              atumModel: true
            }
          ]
        : undefined
    })

    openAssistantOptions()
    fireEvent.click(
      await within(screen.getByRole('dialog')).findByRole('switch', { name: 'Reply in this conversation' })
    )
    await waitFor(() => expect(bridge.setContinuousListening).toHaveBeenCalledExactlyOnceWith(roomId, true, 'en'))
    expect(bridge.listenHermes).not.toHaveBeenCalled()
  })

  it('reuses the approval UI without stealing focus, broad grants or global shortcuts', async () => {
    const { emit, bridge } = fixture()
    const room = { id: '!room:test', name: 'Test room', membership: 'join', encrypted: true }

    const snapshot: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@alice:test', deviceId: 'device' },
      rooms: [room],
      roomId: room.id,
      hermes: 'running',
      hermesPrompts: {
        roomId: room.id,
        prompts: [
          {
            id: 'approval-1',
            deadlineAt: Date.now() + 60000,
            kind: 'approval',
            command: 'fixture command',
            description: 'Permission required',
            allowOnce: true
          }
        ]
      }
    }

    emit({ ...snapshot, hermesPrompts: undefined })
    const composer = screen.getByRole('textbox', { name: /message/i })
    composer.focus()
    emit(snapshot)
    expect(globalThis.document.activeElement).toBe(composer)
    // The card asks plainly; the exact command and the reason wait behind Details.
    expect(screen.getByText('Allow this on your Mac?')).toBeTruthy()
    expect(screen.queryByText('fixture command')).toBeNull()
    expect(screen.queryByText('Permission required')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByText('fixture command')).toBeTruthy()
    expect(screen.getByText('Permission required')).toBeTruthy()
    expect(
      within(screen.getByRole('region', { name: /Your assistant needs your answer/i })).queryByRole('button', {
        name: /always|session/i
      })
    ).toBeNull()
    fireEvent.keyDown(composer, { key: 'Enter', metaKey: true })
    expect(bridge.respondHermes).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }))
    await waitFor(() =>
      expect(bridge.respondHermes).toHaveBeenCalledWith({ id: 'approval-1', kind: 'approval', choice: 'once' })
    )
    emit({
      ...snapshot,
      hermesPrompts: { roomId: room.id, prompts: [{ ...snapshot.hermesPrompts!.prompts[0], id: 'approval-2' }] }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    await waitFor(() =>
      expect(bridge.respondHermes).toHaveBeenCalledWith({ id: 'approval-2', kind: 'approval', choice: 'deny' })
    )
    emit({ ...snapshot, hermesPrompts: undefined })
    expect(screen.queryByText('fixture command')).toBeNull()
  })

  it('retains background input, scopes clarify answers to the card, and drops it on sign-out', async () => {
    const { emit, bridge } = fixture()
    const room = { id: '!room:test', name: 'Needs input room', membership: 'join', encrypted: true }

    const snapshot: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@alice:test', deviceId: 'device' },
      rooms: [room],
      roomId: '!other:test',
      hermes: 'running',
      hermesPrompts: {
        roomId: room.id,
        prompts: [
          {
            id: 'question-1',
            deadlineAt: Date.now() + 60000,
            kind: 'clarify',
            question: 'Where shall we work?',
            choices: ['Here', 'There']
          }
        ]
      }
    }

    emit(snapshot)
    expect(screen.getByText(/Your assistant needs your answer/)).toBeTruthy()
    expect(screen.queryByText('Where shall we work?')).toBeNull()
    expect(bridge.command).not.toHaveBeenCalled()
    const pending = screen.getByRole('region', { name: 'Your assistant needs your answer' })
    fireEvent.click(within(pending).getByRole('button', { name: room.name }))
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: room.id }))
    emit({ ...snapshot, roomId: room.id })
    fireEvent.click(screen.getByRole('button', { name: /Here/ }))
    expect(bridge.respondHermes).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Continue/ }))
    await waitFor(() =>
      expect(bridge.respondHermes).toHaveBeenCalledWith({ id: 'question-1', kind: 'clarify', answer: 'Here' })
    )
    emit({
      ...snapshot,
      roomId: room.id,
      hermesPrompts: {
        roomId: room.id,
        prompts: [
          { id: 'question-2', deadlineAt: Date.now() + 60000, kind: 'clarify', question: 'Anything else?', choices: [] }
        ]
      }
    })
    fireEvent.click(screen.getByRole('button', { name: /Skip/ }))
    await waitFor(() =>
      expect(bridge.respondHermes).toHaveBeenCalledWith({ id: 'question-2', kind: 'clarify', answer: '' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(bridge.cancelHermes).toHaveBeenCalledOnce()
    emit(signedOut)
    expect(screen.queryByText('Anything else?')).toBeNull()
  })

  it.each(['approval', 'clarify'] as const)(
    'recovers from a failed %s response without losing the card',
    async kind => {
      const { emit, bridge } = fixture()
      const room = { id: '!room:test', name: 'Test room', membership: 'join', encrypted: true }

      const prompt: MatrixHermesPrompt =
        kind === 'approval'
          ? {
              id: 'retry',
              deadlineAt: Date.now() + 60000,
              kind,
              command: 'fixture',
              description: 'Permission required',
              allowOnce: true
            }
          : { id: 'retry', deadlineAt: Date.now() + 60000, kind, question: 'Continue?', choices: [] }

      vi.mocked(bridge.respondHermes).mockRejectedValueOnce(new Error('fixture transport failure'))
      emit({
        ...signedOut,
        state: 'ready',
        identity: { userId: '@alice:test', deviceId: 'device' },
        rooms: [room],
        roomId: room.id,
        hermes: 'running',
        hermesPrompts: { roomId: room.id, prompts: [prompt] }
      })
      const action = kind === 'approval' ? 'Allow' : /Skip/
      const failure = `Could not send ${kind} response`
      fireEvent.click(screen.getByRole('button', { name: action }))
      await screen.findByText(failure)
      expect((screen.getByRole('button', { name: action }) as HTMLButtonElement).disabled).toBe(false)
      fireEvent.click(screen.getByRole('button', { name: action }))
      await waitFor(() => expect(bridge.respondHermes).toHaveBeenCalledTimes(2))
      expect(screen.queryByText(failure)).toBeNull()
    }
  )

  it.each([false, true])(
    'runs only an explicit own-message action (file=%s), reports cancellation, and exposes stop while running',
    async attachment => {
      const { emit, bridge } = legacyFixture()

      const state: MatrixSnapshot = {
        ...signedOut,
        state: 'ready',
        identity: { userId: '@alice:test', deviceId: 'A' },
        domainEnabled: true,
        hermes: 'ready',
        roomId: '!room:test',
        assistant: { userId: '@atum:test', deviceId: 'ATUM' },
        rooms: [
          {
            ...assistantFields,
            participants: [{ userId: '@alice:test', membership: 'join' }, assistantFields.participants[1]],
            id: '!room:test',
            name: 'Test room',
            membership: 'join',
            encrypted: true,
            assistant: true
          }
        ],
        messages: [
          {
            id: '$message',
            sender: '@alice:test',
            body: 'Run pwd',
            timestamp: 1,
            own: true,
            encrypted: true,
            decryptionFailed: false,
            pending: false,
            failed: false,
            attachment
          }
        ]
      }

      emit(state)
      openMessageActions()
      const run = await screen.findByRole('menuitem', { name: 'Retry' })
      expect(bridge.invokeHermes).not.toHaveBeenCalled()
      fireEvent.click(run)
      await screen.findByText('Cancelled. Nothing was run.')
      expect(bridge.invokeHermes).toHaveBeenCalledWith('!room:test', '$message', 'en')
      openAssistantOptions()
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Advanced' }))
      fireEvent.click(screen.getByRole('button', { name: 'Reconnect your assistant' }))
      await waitFor(() => expect(bridge.connectHermes).toHaveBeenCalledWith('!room:test'))
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
      const retry = () => screen.getByRole('menuitem', { name: 'Retry' }).getAttribute('aria-disabled')
      emit({ ...state, hermes: 'running' })
      openMessageActions()
      expect(retry()).toBe('true')
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
      await waitFor(() => expect(bridge.cancelHermes).toHaveBeenCalledTimes(1))
      emit({ ...state, hermes: 'unconfigured' })
      await screen.findByText('Your assistant isn’t set up on this Mac yet.')
      openMessageActions()
      expect(retry()).toBe('true')
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
      emit({ ...state, hermes: 'invalid' })
      await screen.findByText(
        'Your assistant couldn’t start on this Mac. Reinstall Atum to fix it; your chats are safe.'
      )
      openMessageActions()
      expect(retry()).toBe('true')
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
      expect(screen.getByText('Run pwd')).toBeTruthy()
      emit({ ...state, messages: [{ ...state.messages[0], decryptionFailed: true }] })
      await waitFor(() => expect(window.document.querySelector('[data-matrix-message-actions]')).toBeNull())
      emit({ ...state, messages: [{ ...state.messages[0], own: false, sender: '@other:test' }] })
      await waitFor(() => expect(window.document.querySelector('[data-matrix-message-actions]')).toBeNull())
    }
  )
  it('keeps a failed sign-in on the sign-in screen, saying which way failed, and never turns it into an account error', async () => {
    const { emit, bridge } = fixture()
    vi.mocked(bridge.signIn).mockImplementationOnce(async () => {
      // Main publishes the failure, then the bridge call rejects (main.ts signIn).
      emit({ ...signedOut, state: 'error', error: 'matrix_connection_failed' })
      throw new Error('matrix_operation_failed')
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }))
    expect(await screen.findByText('Couldn’t sign in with Google. Check your connection, then try again.')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Can’t reach Atum right now' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    await waitFor(() => expect(bridge.signIn).toHaveBeenCalledTimes(2))
  })
  it('opens without a startup error and requests browser sign-in only on click', async () => {
    const { bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    expect(screen.queryByRole('status')).toBeNull()
    expect(bridge.signIn).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    await waitFor(() => expect(bridge.signIn).toHaveBeenCalledTimes(1))
  })
  it('a late initial snapshot cannot replace a newer sign-in event', async () => {
    let resolve!: (value: MatrixSnapshot) => void

    const { emit, bridge, view, unsubscribe } = fixture(
      () =>
        new Promise(done => {
          resolve = done
        })
    )

    emit({ ...signedOut, state: 'signing_in' })
    await act(async () => resolve(signedOut))
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(bridge.cancelSignIn).toHaveBeenCalledTimes(1))
    view.unmount()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)(
    'offers a localized restart after browser timeout, without collecting credentials in %s',
    async locale => {
      const { emit, bridge } = fixture(undefined, locale)
      emit({ ...signedOut, error: 'matrix_login_timed_out' })
      const notice = screen.getByRole('status')
      expect(notice.textContent).not.toMatch(/matrix_login_timed_out/)
      expect(notice.textContent!.length).toBeGreaterThan(20)

      const label = {
        en: 'Continue with Google',
        vi: 'Tiếp tục với Google',
        ja: 'Google で続行',
        zh: '使用 Google 继续',
        'zh-hant': '使用 Google 繼續'
      }[locale]

      expect(window.document.querySelector('input[type="password"]')).toBeNull()
      fireEvent.click(await screen.findByRole('button', { name: label }))
      await waitFor(() => expect(bridge.signIn).toHaveBeenCalledTimes(1))
    }
  )
  it('puts a split disk-full notice and its action directly above the composer', async () => {
    const { emit, bridge, view } = fixture()

    const room = {
      id: '!disk-full:test',
      name: 'Atum',
      membership: 'join' as const,
      encrypted: true,
      assistant: true,
      ...assistantFields
    }

    emit({
      ...signedOut,
      state: 'error',
      error: 'matrix_disk_full',
      identity: { userId: '@owner:test', deviceId: 'A' },
      domainEnabled: true,
      readiness: { phase: 'ready', since: 1 },
      rooms: [room],
      roomId: room.id
    })

    const notice = view.container.querySelector<HTMLElement>('[data-matrix-composer-notice="disk-full"]')!
    expect(await within(notice).findByText("This Mac's disk is full")).toBeTruthy()
    expect(within(notice).getByText('Free up space and Atum reconnects on its own.')).toBeTruthy()
    expect(notice.closest('[data-slot="composer-root"]')).toBeTruthy()
    expect(view.container.querySelector('[data-matrix-status-stack] [data-matrix-composer-notice]')).toBeNull()
    fireEvent.click(within(notice).getByRole('button', { name: 'Open Storage settings' }))
    expect(bridge.openStorageSettings).toHaveBeenCalledOnce()
    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'A' }, rooms: [room], roomId: room.id })
    await waitFor(() => expect(view.container.querySelector('[data-matrix-composer-notice="disk-full"]')).toBeNull())
  })
  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // it was dismissed. A filling disk is the status indicator's, top right, and nowhere in the panel.
  // Layout r1/r2 (owner 2026-11-24): the "Mac is full" alert goes; no item, no band, no pill.
  it('keeps a nearly full disk out of the window: no attention item, no band or pill', async () => {
    const { emit, view } = fixture()
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@alice:test', deviceId: 'A' },
      domainEnabled: true,
      readiness: { phase: 'ready', since: 1 },
      disk: { state: 'critical', freeGb: 1.6 },
      rooms: [{ id: '!chat:test', name: 'Atum QA', membership: 'join', encrypted: false, direct: true }],
      roomId: '!chat:test'
    })

    await waitFor(() => expect(view.container.querySelector('[data-matrix-rail-account]')).toBeTruthy())
    expect(screen.queryByRole('button', { name: /Mac is out of space/ })).toBeNull()
    expect(view.container.querySelector('[data-matrix-status-stack] [data-matrix-disk]')).toBeNull()
    expect(view.container.querySelector('[data-matrix-disk-dismissed]')).toBeNull()
    expect(screen.queryByText(/Storage critical/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Dismiss for now|Show storage warning/ })).toBeNull()
  })
  it('presents pending remote logout honestly and retries logout rather than implying success', async () => {
    const { emit, bridge } = fixture()
    emit({ ...signedOut, state: 'error', error: 'matrix_sign_out_pending' })
    await screen.findByRole('heading', { name: 'Signing out didn’t finish' })
    expect(screen.getByText(/some cleanup is left/)).toBeTruthy()
    // Its own screen: the ways in are not there at all, not merely disabled.
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(bridge.signOut).toHaveBeenCalledTimes(1))
    expect(bridge.signIn).not.toHaveBeenCalled()
  })
  it('only reads a configured domain resource on request and displays the returned principal', async () => {
    const { emit, bridge } = fixture()
    emit({ ...signedOut, state: 'ready', identity: { userId: '@alice:test', deviceId: 'A' }, domainEnabled: true })
    expect(bridge.readDomain).not.toHaveBeenCalled()
    openAtumAccount()
    fireEvent.click(screen.getByRole('button', { name: 'Check your Atum account' }))
    await screen.findByText('Account ID: principal')
    expect(bridge.readDomain).toHaveBeenCalledTimes(1)
    emit(signedOut)
    expect(screen.queryByText('Account ID: principal')).toBeNull()
  })
  it('cancel and account removal discard a late domain response without showing an error', async () => {
    const { emit, bridge } = fixture()
    let finish!: (value: Awaited<ReturnType<MatrixUiBridge['readDomain']>>) => void
    vi.mocked(bridge.readDomain).mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve
        })
    )
    emit({ ...signedOut, state: 'ready', identity: { userId: '@alice:test', deviceId: 'A' }, domainEnabled: true })
    openAtumAccount()
    fireEvent.click(screen.getByRole('button', { name: 'Check your Atum account' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(bridge.cancelDomain).toHaveBeenCalledTimes(1)
    await act(async () => finish({ issuer: 'https://id.test/', subject: 'alice', principal: 'late-principal' }))
    expect(screen.queryByText(/late-principal/)).toBeNull()
    expect(screen.queryByText(/Could not verify/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Check your Atum account' }))
    emit(signedOut)
    await act(async () => finish({ issuer: 'https://id.test/', subject: 'alice', principal: 'after-logout' }))
    expect(screen.queryByText(/after-logout/)).toBeNull()
  })
  it('registers only on explicit request and represents unresolved server cleanup without claiming execution', async () => {
    const { emit, bridge } = fixture()
    emit({ ...signedOut, state: 'ready', identity: { userId: '@alice:test', deviceId: 'A' }, domainEnabled: true })
    openAtumAccount()
    await screen.findByText('Not connected')
    expect(bridge.enrollHermes).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Connect assistant' }))
    await screen.findByText('Connected on this Mac')
    vi.mocked(bridge.revokeHermes).mockRejectedValueOnce(new Error('network'))
    vi.mocked(bridge.enrollment).mockResolvedValue({ state: 'revoking', identity: null })
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    await screen.findByText('Disconnecting didn’t finish. Try Disconnect again.')
    expect((screen.getByRole('button', { name: 'Connect assistant' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Disconnect' }) as HTMLButtonElement).disabled).toBe(false)
    emit(signedOut)
    expect(screen.queryByText('Assistant connection on this Mac')).toBeNull()
  })
  it('can retry a pending registration after restart from the actual UI', async () => {
    const { emit, bridge } = fixture()
    vi.mocked(bridge.enrollment).mockResolvedValue({ state: 'pending', identity: null })
    emit({ ...signedOut, state: 'ready', identity: { userId: '@alice:test', deviceId: 'A' }, domainEnabled: true })
    openAtumAccount()
    await screen.findByText('Connecting didn’t finish. Connect again, or disconnect.')
    fireEvent.click(screen.getByRole('button', { name: 'Connect assistant' }))
    await waitFor(() => expect(bridge.enrollHermes).toHaveBeenCalledTimes(1))
  })
  it('retries a failed local status read without claiming registration failed or starting enrollment', async () => {
    const { emit, bridge } = fixture()
    vi.mocked(bridge.enrollment).mockRejectedValueOnce(new Error('vault'))
    emit({ ...signedOut, state: 'ready', identity: { userId: '@alice:test', deviceId: 'A' }, domainEnabled: true })
    openAtumAccount()
    await screen.findByText('Couldn’t check the connection on this Mac.')
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    await screen.findByText('Not connected')
    expect(bridge.enrollHermes).not.toHaveBeenCalled()
  })
  it('starts the chosen way in', async () => {
    const { bridge, emit } = fixture()
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with email' }))
    expect(bridge.signIn).toHaveBeenCalledExactlyOnceWith('email')
    emit({ ...signedOut, signInMethods: { email: 'unavailable' } })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Create an account' })).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Apple' }))
    expect(bridge.signIn).toHaveBeenLastCalledWith('apple')
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(bridge.signIn).toHaveBeenLastCalledWith('google')
  })
  it('offers only Apple and Google once main has learned the server takes no email sign-in', async () => {
    const { bridge, emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with email' })
    emit({ ...signedOut, signInMethods: { email: 'unavailable' } })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Continue with email' })).toBeNull())
    expect(screen.queryByRole('button', { name: 'Create an account' })).toBeNull()
    expect(screen.getByText('New to Atum? Continue with Apple or Google to create your account.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(bridge.signIn).toHaveBeenCalledExactlyOnceWith('google')
  })
  it('allows fresh sign-in while honestly warning about retained operator reconciliation', async () => {
    const { emit } = fixture()
    emit({ ...signedOut, agentCleanupRequired: true })
    await screen.findByText(
      'An earlier assistant setup needs cleaning up by Atum support. Nothing is lost, and you can keep using Atum.'
    )
    expect((screen.getByRole('button', { name: 'Continue with Google' }) as HTMLButtonElement).disabled).toBe(false)
  })

  // REQ-COMPOSER-UNIFIED-PLUS-01 (owner 2026-12-07): one "+" in every chat's box, never a paperclip, each chat
  // composing what it holds. Files stay greyed with the reason wherever this chat takes none.
  describe('one plus in every chat composer', () => {
    function composerPlus() {
      const composer = screen.getByRole('textbox', { name: COMPOSER })
      const root = composer.closest<HTMLElement>('[data-slot="composer-root"]')!

      return within(root).getByRole('button', { name: 'More actions' })
    }

    async function openPlus() {
      const trigger = await waitFor(() => composerPlus())
      fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' })
      fireEvent.pointerUp(trigger, { button: 0, pointerType: 'mouse' })
      fireEvent.click(trigger)

      return screen.findByRole('menu')
    }

    // The old paperclip was a button named for attaching; the "+" draws Phosphor's plus path.
    function expectPlusNotPaperclip() {
      expect(screen.queryByRole('button', { name: 'Attach file (up to 20 MB)' })).toBeNull()
      expect(composerPlus().querySelector('svg path')?.getAttribute('d')).toMatch(/^M222,128/)
    }

    const items = (menu: HTMLElement) => within(menu).getAllByRole('menuitem').map(item => item.textContent)

    it('draws it in the assistant’s chat, with the attach entries and the picker behind Files', async () => {
      const { emit } = fixture()
      emit(controlsState)
      await screen.findByRole('textbox', { name: COMPOSER })
      expectPlusNotPaperclip()

      const menu = await openPlus()
      expect(items(menu)).toEqual(['Photos and videos', 'Files'])
      const picker = screen.getByLabelText('Attach file (up to 20 MB)') as HTMLInputElement
      const click = vi.spyOn(picker, 'click').mockImplementation(() => {})
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Files' }))
      await waitFor(() => expect(click).toHaveBeenCalledOnce())
      expect(picker.disabled).toBe(false)
    })

    it.each([
      ['a person’s chat', {
        id: '!friend:test', name: 'Lan', membership: 'join', encrypted: true, direct: true,
        participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@lan:test', membership: 'join' }]
      }],
      ['a group', {
        id: '!group:test', name: 'Weekend', membership: 'join', encrypted: true,
        participants: [
          { userId: '@owner:test', membership: 'join' },
          { userId: '@lan:test', membership: 'join' },
          { userId: '@binh:test', membership: 'join' }
        ]
      }]
    ] satisfies [string, MatrixRoom][])('draws it in %s, with attach, polls and places', async (_, room) => {
      const { emit } = fixture()
      emit({ ...controlsState, canSend: true, roomId: room.id, rooms: [controlsState.rooms[0]!, room], messages: [] })
      await screen.findByRole('textbox', { name: COMPOSER })
      expectPlusNotPaperclip()

      const menu = await openPlus()
      expect(items(menu)).toEqual(['Photos and videos', 'Files', 'Create poll', 'Share a place'])
      expect(menu.querySelector('[data-composer-plus-attach-closed]')).toBeNull()
    })

    it('draws it in a Team Space channel that takes no files yet, Files greyed with the channel’s reason', async () => {
      const companies = companyWorkspaceWithChannel('!launch:test')
      const { emit } = fixture(undefined, 'en', workplacePages(), undefined, undefined, companies)
      emit({
        ...controlsState,
        canSend: true,
        companyWorkspaceEnabled: true,
        roomId: '!launch:test',
        rooms: [controlsState.rooms[0]!, {
          id: '!launch:test',
          name: 'launch',
          membership: 'join',
          encrypted: false,
          roomType: MATRIX_COMPANY_CHANNEL_TYPE,
          companyChannel: { companyId: 'company-a', channelId: '00000000-0000-4000-8000-676a3a34ff0f' }
        }],
        messages: []
      })
      await screen.findByRole('textbox', { name: COMPOSER })
      await waitFor(() => expect(composerPlus().hasAttribute('disabled')).toBe(false))
      expect(composerPlus().hasAttribute('data-attach-closed')).toBe(true)
      expectPlusNotPaperclip()

      const menu = await openPlus()
      const files = within(menu).getByRole('menuitem', { name: 'Files' })
      expect(files.getAttribute('aria-disabled')).toBe('true')
      expect(window.document.getElementById(files.getAttribute('aria-describedby')!)?.textContent)
        .toBe('Files aren’t available in this channel yet.')
      expect((screen.getByLabelText('Attach file (up to 20 MB)') as HTMLInputElement).disabled).toBe(true)
      expect((screen.getByLabelText('Photos and videos') as HTMLInputElement).disabled).toBe(true)
    })

    it('draws it in an app’s Bot API chat that declares no screens (Skinexa): Photos open, Files greyed with its reason', async () => {
      const f = fixture()
      await screen.findByRole('button', { name: 'Continue with Google' })

      const skinexa: AppDescriptor = {
        app: 'skinexa',
        app_id: '00000000-0000-4000-8000-5a1e0e4a0001',
        app_version_id: '00000000-0000-4000-8000-5a1e0e4a0002',
        name: { en: 'Skinexa' },
        subtitle: null,
        description: null,
        icon: null,
        accent: null,
        affiliation: 'first_party',
        verified: true,
        verification: 'official',
        availability: 'available',
        roster_default: true,
        roster_order: 0,
        supported_modes: [],
        matrix_room_context: 'addressed_only',
        has_surface: false,
        link: { mode: 'external_account', state: 'never_linked' },
        bot: {
          v: 1,
          user_id: '@app-skinexa:atumplatform.com',
          handle: 'skinexa_bot',
          display_name: 'Skinexa',
          avatar: { url: 'data:image/png;base64,cG9ydHJhaXQ=', sha256: 'a'.repeat(64) },
          device_generation: 1,
          device: { device_id: 'SKINEXA_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
          state: 'active',
          groups: false,
          consent: 'accepted',
          disclosure_version: 1,
          open_route_id: 'chat',
          open_shared_memory: false,
          purchase_route_id: 'chat',
          transport_mode: 'bot_api'
        }
      }

      const menu = vi.fn(async () => ({ app: skinexa, routes: [], actions: [] }) as MatrixAppMenu)
      f.bridge.apps = {
        menu,
        send: vi.fn(),
        onReturn: () => () => {},
        view: {
          open: vi.fn(async () => ({ viewId: 'native-skinexa' })),
          close: vi.fn(async () => ({ ok: true as const })),
          setVisibility: vi.fn(async () => ({ ok: true as const })),
          setBounds: vi.fn(async () => ({ ok: true as const })),
          focus: vi.fn(async () => ({ ok: true as const })),
          reload: vi.fn(async () => ({ ok: true as const })),
          onState: () => () => {}
        }
      } as unknown as MatrixUiBridge['apps']

      const room: MatrixRoom = {
        id: '!skinexa:test',
        name: 'Skinexa',
        membership: 'join',
        encrypted: false,
        direct: true,
        participants: [
          { userId: '@owner:test', membership: 'join' },
          { userId: skinexa.bot!.user_id, membership: 'join' }
        ]
      }

      f.emit({
        ...signedOut,
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'OWNER' },
        apps: { state: 'ready', apps: [skinexa], connections: {} },
        rooms: [room],
        roomId: room.id,
        members: [
          { userId: '@owner:test', name: 'Owner', membership: 'join', canRemove: false },
          { userId: skinexa.bot!.user_id, name: 'Skinexa', membership: 'join', canRemove: false }
        ],
        messages: [],
        typing: []
      })

      await screen.findByRole('textbox', { name: COMPOSER })
      await waitFor(() => expect(menu).toHaveBeenCalled())
      expectPlusNotPaperclip()
      // The bot is this chat's implicit recipient: that greys Files, never the "+".
      expect(composerPlus().hasAttribute('disabled')).toBe(false)

      const opened = await openPlus()
      expect(items(opened)).toEqual(['Photos and videos', 'Files'])
      const files = within(opened).getByRole('menuitem', { name: 'Files' })
      expect(files.getAttribute('aria-disabled')).toBe('true')
      expect(window.document.getElementById(files.getAttribute('aria-describedby')!)?.textContent)
        .toBe('Skinexa can read text and photos, but not files yet.')
      // Its host reads photos (REQ-MOON-PHOTOS-DESKTOP-01), never files: only the Photos picker is on.
      expect((screen.getByLabelText('Attach file (up to 20 MB)') as HTMLInputElement).disabled).toBe(true)
      expect((screen.getByLabelText('Photos and videos') as HTMLInputElement).disabled).toBe(false)
    })
  })
})

describe('first-launch assistant setup', () => {
  const noAssistant: MatrixSnapshot = {
    ...signedOut,
    state: 'ready',
    identity: { userId: '@owner:test', deviceId: 'DEVICE' },
    domainEnabled: true,
    hermes: 'unavailable'
  }

  it('offers one click when automatic setup could not run, with one line saying why, then calls setup', async () => {
    const { bridge } = fixture(async () => ({ ...noAssistant, assistantSetup: 'action_required' }))
    expect(await screen.findByText('Atum isn’t set up on this Mac yet.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Set up now' }))
    expect(bridge.setupAssistant).toHaveBeenCalledOnce()
  })
  it('never asks a cloud-only primary to set up on this Mac', async () => {
    fixture(async () => ({
      ...noAssistant,
      readiness: { phase: 'ready', since: 1 },
      agents: [
        {
          principal: '22345678-1234-1234-1234-123456789abc',
          userId: '@agent-0123:test',
          isDefault: true,
          ready: false,
          hermes: 'unavailable',
          readiness: { phase: 'ready', since: 1 },
          atumModel: true,
          answering: 'cloud'
        }
      ]
    }))

    expect(await screen.findByRole('button', { name: 'Atum' })).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-setup-card]')).toBeNull()
    expect(screen.queryByText('Atum isn’t set up on this Mac yet.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Set up now' })).toBeNull()
  })
  it('shows progress while setting up and Try again after a failure', async () => {
    const { emit } = fixture(async () => ({ ...noAssistant, assistantSetup: 'working' }))
    expect(await screen.findByText('Setting up your assistant…')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Set up now' })).toBeNull()
    emit({ ...noAssistant, assistantSetup: 'failed' })
    expect(await screen.findByText('Your assistant is not set up yet. Please try again.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Set up now' })).toBeNull()
  })
  it('keeps retry reachable when the assistant exists but its model setup failed', async () => {
    const { bridge } = fixture(async () => ({
      ...noAssistant,
      assistant: { userId: '@agent-0123:test', deviceId: 'A' },
      assistantSetup: 'failed'
    }))

    expect(await screen.findByText('Your assistant is not set up yet. Please try again.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(bridge.setupAssistant).toHaveBeenCalledOnce()
  })
  it('names the ready assistant in Vietnamese without showing its Matrix ID', async () => {
    fixture(
      async () => ({ ...noAssistant, hermes: 'ready', assistant: { userId: '@agent-0123:test', deviceId: 'A' } }),
      'vi'
    )
    const button = await screen.findByRole('button', { name: 'Atum' })
    // The decorative avatar now uses the first grapheme, including Atum.
    expect(within(button).getByText('Atum').textContent).toBe('Atum')
    expect(button.querySelector('[data-atum-assistant-avatar]')?.getAttribute('aria-hidden')).toBe('true')
    expect(button.textContent).not.toContain('@agent-0123:test')
    expect(screen.queryByRole('button', { name: 'Thiết lập Atum' })).toBeNull()
  })
})

describe('cold-start preparation screen', () => {
  const owner = { userId: '@owner:test', deviceId: 'DEVICE' }

  const preparing: MatrixSnapshot = {
    ...signedOut,
    state: 'ready',
    identity: owner,
    domainEnabled: true,
    hermes: 'unconfigured',
    startup: { step: 'assistant', state: 'working' }
  }

  const plate = () => window.document.querySelector('[data-slot="matrix-startup"]')

  it('offers actual recovery at startup rather than trapping an encrypted identity behind Retry', async () => {
    const { bridge } = fixture(async () => ({
      ...preparing,
      readiness: { phase: 'blocked', step: 'assistant', code: 'recovery_required', since: 1 },
      security: { recovery: 'idle' }
    }))

    await waitFor(() => expect(plate()?.textContent).toContain('Unlock your assistant on this Mac'))
    const recovery = within(plate() as HTMLElement)
    expect(recovery.getByRole('button', { name: 'Set up recovery key' })).toBeTruthy()
    fireEvent.click(recovery.getByRole('button', { name: 'Use my recovery key' }))
    const key = recovery.getByLabelText('Recovery key')
    fireEvent.change(key, { target: { value: 'synthetic-recovery' } })
    fireEvent.click(recovery.getByRole('button', { name: 'Unlock' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'recoveryRestore', key: 'synthetic-recovery' })
    )
    expect(recovery.queryByLabelText('Their Atum ID')).toBeNull()
  })

  it('holds the window on the real step until the assistant and its model are ready, then lands in its chat', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { bridge, emit } = fixture(async () => ({ ...signedOut, state: 'connecting', identity: owner }))
    await waitFor(() => expect(plate()?.textContent).toContain('Signing you in…'))
    emit(preparing)
    await waitFor(() => expect(plate()?.textContent).toContain('Waking your assistant…'))
    emit({
      ...preparing,
      startup: { step: 'model', state: 'working' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' }
    })
    await waitFor(() => expect(plate()?.textContent).toContain("Connecting your assistant to Atum's model…"))
    vi.mocked(bridge.command).mockResolvedValueOnce('!assistant:test')
    emit({ ...preparing, startup: undefined, hermes: 'ready', assistant: { userId: '@atum:test', deviceId: 'ATUM' } })
    await passLaunch()
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'create', name: '', invite: ['@atum:test'], direct: true })
    )
    expect(bridge.connectHermes).toHaveBeenCalledWith('!assistant:test')
  })

  it('paints nothing of the chat shell over or through the launch on a cold start with a saved roster', async () => {
    // Owner, 2026-12-09: the cached roster leaked through the splash on cold launch.
    const cachedRoster = [{ roomId: '!saved:test', slot: 'chat' as const, name: 'Saved chat' }]
    const { view } = fixture(async () => ({ ...signedOut, state: 'connecting', identity: owner, cachedRoster }))

    // Frame 0, before main's first snapshot: only the bare window ground.
    expect(view.container.querySelector('[data-matrix-unsettled]')).not.toBeNull()
    expect(view.container.querySelector('[data-matrix-shell-layer]')).toBeNull()
    expect(screen.queryByText('Saved chat')).toBeNull()

    // The launch owns the window: nothing of the roster is drawn on the night, and the shell
    // hydrating behind it stays inert until the night lifts.
    await waitFor(() => expect(plate()).not.toBeNull())
    expect(within(plate() as HTMLElement).queryByText('Saved chat')).toBeNull()
    expect(plate()?.querySelector('aside')).toBeNull()
    expect(view.container.querySelector('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(true)
  })

  it('lands automatically on the roster cloud primary without a local assistant', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { bridge, emit } = fixture(async () => ({ ...signedOut, state: 'connecting', identity: owner }))
    await waitFor(() => expect(plate()).not.toBeNull())
    emit({
      ...preparing, assistant: undefined, startup: undefined,
      readiness: { phase: 'ready', since: 1 }, rooms: [],
      agents: [{
        principal: 'cloud-main', userId: '@cloud:test', isDefault: true,
        ready: true, hermes: 'unavailable', atumModel: true, answering: 'cloud'
      }]
    })
    vi.mocked(bridge.command).mockResolvedValueOnce('!cloud:test')
    await passLaunch()
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({
      kind: 'create', name: '', invite: ['@cloud:test'], direct: true
    }))
    expect(bridge.connectHermes).not.toHaveBeenCalled()
  })

  it.each([undefined, { state: 'unavailable' as const, since: 1 }])(
    'opens the shell without a roster wait, with setup notices suppressed (%s)', async agentRoster => {
      vi.useFakeTimers({ shouldAdvanceTime: true })

      const { view } = fixture(async () => ({
        ...preparing, assistant: undefined, startup: undefined, agents: undefined, agentRoster,
        readiness: { phase: 'ready', since: 1 }
      }))

      await passLaunch()
      await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
      expect(view.container.querySelector('[data-matrix-setup-card]')).toBeNull()
      expect(view.container.querySelector('[data-matrix-launch-notice]')).toBeNull()
      expect(screen.queryByText('Atum isn’t set up on this Mac yet.')).toBeNull()
    }
  )
  it('opens the product window for the launch the moment a sign-in lands, and keeps it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { bridge, emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    await waitFor(() => expect(bridge.setWindowMode).toHaveBeenLastCalledWith('auth'))
    emit({ ...signedOut, state: 'connecting', identity: owner })
    // Preserve user-visible identity, state and recovery behavior across connection changes.
    await waitFor(() => expect(plate()?.querySelector('.atum-launch-sun')).not.toBeNull())
    expect(plate()?.querySelector('[data-atum-auth]')).toBeNull()
    expect(bridge.setWindowMode).toHaveBeenLastCalledWith('normal')
    emit(preparing)
    await waitFor(() => expect(plate()?.textContent).toContain('Waking your assistant…'))
    emit({ ...preparing, startup: undefined, hermes: 'ready', assistant: { userId: '@atum:test', deviceId: 'ATUM' } })
    await passLaunch()
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    expect(vi.mocked(bridge.setWindowMode).mock.calls.map(([mode]) => mode)).toEqual(['auth', 'normal'])
  })
  it('asks for the one click an unfinished Atum account needs and keeps that genuine account gate', async () => {
    const { bridge } = fixture(async () => ({ ...preparing, startup: { step: 'assistant', state: 'action_required' } }))
    await waitFor(() => expect(plate()?.textContent).toContain('Your Atum account didn’t finish connecting'))
    expect(plate()?.querySelector('[data-atum-auth]')).toBeNull()
    await waitFor(() => expect(bridge.setWindowMode).toHaveBeenCalledWith('normal'))
    expect(bridge.setWindowMode).not.toHaveBeenCalledWith('auth')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(bridge.setupAssistant).toHaveBeenCalledOnce()
    expect(plate()).not.toBeNull()
    expect(within(plate() as HTMLElement).queryByRole('button', { name: 'Open Atum anyway' })).toBeNull()
  })
  it('does not let a failed legacy assistant model step hold launch', async () => {
    const { bridge } = fixture(async () => ({ ...preparing, startup: { step: 'model', state: 'failed' } }), 'vi')
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    expect(bridge.setupAssistant).not.toHaveBeenCalled()
  })
  it('never covers the sign-in screen, and stops a signed-in account whose chats never loaded on the launch', async () => {
    const { emit, bridge } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })
    expect(plate()).toBeNull()
    // The sign-in landed, then the session failed before its chats ever loaded.
    emit({ ...preparing, state: 'error', error: 'matrix_connection_failed' })
    await waitFor(() => expect(plate()?.textContent).toContain('Can’t reach Atum right now'))
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
    fireEvent.click(within(plate() as HTMLElement).getByRole('button', { name: 'Try again' }))
    expect(bridge.retry).toHaveBeenCalledOnce()
  })
  it('opens a saved account whose chat engine did not start on the launch’s stop, never the sign-in screen', async () => {
    const { bridge } = fixture(async () => ({
      ...signedOut,
      state: 'error',
      identity: owner,
      error: 'matrix_sdk_start_failed',
      domainEnabled: true,
      readiness: { phase: 'starting', step: 'signed_in', since: Date.now() }
    }))

    await waitFor(() => expect(plate()?.textContent).toContain('Couldn’t open your chats'))
    expect(plate()?.textContent).toContain(
      'You’re still signed in on this Mac. Try again — if it keeps happening, send us feedback.'
    )
    expect(window.document.querySelector('[data-atum-auth]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
    await waitFor(() => expect(bridge.setWindowMode).toHaveBeenCalledWith('normal'))
    expect(bridge.setWindowMode).not.toHaveBeenCalledWith('auth')
    // The quiet way out is still there: signing out, confirmed in place.
    fireEvent.click(within(plate() as HTMLElement).getByRole('button', { name: 'Sign out' }))
    expect(within(plate() as HTMLElement).getByText('Sign out of Atum on this Mac?')).toBeTruthy()
  })
})

describe('a new install opens straight on sign-in', () => {
  const macSpeaks = (languages: string[]) =>
    Object.defineProperty(window.navigator, 'languages', { configurable: true, get: () => languages })

  afterEach(() => {
    Reflect.deleteProperty(window.navigator, 'languages')
  })

  it('opens on the ways in, in the Mac’s language, with no language screen, story or overlay, and the switcher in the footer', async () => {
    window.localStorage.removeItem('io.atum.welcome.played')
    macSpeaks(['vi-VN', 'en-US'])
    const { bridge } = fixture(undefined, null)
    const google = await screen.findByRole('button', { name: 'Tiếp tục với Google' })
    expect(window.document.documentElement.lang).toBe('vi')
    expect(window.document.querySelector('[data-matrix-first-language]')).toBeNull()
    expect(window.document.querySelector('[data-slot="matrix-welcome"]')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(google.closest('[inert]')).toBeNull()
    expect(window.document.querySelector('[data-matrix-auth-footer] [data-matrix-language-settings]')).not.toBeNull()

    // The install's first sign-in carries the window's language as the owner's language.
    fireEvent.click(google)
    await waitFor(() => expect(bridge.signIn).toHaveBeenCalledExactlyOnceWith('google', 'vi'))
    expect(window.localStorage.getItem('io.atum.desktop.language.first')).toBe('vi')
  })

  it('carries the exact supported locale the footer switched the window to', async () => {
    window.localStorage.removeItem('io.atum.welcome.played')
    macSpeaks(['en-US'])
    const { bridge } = fixture(undefined, 'vi')
    fireEvent.click(await screen.findByRole('button', { name: 'Tiếp tục với Google' }))
    await waitFor(() => expect(bridge.signIn).toHaveBeenCalledExactlyOnceWith('google', 'vi'))
    cleanup()
    window.localStorage.removeItem('io.atum.welcome.played')
    window.localStorage.removeItem('io.atum.desktop.language.first')
    const japanese = fixture(undefined, 'ja')
    await waitFor(() => expect(window.document.querySelector('[data-matrix-sign-in]')).not.toBeNull())
    expect(window.document.documentElement.lang).toBe('ja')
    fireEvent.click(window.document.querySelector<HTMLButtonElement>('[data-matrix-sign-in]')!)
    await waitFor(() => expect(japanese.bridge.signIn).toHaveBeenCalledExactlyOnceWith('google', 'ja'))
  })

  it('signs an existing install in without a language, whatever older first-launch keys it kept', async () => {
    // welcome.played is set in beforeEach: an install that played the old story.
    window.localStorage.setItem('hermes.desktop.atum.welcomeSeen', 'true')
    const { bridge } = fixture(undefined, null)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }))
    await waitFor(() => expect(bridge.signIn).toHaveBeenCalledExactlyOnceWith('google'))
    expect(window.localStorage.getItem('io.atum.desktop.language.first')).toBeNull()
  })

  it('opens a new account’s first chat without any modal over it', async () => {
    window.localStorage.removeItem('hermes.desktop.atum.welcomeSeen')
    fixture(async () => ({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'D' },
      assistant: { userId: '@atum:test', deviceId: 'ATUM' },
      domainEnabled: true,
      hermes: 'ready',
      assistantPath: 'local',
      readiness: { phase: 'ready', since: 1 },
      agentRoster: { state: 'ready', since: 1 },
      firstRunWelcome: 'open',
      firstRunOpen: true,
      roomId: '!room:test',
      rooms: [{ id: '!room:test', name: 'Atum', membership: 'join', encrypted: true, direct: true, assistant: true }],
      messages: []
    }))

    await waitFor(
      () => expect(window.document.querySelector('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(false),
      LAUNCH_OPENS
    )
    expect(screen.queryByRole('dialog', { name: 'How Atum works' })).toBeNull()
    expect(window.document.querySelector('[data-slot="atum-orientation"]')).toBeNull()
  })

  it('signs in without a language when this install has signed in before', async () => {
    const { bridge } = fixture()
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }))
    await waitFor(() => expect(bridge.signIn).toHaveBeenCalledExactlyOnceWith('google'))
  })

  it('writes the choice to the account it signs in to, once, and speaks it from the first signed-in frame', async () => {
    window.localStorage.setItem('io.atum.desktop.language.first', 'vi')
    const { bridge, emit } = fixture(undefined, 'en')
    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'D' },
      displayPreferences: {
        appearance: { value: 'system', writable: true },
        textSize: { value: 100, writable: true },
        language: { value: 'en', writable: true }
      }
    })
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({
        kind: 'displayPreference',
        identity: { userId: '@owner:test', deviceId: 'D' },
        field: 'language',
        value: 'vi',
        onlyIfUnset: true
      })
    )
    expect(window.document.documentElement.lang).toBe('vi')
    await waitFor(() => expect(window.localStorage.getItem('io.atum.desktop.language.first')).toBeNull())
    // Main publishes the account's new value; the window keeps speaking it.
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'D' },
      displayPreferences: {
        appearance: { value: 'system', writable: true },
        textSize: { value: 100, writable: true },
        language: { value: 'vi', writable: true }
      }
    })
    await waitFor(() => expect(window.document.documentElement.lang).toBe('vi'))
    expect(vi.mocked(bridge.command).mock.calls.filter(call => (call[0] as { kind?: string }).kind === 'displayPreference')).toHaveLength(1)
  })

  it('never overwrites a saved account language after an upgraded session signs out, or carries a pending seed across accounts', async () => {
    // 1. Upgraded profile: signed in with no story marker -> must mark install seeded so sign-out never treats it as fresh.
    window.localStorage.removeItem('io.atum.welcome.played')
    window.localStorage.removeItem('io.atum.desktop.language.first')
    macSpeaks(['vi-VN'])
    const upgraded = fixture(
      async () => ({
        ...signedOut,
        state: 'ready',
        identity: { userId: '@alice:test', deviceId: 'D1' },
        displayPreferences: {
          appearance: { value: 'system', writable: true },
          textSize: { value: 100, writable: true },
          language: { value: 'en', writable: true }
        }
      }),
      null
    )
    await waitFor(() => expect(window.localStorage.getItem('io.atum.welcome.played')).toBe('1'))
    upgraded.emit({ ...signedOut, state: 'signed_out', identity: null })
    fireEvent.click(await screen.findByRole('button', { name: 'Tiếp tục với Google' }))
    await waitFor(() => expect(upgraded.bridge.signIn).toHaveBeenCalledExactlyOnceWith('google'))
    expect(window.localStorage.getItem('io.atum.desktop.language.first')).toBeNull()

    // 2. Pending seed from account A signing out before ready must not carry into account B.
    cleanup()
    window.localStorage.setItem('io.atum.welcome.played', '1')
    window.localStorage.setItem('io.atum.desktop.language.first', 'vi')
    const carry = fixture(undefined, 'vi')
    await screen.findByRole('button', { name: 'Tiếp tục với Google' })
    carry.emit({
      ...signedOut,
      state: 'connecting',
      identity: { userId: '@first:test', deviceId: 'D1' },
      displayPreferences: {
        appearance: { value: 'system', writable: false },
        textSize: { value: 100, writable: false },
        language: { value: 'en', writable: false }
      }
    })
    carry.emit({ ...signedOut, state: 'signed_out', identity: null })
    await waitFor(() => expect(window.localStorage.getItem('io.atum.desktop.language.first')).toBeNull())
    carry.emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@second:test', deviceId: 'D2' },
      displayPreferences: {
        appearance: { value: 'system', writable: true },
        textSize: { value: 100, writable: true },
        language: { value: 'en', writable: true }
      }
    })
    await waitFor(() => expect(window.document.documentElement.lang).toBe('en'))
    expect(
      vi.mocked(carry.bridge.command).mock.calls.filter(call => (call[0] as { kind?: string }).kind === 'displayPreference')
    ).toHaveLength(0)
  })

  it('still renders sign-in and signs in cleanly when the localStorage getter throws SecurityError', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage')
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError')
      }
    })

    try {
      macSpeaks(['en-US'])
      const { bridge } = fixture(undefined, null)
      const google = await screen.findByRole('button', { name: 'Continue with Google' })
      fireEvent.click(google)
      await waitFor(() => expect(bridge.signIn).toHaveBeenCalledExactlyOnceWith('google'))
    } finally {
      if (original) {
        Object.defineProperty(window, 'localStorage', original)
      }
    }
  })
})

describe('the sign-in screen asks one thing', () => {
  it('offers only the ways in, with the terms, sharing and the language quiet in its footer: no Mac access guide', async () => {
    const { bridge } = fixture()
    const native = { status: vi.fn(), openSettings: vi.fn() }
    bridge.permissions = native
    await screen.findByRole('button', { name: 'Continue with Google' })
    const auth = window.document.querySelector<HTMLElement>('[data-atum-auth]')!
    expect(within(auth).queryByRole('button', { name: 'Review Mac access' })).toBeNull()
    expect(window.document.querySelector('[data-matrix-permission-guide]')).toBeNull()
    // Only ways in under the welcome: no reconnecting, no signing out.
    const ways = auth.querySelector<HTMLElement>('[data-matrix-ways-in]')!
    expect(
      within(ways)
        .getAllByRole('button')
        .map(button => button.textContent)
    ).toEqual(['Continue with Apple', 'Continue with Google', 'Continue with email'])
    expect(within(auth).queryByRole('button', { name: 'Reconnect' })).toBeNull()
    expect(within(auth).queryByRole('button', { name: 'Sign out' })).toBeNull()

    for (const control of within(auth).queryAllByRole('switch')) {
      expect(control.closest('[data-matrix-auth-footer]')).not.toBeNull()
    }

    expect(native.status).not.toHaveBeenCalled()
  })
})

describe('a session the sign-in server ended ', () => {
  const owner = { userId: '@owner:test', deviceId: 'MINI' }
  // As main publishes it (session-route.ts matrixSessionEndedSnapshot): no account open.
  const ended: MatrixSnapshot = { ...signedOut, error: 'matrix_session_ended', domainEnabled: true }

  it('opens on the compact sign-in with the notice, never the account card or Try again, and signs the same person back in', async () => {
    window.localStorage.setItem('io.atum.welcome.played', '1')
    const { bridge, emit } = fixture(async () => ended)

    expect((await screen.findByRole('status')).textContent).toBe(
      'You were signed out on this Mac. Sign in again to continue.'
    )
    expect(window.document.querySelector('[data-matrix-account-unavailable]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    await waitFor(() => expect(bridge.setWindowMode).toHaveBeenCalledWith('auth'))
    expect(bridge.setWindowMode).not.toHaveBeenCalledWith('normal')

    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(bridge.signIn).toHaveBeenCalledExactlyOnceWith('google')
    // Main's sign-in over the ended record: the same account, back in its product window.
    emit({ ...ended, state: 'signing_in', error: null })
    expect(screen.queryByRole('status')?.textContent ?? '').not.toContain('You were signed out')
    emit({ ...signedOut, state: 'connecting', identity: owner, error: null, domainEnabled: true })
    await waitFor(() => expect(bridge.setWindowMode).toHaveBeenLastCalledWith('normal'))
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
  })

  it('keeps the notice when the person cancels the browser trip, since the account still waits', async () => {
    window.localStorage.setItem('io.atum.welcome.played', '1')
    const { emit } = fixture(async () => ended)
    await screen.findByRole('status')
    emit({ ...ended, state: 'signing_in', error: null })
    emit(ended)

    expect((await screen.findByRole('status')).textContent).toBe(
      'You were signed out on this Mac. Sign in again to continue.'
    )
  })

  it('refuses another account in the same window and offers signing out, confirmed', async () => {
    window.localStorage.setItem('io.atum.welcome.played', '1')
    const { bridge, emit } = fixture(async () => ended)
    await screen.findByRole('status')
    emit({ ...ended, error: 'matrix_account_mismatch' })

    expect((await screen.findByRole('status')).textContent).toContain('a different Atum account')
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out anyway' }))
    await waitFor(() => expect(bridge.signOut).toHaveBeenCalledOnce())
  })
})

describe('the local assistant path (plan 2026-09-26-reliable-local-first-chat)', () => {
  const owner = { userId: '@owner:test', deviceId: 'DEVICE' }
  const turnId = '00000000-0000-4000-8000-31f949766961'
  const plate = () => window.document.querySelector('[data-slot="matrix-startup"]')

  const ready: MatrixSnapshot = {
    ...signedOut,
    state: 'ready',
    identity: owner,
    assistant: { userId: '@atum:test', deviceId: 'ATUM' },
    domainEnabled: true,
    hermes: 'ready',
    assistantPath: 'local',
    readiness: { phase: 'ready', since: 1 },
    roomId: '!assistant:test',
    rooms: [
      {
        ...assistantFields,
        id: '!assistant:test',
        name: 'Atum',
        membership: 'join',
        encrypted: true,
        direct: true,
        assistant: true
      }
    ]
  }

  const gate = (readiness: MatrixSnapshot['readiness']): MatrixSnapshot => ({ ...ready, readiness })

  function taskDrive(
    taskStatus: MatrixDriveBridge['taskStatus'] = vi.fn(async () => ({ state: 'ready' as const })),
    sendTask: MatrixDriveBridge['sendTask'] = vi.fn(async () => ({ state: 'sent' as const, eventId: '$task' })),
    rows: MatrixDriveView['rows'] = []
  ) {
    const view: MatrixDriveView = { state: 'ready', revision: 9, rows, canGoBack: false, truncated: false }
    // Like the preload (ipcRenderer.on), every subscriber hears each view: the chat and the rail's Drive badge.
    const listeners = new Set<(next: typeof view) => void>()

    const bridge: MatrixDriveBridge = {
      read: vi.fn(async () => view),
      connect: vi.fn(async () => view),
      chooseFolder: vi.fn(async () => ({ cancelled: true as const })),
      cancelSignIn: vi.fn(async () => view),
      disconnect: vi.fn(async () => ({ ...view, state: 'disconnected' as const })),
      enter: vi.fn(async () => view),
      back: vi.fn(async () => view),
      preview: vi.fn(async () => ({
        token: 'drive-preview',
        name: 'notes.txt',
        kind: 'text' as const,
        text: 'Preview notes',
        size: 13,
        modifiedAt: 1
      })),
      closePreview: vi.fn(async () => {}),
      open: vi.fn(async () => {}),
      reveal: vi.fn(async () => {}),
      taskStatus,
      sendTask,
      subscribe: vi.fn(next => {
        listeners.add(next)

        return vi.fn(() => void listeners.delete(next))
      })
    }

    return { bridge, sendTask, taskStatus, emit: (next = view) => act(() => listeners.forEach(each => each(next))) }
  }

  function stageTask() {
    act(() => {
      setMatrixDriveTaskScope({ ...owner, roomId: '!assistant:test' }, 9)
      selectMatrixDriveFile('opaque-notes', 'notes.txt', 'read')
    })
  }

  async function openChat(snapshot: MatrixSnapshot = ready, drive?: MatrixDriveBridge) {
    const harness = fixture(async () => snapshot, 'en', undefined, undefined, drive)

    if (snapshot.readiness?.phase === 'blocked' || snapshot.readiness?.phase === 'degraded') {
      await waitForLaunchToOpen()
    }

    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)

    return harness
  }

  it("gives the pet one ground: the composer's own top edge, inside the dock", async () => {
    const { bridge, view } = await openChat()
    await screen.findByRole('textbox', { name: COMPOSER })

    const composer = view.container.querySelector<HTMLElement>('[data-slot="composer-surface"]')!

    expect(composer.dataset.petPerch).toBe('composer')
    expect(composer.closest('[data-matrix-composer-dock]')).not.toBeNull()
    // No separate floor marker behind the glass: the rim is the ground now.
    expect(view.container.querySelector('[data-pet-floor]')).toBeNull()
    expect(composer.querySelector('[data-slot="composer-actions"]')).not.toBeNull()
  })

  it('opens the composer plus as a small menu instead of the file picker', async () => {
    await openChat()
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    const root = composer.closest<HTMLElement>('[data-slot="composer-root"]')!
    const trigger = within(root).getByRole('button', { name: 'More actions' })

    // The two attach entries are both the ordinary picker: images, and everything else.
    expect((within(root).getByLabelText('Photos and videos') as HTMLInputElement).accept).toBe('image/*,video/*')
    expect(within(root).getByLabelText('Attach file (up to 20 MB)')).toBeTruthy()

    fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(trigger, { button: 0, pointerType: 'mouse' })
    fireEvent.click(trigger)

    const menu = await screen.findByRole('menu')

    // This assistant chat has no routines bridge and no Store roster: only attach applies.
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map(item => item.textContent)
    ).toEqual(['Photos and videos', 'Files'])

    fireEvent.change(composer, { target: { value: 'Keep this draft' } })
    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect((composer as HTMLTextAreaElement).value).toBe('Keep this draft')
  })

  it('always draws Drive and lets its page own unavailable and recovery states', async () => {
    const unavailable: MatrixDriveView = {
      state: 'unavailable',
      revision: 1,
      rows: [],
      canGoBack: false,
      truncated: false
    }

    const listeners = new Set<(next: MatrixDriveView) => void>()
    let current = unavailable

    const drive = {
      read: vi.fn(async () => current),
      subscribe: vi.fn((listener: (next: MatrixDriveView) => void) => {
        listeners.add(listener)

        return () => listeners.delete(listener)
      }),
      taskStatus: vi.fn(async () => ({ state: 'unavailable' as const }))
    } as unknown as MatrixDriveBridge

    const push = (next: MatrixDriveView) =>
      act(() => {
        current = next
        listeners.forEach(listener => listener(next))
      })

    await openChat(ready, drive)
    await waitFor(() => expect(drive.read).toHaveBeenCalled())
    await waitFor(() => expect(window.document.querySelector('[data-atum-nav-home]')).toBeTruthy())
    expect(window.document.querySelector('[data-atum-nav-drive]')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Atum Drive' }))
    expect(await screen.findByText('Atum Drive is coming soon')).toBeTruthy()
    push({ ...unavailable, state: 'disconnected', revision: 2 })
    expect(await screen.findByText('Getting your Drive ready — about a minute')).toBeTruthy()
    push({ ...unavailable, revision: 3 })
    expect(await screen.findByText('Atum Drive is coming soon')).toBeTruthy()
    expect(
      screen.getAllByRole('button', { name: 'Atum Drive' }).some(button => button.hasAttribute('data-atum-nav-drive'))
    ).toBe(true)
  })

  it('opens a Drive row in the side panel and Ask returns to the active chat with read authority', async () => {
    const drive = taskDrive(undefined, undefined, [
      { id: 'opaque-notes', name: 'notes.txt', kind: 'file', size: 13, modifiedAt: 1 }
    ])

    await openChat(ready, drive.bridge)

    fireEvent.click(screen.getByRole('button', { name: 'Atum Drive' }))
    await screen.findByRole('heading', { name: 'Recents' })
    fireEvent.doubleClick(window.document.querySelector<HTMLElement>('[data-matrix-drive-item="opaque-notes"]')!)
    await screen.findByText('Preview notes')
    fireEvent.click(screen.getByRole('button', { name: 'Ask Atum about this' }))

    expect(await screen.findByRole('textbox', { name: COMPOSER })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Recents' })).toBeNull()
    expect($matrixDriveTaskSelection.get()).toMatchObject({
      revision: 9,
      scope: { ...owner, roomId: '!assistant:test' },
      selections: [{ id: 'opaque-notes', name: 'notes.txt', mode: 'read' }]
    })
    await waitFor(() => expect(drive.bridge.closePreview).toHaveBeenCalledWith('drive-preview'))
  })

  it('releases startup to human chat and the account menu when native agent authority disappears', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { emit, bridge } = fixture(async () => gate({ phase: 'starting', step: 'signed_in', since: 1 }))
    await screen.findByRole('progressbar', { name: 'Opening Atum' })
    emit({
      ...ready,
      assistant: undefined,
      agents: undefined,
      readiness: undefined,
      startup: undefined,
      hermes: 'unavailable'
    })
    await passLaunch()
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    const account = await screen.findByRole('button', { name: 'Account: owner' })
    expect(account.closest('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(false)
    fireEvent.pointerDown(account, { button: 0 })
    expect(await screen.findByRole('menu')).toBeTruthy()
    expect(bridge.setupAssistant).not.toHaveBeenCalled()
    expect(bridge.signIn).not.toHaveBeenCalled()
  })

  it('opens automatically during a setup cooldown while assistant sending remains paused', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { emit, bridge } = fixture(async () => gate({ phase: 'starting', step: 'signed_in', since: 1 }))
    await screen.findByRole('progressbar', { name: 'Opening Atum' })
    const retryAt = Date.now() + 12 * 60 * 60_000
    const waiting = gate({ phase: 'starting', step: 'assistant', code: 'rate_limited', since: 1, retryAt })
    emit(waiting)
    await passLaunch()
    await waitForLaunchToOpen()
    const notice = await screen.findByText(/Assistant setup is waiting for a limit to reset/)
    expect(notice.textContent).toContain('Next setup attempt:')
    expect(notice.textContent).toContain('resumes setup automatically')
    // Paused with words in the box (an empty box is muted anyway).
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Hi' } })
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    const account = screen.getByRole('button', { name: 'Account: owner' })
    expect(account.closest('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(false)
    fireEvent.pointerDown(account, { button: 0 })
    expect(await screen.findByRole('menu')).toBeTruthy()
    expect(bridge.retryReadiness).not.toHaveBeenCalled()
    expect(bridge.setupAssistant).not.toHaveBeenCalled()
    expect(waiting.readiness?.phase).toBe('starting')
    emit(ready)
    await waitFor(() => expect(screen.queryByText(/Assistant setup is waiting for a limit to reset/)).toBeNull())
  })

  it('says a start after launch only in the message box, however slow, never as lines in its chat', async () => {
    const { emit } = fixture(async () => ready)
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    emit(gate({ phase: 'starting', step: 'hermes', since: Date.now() }))
    const notice = () => window.document.querySelector('[data-matrix-launch-notice]')
    const placeholder = () => screen.getByRole('textbox', { name: COMPOSER }).getAttribute('placeholder')
    await waitFor(() => expect(placeholder()).toBe('Atum is starting… You can type ahead.'))
    expect(notice()).toBeNull()
    expect(plate()).toBeNull()
    // A slow one says nothing more in the chat: no "Preparing its workspace…".
    emit(gate({ phase: 'starting', step: 'hermes', since: Date.now() - 31_000 }))
    await waitFor(() => expect(placeholder()).toBe('Atum is starting… You can type ahead.'))
    expect(notice()).toBeNull()
    expect(screen.queryByText(/Preparing its workspace…|Atum is getting ready…/)).toBeNull()
    expect(window.document.querySelector('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(false)
    emit(gate({ phase: 'starting', step: 'ai', since: Date.now() - 31_000 }))
    await waitFor(() => expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true))
    expect(screen.queryByText("Connecting to Atum's AI…")).toBeNull()
    emit(ready)
    await waitFor(() => expect(placeholder()).not.toBe('Atum is starting… You can type ahead.'))
  })

  it('says an AI outage in the assistant’s chat with Try again, and keeps the window open', async () => {
    // An outage that outlasted a launch's settling (a fresh one stays quiet: agent-attention.ts).
    const { bridge } = fixture(async () =>
      gate({ phase: 'blocked', step: 'ai', code: 'ai_unavailable', since: Date.now() - 10_000 })
    )

    await waitForLaunchToOpen()
    expect(await screen.findByText('Atum’s AI isn’t responding')).toBeTruthy()
    expect(screen.queryByText('Check your internet connection.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(bridge.retryReadiness).toHaveBeenCalledOnce()
  })

  it('adds the connection hint after two minutes blocked', async () => {
    fixture(async () =>
      gate({ phase: 'blocked', step: 'signed_in', code: 'chat_unreachable', since: Date.now() - 3 * 60_000 })
    )
    await waitFor(() => expect(plate()?.textContent).toContain('Check your internet connection.'))
  })

  // A cause every assistant shares is said once, as the title bar's indicator item (quiet
  // verification, 2026-10-06 check): the open chat has no card for it, its message box names it.
  it('offers the latest Atum, not a retry that cannot help, when the install itself is damaged', async () => {
    const { bridge } = fixture(async () =>
      gate({ phase: 'blocked', step: 'hermes', code: 'runtime_invalid', since: Date.now() })
    )

    await waitForLaunchToOpen()
    const indicator = await screen.findByRole('button', { name: /Needs you: Update Atum$/ })
    expect(window.document.querySelector('[data-matrix-launch-notice]')).toBeNull()
    expect(screen.getByRole('textbox', { name: COMPOSER }).getAttribute('placeholder')).toBe('Update Atum')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    fireEvent.pointerDown(indicator, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.click(await screen.findByRole('button', { name: /^Update Atum/ }))
    await waitFor(() => expect(bridge.openLink).toHaveBeenCalledWith(ATUM_LINKS.download))
    expect(bridge.retryReadiness).not.toHaveBeenCalled()
  })

  it('explains withdrawn execution without reconnect, retry or an irrelevant network hint', async () => {
    const { bridge } = fixture(async () =>
      gate({ phase: 'blocked', step: 'authority', code: 'authority_withdrawn', since: Date.now() - 3 * 60_000 })
    )

    await waitForLaunchToOpen()
    expect(await screen.findByText(/This Mac can no longer run this assistant/)).toBeTruthy()
    expect(screen.getByText(/Your chats and saved setup are kept/)).toBeTruthy()
    expect(screen.queryByText('Check your internet connection.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Connect assistant' })).toBeNull()
    expect(bridge.retryReadiness).not.toHaveBeenCalled()
    expect(bridge.setupAssistant).not.toHaveBeenCalled()
  })

  it('says running out of Protons once, in the indicator, and tops up from there', async () => {
    const { bridge } = fixture(async () =>
      gate({ phase: 'blocked', step: 'ai', code: 'out_of_protons', since: Date.now() })
    )

    await waitForLaunchToOpen()
    const indicator = await screen.findByRole('button', { name: /Needs you: Out of Protons$/ })
    expect(window.document.querySelector('[data-matrix-launch-notice]')).toBeNull()
    expect(screen.getByRole('textbox', { name: COMPOSER }).getAttribute('placeholder')).toBe(
      'Top up Protons to continue.'
    )
    expect(screen.queryByRole('button', { name: 'Proton purchase terms' })).toBeNull()
    fireEvent.pointerDown(indicator, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.click(await screen.findByRole('button', { name: /^Out of Protons/ }))
    await waitFor(() => expect(bridge.openTopUp).toHaveBeenCalledOnce())
  })

  it('opens Connections from the cloud-only out-of-Protons model action', async () => {
    fixture(async () => ({
      ...gate({ phase: 'blocked', step: 'ai', code: 'out_of_protons', since: Date.now() }),
      roomId: null,
      rooms: []
    }))

    await waitForLaunchToOpen()
    fireEvent.click(await screen.findByRole('button', { name: 'Use your ChatGPT or OpenCode plan' }))
    const settings = window.document.querySelector<HTMLElement>('[data-matrix-settings]')!

    await waitFor(() => expect(settings.hidden).toBe(false))
    expect(settings.querySelector('[data-matrix-settings-pane="connections"]')?.getAttribute('aria-current')).toBe('page')
    expect(settings.querySelector('[data-matrix-settings-section="subscriptions"]')).toBeTruthy()
  })

  it('pauses sending when Protons run out mid-chat, with the top-up and a model of their own', async () => {
    const pages: MatrixPagesBridge = {
      open: vi.fn(async () => ({ viewId: 'runtime-page' })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    const { bridge } = fixture(
      async () => ({
        ...ready,
        readiness: { phase: 'degraded', step: 'ai', code: 'out_of_protons', since: 1 },
        atumModel: true,
        rooms: [{ ...ready.rooms[0]!, agentPrincipal: 'agent-atum' }],
        agents: [
          {
            principal: 'agent-atum',
            userId: '@atum:test',
            name: 'Atum',
            isDefault: true,
            ready: true,
            hermes: 'ready',
            // As main publishes it: each agent's own readiness (main.ts `readinessOf`).
            readiness: { phase: 'degraded', step: 'ai', code: 'out_of_protons', since: 1 },
            atumModel: true
          }
        ]
      }),
      'en',
      pages
    )

    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    // Said once, in the indicator; the message box says sending waits on it.
    const indicator = await screen.findByRole('button', { name: /Needs you: Out of Protons$/ })
    expect(window.document.querySelector('[data-matrix-launch-notice]')).toBeNull()
    expect(screen.getByRole('textbox', { name: COMPOSER }).getAttribute('placeholder')).toBe(
      'Top up Protons to continue.'
    )
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Hi' } })
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    // No Store checkout in this build: the top-up is Atum's payments page.
    fireEvent.pointerDown(indicator, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.click(await screen.findByRole('button', { name: /^Out of Protons/ }))
    await waitFor(() => expect(bridge.openTopUp).toHaveBeenCalledOnce())
    // A model of their own stays one step away, in the message box's model menu.
    fireEvent.click(screen.getByRole('button', { name: 'Model: GPT-6 Luna' }))
    const modelCard = within(await screen.findByRole('dialog', { name: 'Model' }))
    fireEvent.click(modelCard.getByRole('button', { name: CONNECTIONS }))
    const settings = () => window.document.querySelector<HTMLElement>('[data-matrix-settings]')!
    await waitFor(() => expect(settings().hidden).toBe(false))
    expect(
      settings().querySelector('[data-matrix-settings-pane="connections"]')?.getAttribute('aria-current')
    ).toBe('page')
    expect(settings().querySelector('[data-matrix-settings-section="subscriptions"]')).toBeTruthy()
    expect(pages.open).not.toHaveBeenCalled()
  })

  it('sends an out-of-Protons top-up to the Store’s own checkout when the build has one', async () => {
    const { bridge } = fixture(async () => ({
      ...ready,
      readiness: { phase: 'degraded', step: 'ai', code: 'out_of_protons', since: 1 },
      atumModel: true,
      apps: { state: 'ready', apps: [], connections: {} },
      checkout: {
        state: 'ready',
        packs: [],
        checkoutOpen: true,
        order: null,
        reconciliationPending: false,
        intent: null
      }
    }))

    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    fireEvent.pointerDown(await screen.findByRole('button', { name: /Needs you: Out of Protons$/ }), {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse'
    })
    fireEvent.click(await screen.findByRole('button', { name: /^Out of Protons/ }))
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'discoverApps' }))
    expect(bridge.openTopUp).not.toHaveBeenCalled()
  })

  it('opens when the gate is ready', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { emit } = fixture(async () => gate({ phase: 'starting', step: 'signed_in', since: Date.now() }))
    await waitFor(() => expect(plate()?.textContent).toContain('Signing you in…'))
    emit(ready)
    await passLaunch()
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
  })

  it('keeps sign-in behind loading, then opens into the chat while the assistant still starts (NF-2)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { emit } = fixture(async () => gate({ phase: 'starting', step: 'signed_in', since: Date.now() }))
    await waitFor(() => expect(plate()?.textContent).toContain('Signing you in…'))
    const bar = within(plate() as HTMLElement).getByRole('progressbar', { name: 'Opening Atum' })
    expect(Number(bar.getAttribute('aria-valuenow'))).toBeLessThan(100)
    // The chats are ready while the assistant's own start still runs: the window opens into the chat, and the assistant's
    // start stays local to its message box (no loading screen, no progress lines in the chat).
    emit(gate({ phase: 'starting', step: 'hermes', since: Date.now() - 31_000 }))
    await passLaunch()
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: COMPOSER }).getAttribute('placeholder')).toBe(
        'Atum is starting… You can type ahead.'
      )
    )
    expect(plate()).toBeNull()
    expect(window.document.querySelector('[data-matrix-launch-notice]')).toBeNull()
    // Typing ahead hides the placeholder: the same words stay, faint, under the box, so Enter
    // doing nothing yet is never unexplained.
    const hint = () => window.document.querySelector('[data-matrix-paused-hint]')
    expect(hint()).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Hi' } })
    await waitFor(() => expect(hint()?.textContent).toBe('Atum is starting… You can type ahead.'))
    emit(ready)
    await waitFor(() => expect(hint()).toBeNull())
  })

  it('says so when the chats keep loading, then that it can take a minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fixture(async () => gate({ phase: 'starting', step: 'signed_in', since: Date.now() }))
    await waitFor(() => expect(plate()?.textContent).toContain('Signing you in…'))
    expect(plate()?.textContent).not.toContain('Still working on it…')
    await act(async () => vi.advanceTimersByTime(6_000))
    expect(plate()?.textContent).toContain('Still working on it…')
    await act(async () => vi.advanceTimersByTime(30_000))
    expect(plate()?.textContent).toContain('This step can take a minute.')
  })

  it('stops the bar and marks the step that stopped while the chats cannot load', async () => {
    fixture(async () => gate({ phase: 'blocked', step: 'signed_in', code: 'chat_unreachable', since: Date.now() }))
    await waitFor(() => expect(plate()?.textContent).toContain('Can’t reach your chats right now'))
    expect(within(plate() as HTMLElement).queryByRole('progressbar')).toBeNull()

    const steps = [...(plate() as HTMLElement).querySelectorAll('[data-slot="matrix-startup-steps"] li')].map(step =>
      step.getAttribute('data-state')
    )

    expect(steps).toEqual(['failed'])
    // Nothing to open to yet: the way out is feedback and signing out, not "open anyway".
    expect(within(plate() as HTMLElement).queryByRole('button', { name: 'Open Atum anyway' })).toBeNull()
    expect(within(plate() as HTMLElement).getByRole('button', { name: 'Sign out' })).toBeTruthy()
  })

  it('keeps the window behind the launch, and its native pages, out of reach until it opens', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })

    const pages: MatrixPagesBridge = {
      open: vi.fn(async () => ({ viewId: 'launch-page' })),
      setBounds: vi.fn(async () => ({ ok: true as const })),
      setVisibility: vi.fn(async () => ({ ok: true as const })),
      focus: vi.fn(async () => ({ ok: true as const })),
      close: vi.fn(async () => ({ ok: true as const })),
      onState: vi.fn(() => vi.fn())
    }

    const agents: MatrixAgentView[] = [
      {
        principal: 'agent-1',
        userId: '@atum:test',
        name: 'Atum',
        isDefault: true,
        ready: true,
        hermes: 'ready',
        atumModel: true
      }
    ]

    const layer = () => window.document.querySelector('[data-matrix-shell-layer]')

    const { emit } = fixture(
      async () => ({
        ...gate({ phase: 'starting', step: 'signed_in', since: Date.now() }),
        agents,
        companyWorkspaceEnabled: true
      }),
      'en',
      pages,
      undefined,
      undefined,
      companyWorkspace()
    )

    await waitFor(() => expect(plate()).not.toBeNull())
    expect(layer()?.hasAttribute('inert')).toBe(true)
    // The launch owns focus: Settings and its native pages cannot open behind it.
    fireEvent.keyDown(window, { key: ',', code: 'Comma', metaKey: true })
    const settings = window.document.querySelector<HTMLElement>('[data-matrix-settings]')!
    expect(settings.hidden).toBe(true)
    expect(pages.open).not.toHaveBeenCalled()

    emit({ ...ready, agents, companyWorkspaceEnabled: true })
    await passLaunch()
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    expect(layer()?.hasAttribute('inert')).toBe(false)

    await screen.findByRole('button', { name: 'Account: owner' })
    fireEvent.keyDown(window, { key: ',', code: 'Comma', metaKey: true })
    fireEvent.click(settings.querySelector('[data-matrix-settings-pane="advanced"]')!)
    const advanced = within(settings).getByRole('dialog', { name: 'Advanced' })
    fireEvent.click(within(advanced).getByRole('button', { name: /^Scheduled tasks/ }))
    await waitFor(() => expect(pages.open).toHaveBeenCalledWith(expect.objectContaining({ page: 'scheduled' })))
    await waitFor(() =>
      expect(pages.setVisibility).toHaveBeenLastCalledWith({
        viewId: 'launch-page',
        visible: true,
        overlayActive: false
      })
    )
  })

  it('falls back from the finale with the gate, below 100, and opens once it is ready again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { emit } = fixture(async () => gate({ phase: 'starting', step: 'signed_in', since: Date.now() }))
    await waitFor(() => expect(plate()?.textContent).toContain('Signing you in…'))

    const progress = () =>
      Number(
        within(plate() as HTMLElement)
          .getByRole('progressbar')
          .getAttribute('aria-valuenow')
      )

    for (const into of [200, 700]) {
      // Ready: the finale starts. Then the gate falls back, during the flash (200 ms) and
      // during the flight (700 ms): the launch stays, below 100, past where it would have ended.
      emit(ready)
      await act(async () => vi.advanceTimersByTime(into))
      emit(gate({ phase: 'starting', step: 'signed_in', since: Date.now() }))
      await act(async () => vi.advanceTimersByTime(3_000))
      expect(plate()).not.toBeNull()
      expect(progress()).toBeLessThan(100)
    }

    emit(ready)
    await act(async () => vi.advanceTimersByTime(3_000))
    expect(plate()).toBeNull()
  })

  it('opens straight to the chat, with no launch at all, when nothing is left to wait for', async () => {
    const seen: boolean[] = []
    const observer = new MutationObserver(() => seen.push(Boolean(plate())))
    observer.observe(window.document.body, { childList: true, subtree: true })
    await openChat()
    observer.disconnect()
    expect(seen.some(Boolean)).toBe(false)
  })

  it('sends straight to this Mac: no assistant server path, no dialog', async () => {
    const { bridge } = await openChat()
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Plan the next task' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledWith('!assistant:test', 'Plan the next task'))
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
  })

  /** The transcript's messages holding these words (never the message box). */
  const bubbles = (words: string) =>
    [...window.document.querySelectorAll<HTMLElement>('[data-matrix-message-id]')].filter(found =>
      found.textContent?.includes(words)
    )

  it('shows your message the moment you press Send, before this Mac has even kept it, then never twice', async () => {
    const { bridge, emit } = await openChat()
    let accept!: (value: { turnId: string }) => void
    vi.mocked(bridge.sendTurn).mockImplementationOnce(() => new Promise(resolve => (accept = resolve)))
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Hi there' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    // Main has not answered yet: the bubble is already there, with a small sending clock.
    const root = await waitFor(() => {
      const found = bubbles('Hi there')

      expect(found).toHaveLength(1)

      return found[0]!
    })

    expect(root.dataset.matrixMessageId).toMatch(/^echo-/)
    expect(within(root).getByRole('status', { name: 'Sending' })).toBeTruthy()

    const turnId = '00000000-0000-4000-8000-87d96e07d1bf'
    emit({
      ...ready,
      localTurns: [
        {
          turnId,
          roomId: '!assistant:test',
          text: 'Hi there',
          createdAt: Date.now(),
          state: 'waiting',
          synced: { question: false, answer: false }
        }
      ]
    })
    await act(async () => accept({ turnId }))
    await waitFor(() =>
      expect(bubbles('Hi there').map(found => found.dataset.matrixMessageId)).toEqual([`local-q-${turnId}`])
    )
    expect(screen.queryByRole('status', { name: 'Sending' })).toBeNull()
  })

  /** The window's failure band (its one line and its Try again). */
  const band = () => window.document.querySelector<HTMLElement>('[data-matrix-failure]')

  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // finishing another step" while the assistant could not start at all.
  it('keeps the words of a send this Mac could not take in the box, says why in one line, and Try again sends them', async () => {
    const { bridge } = await openChat()
    vi.mocked(bridge.sendTurn).mockRejectedValueOnce(new Error('matrix_not_ready'))
    const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: 'Try me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(band()?.dataset.matrixFailure).toBe('not_ready'))
    expect(band()!.textContent).toContain('Atum isn’t ready yet, so nothing was sent. Try again in a moment.')
    expect(band()!.textContent).not.toContain('finishing another step')
    await waitFor(() => expect(composer.value).toBe('Try me'))
    // Never twice: the words are in the box, not also in the chat as a failed message.
    await waitFor(() => expect(bubbles('Try me')).toHaveLength(0))

    fireEvent.click(within(band()!).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledTimes(2))
    expect(bridge.sendTurn).toHaveBeenLastCalledWith('!assistant:test', 'Try me')
    await waitFor(() => expect(composer.value).toBe(''))
    expect(band()).toBeNull()
  })

  it('names an assistant whose setup is failing on this Mac, and keeps the words', async () => {
    const { bridge } = await openChat(gate({ phase: 'degraded', step: 'assistant', code: 'setup_failed', since: 1 }))
    const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: 'Are you there?' } })
    // Send is off while it is paused; a send that gets through anyway (Enter) is the case here.
    fireEvent.submit(composer.closest('form')!)

    await waitFor(() => expect(band()?.dataset.matrixFailure).toBe('assistant_cant_start'))
    expect(band()!.textContent).toContain('Atum can’t start on this Mac right now, so nothing was sent.')
    expect(composer.value).toBe('Are you there?')
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    expect(within(band()!).getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  it('says busy only when the assistant really is busy', async () => {
    const { bridge } = await openChat()
    vi.mocked(bridge.sendTurn).mockRejectedValueOnce(new Error('matrix_agent_busy'))
    const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: 'One more thing' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(band()?.dataset.matrixFailure).toBe('busy'))
    expect(band()!.textContent).toContain('Atum is finishing another step. Try again in a moment.')
    await waitFor(() => expect(composer.value).toBe('One more thing'))
  })

  it('clears the box once a send went out', async () => {
    const { bridge } = await openChat()
    const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: 'Gone for good' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledWith('!assistant:test', 'Gone for good'))
    await waitFor(() => expect(composer.value).toBe(''))
    expect(band()).toBeNull()
  })

  it('Try again sends what the box holds now, and a second failure gives those words back', async () => {
    const { bridge } = await openChat()
    vi.mocked(bridge.sendTurn).mockRejectedValueOnce(new Error('matrix_not_ready')).mockRejectedValueOnce(new Error('matrix_not_ready'))
    const composer = (await screen.findByRole('textbox', { name: COMPOSER })) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: 'First words' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(composer.value).toBe('First words'))

    // The person types something else; Try again from the band sends what the box holds now.
    fireEvent.change(composer, { target: { value: 'Other words' } })
    fireEvent.click(within(band()!).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(bridge.sendTurn).toHaveBeenLastCalledWith('!assistant:test', 'Other words'))
    await waitFor(() => expect(composer.value).toBe('Other words'))
  })

  it('sends a long message, and keeps one too long for a single message in the box with the reason (FR20)', async () => {
    const { bridge } = await openChat()
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    const long = 'Plan the next task in detail. '.repeat(700)
    fireEvent.change(composer, { target: { value: long } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledWith('!assistant:test', long))

    vi.mocked(bridge.sendTurn).mockClear()
    const tooLong = '字'.repeat(16_000)
    fireEvent.change(composer, { target: { value: tooLong } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/too long to send in one go/)).toBeTruthy()
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    await waitFor(() => expect((composer as HTMLTextAreaElement).value).toBe(tooLong))
  })

  it('keeps the listening room on the local path too (the composer branch is gone)', async () => {
    const { bridge } = await openChat({
      ...ready,
      hermesListening: { roomId: '!assistant:test', expiresAt: Date.now() + 60_000, queued: 0, state: 'listening' }
    })

    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledWith('!assistant:test', 'Hello'))
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
  })

  it('keeps a linked document on the server path, where it is confirmed', async () => {
    const { bridge } = await openChat({ ...ready, linkedDocument: { name: 'plan.pdf', state: 'linked' } })
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Summarize it' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bridge.sendAssistant).toHaveBeenCalledWith('!assistant:test', 'Summarize it', 'en'))
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  describe('the title bar’s placement control', () => {
    const principal = '00000000-0000-4000-8000-bd7662a5eeb4'
    const MAC_A = 'mac:00000000-0000-4000-8000-b454f82c5857' as const
    const MAC_B = 'mac:00000000-0000-4000-8000-f6222a1106ee' as const

    /** The main assistant with a saved policy over `order` (every destination ready). */
    function withPolicy(order: Array<'cloud' | typeof MAC_A | typeof MAC_B>) {
      const base = promotedMainSnapshot()

      const policy = {
        profile: 'atum.execution-policy/1' as const,
        agentPrincipal: principal,
        revision: 2,
        source: 'saved' as const,
        order,
        disabled: []
      }

      const status = {
        profile: 'atum.execution-status/1' as const,
        agentPrincipal: principal,
        policyRevision: 2,
        asOf: 10,
        state: 'idle' as const,
        current: null,
        desired: 'cloud' as const,
        order,
        disabled: [],
        destinations: Object.fromEntries(order.map(id => [id, { state: 'ready' as const, observedAt: 9 }]))
      } as never

      const snapshot: MatrixSnapshot = {
        ...base,
        roomId: '!main:test',
        agents: base.agents?.map(agent =>
          agent.principal === 'main'
            ? { ...agent, principal, executionPolicy: { policy, status, stale: false } }
            : agent
        ),
        rooms: base.rooms.map(room => (room.id === '!main:test' ? { ...room, agentPrincipal: principal } : room))
      }

      const executionPolicy: MatrixExecutionPolicyBridge = {
        read: vi.fn(async () => ({ policy, status, stale: false })),
        save: vi.fn<MatrixExecutionPolicyBridge['save']>(async (_agentPrincipal, update) => ({
          ok: true as const,
          value: { ...policy, revision: 3, order: update.order, disabled: update.disabled }
        }))
      }

      return { executionPolicy, snapshot }
    }

    const migratedHome = (): NonNullable<MatrixAgentView['home']> => ({
      lives: { kind: 'cloud' },
      move: null,
      targets: [{ id: MAC_A.slice(4), name: 'Mac mini' }],
      issue: null,
      placement: {
        profile: 'atum.agent-home/2.5',
        moveAvailable: true,
        current: 'cloud',
        reachability: 'reachable',
        modelStatus: 'applied',
        destinations: [
          { id: 'cloud', kind: 'cloud', name: '', thisMac: false, eligibility: 'ready', catalogRevision: 0, models: [] },
          {
            id: MAC_A.slice(4),
            kind: 'mac',
            name: 'Mac mini',
            thisMac: false,
            eligibility: 'ready',
            catalogRevision: 1,
            models: []
          }
        ]
      }
    })

    it('hides the legacy execution-policy control under cloud-only even with multiple Macs', async () => {
      const { executionPolicy, snapshot } = withPolicy(['cloud', MAC_A, MAC_B])
      const { bridge, emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, {}, true)
      bridge.executionPolicy = executionPolicy
      emit(snapshot)

      await screen.findByRole('textbox', { name: COMPOSER })
      expect(document.querySelector('[data-matrix-chat-subtitle]')).toBeNull()
      expect(document.querySelector('[data-matrix-execution-policy]')).toBeNull()
      expect(screen.queryByRole('button', { name: /About to answer on|Answering on/ })).toBeNull()
      expect(executionPolicy.read).not.toHaveBeenCalled()
    })

    it('composes the strict execution-policy machine control with cloud-only switched off', async () => {
      const { executionPolicy, snapshot } = withPolicy(['cloud', MAC_A, MAC_B])
      const { bridge, emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, {}, false)
      bridge.executionPolicy = executionPolicy
      emit(snapshot)

      expect(document.querySelector('[data-matrix-chat-subtitle]')).toBeNull()
      fireEvent.click(await screen.findByRole('button', { name: 'About to answer on Cloud' }))
      expect(await screen.findByRole('heading', { name: 'Where this assistant answers' })).toBeTruthy()
      expect(executionPolicy.read).toHaveBeenCalledExactlyOnceWith(principal)
    })

    it('hides the settled cloud home icon while keeping both native bridges idle', async () => {
      const { executionPolicy, snapshot } = withPolicy(['cloud', MAC_A, MAC_B])
      const home = migratedHome()

      const migrated: MatrixSnapshot = {
        ...snapshot,
        agents: snapshot.agents?.map(agent => {
          if (agent.principal !== principal) {
            return agent
          }

          const legacy = agent.executionPolicy!

          return {
            ...agent,
            home,
            executionPolicy: {
              ...legacy,
              status: {
                ...legacy.status!,
                destinations: {
                  ...legacy.status!.destinations,
                  [MAC_A]: { state: 'offline', reason: 'not_present', observedAt: 9 }
                }
              }
            }
          }
        })
      }

      const agentHome: MatrixAgentHomeBridge = {
        read: vi.fn(async () => home),
        preflight: vi.fn(),
        move: vi.fn(),
        cancel: vi.fn(),
        model: vi.fn(),
        prepare: vi.fn()
      }

      const { bridge, emit } = fixture(undefined, 'vi', undefined, undefined, undefined, undefined, undefined, {}, true)
      bridge.executionPolicy = executionPolicy
      bridge.agentHome = agentHome
      emit(migrated)

      await waitFor(() => expect(document.querySelector('[data-atum-chat]')).toBeTruthy())
      expect(document.querySelector('[data-matrix-agent-home]')).toBeNull()
      expect(document.querySelector('[data-matrix-execution-policy]')).toBeNull()
      expect(agentHome.read).not.toHaveBeenCalled()
      expect(executionPolicy.read).not.toHaveBeenCalled()
    })

    it('uses D1 home with cloud-only switched off', async () => {
      const { executionPolicy, snapshot } = withPolicy(['cloud', MAC_A, MAC_B])
      const home = migratedHome()

      const migrated: MatrixSnapshot = {
        ...snapshot,
        agents: snapshot.agents?.map(agent =>
          agent.principal === principal ? { ...agent, home } : agent
        )
      }

      const agentHome: MatrixAgentHomeBridge = {
        read: vi.fn(async () => home),
        preflight: vi.fn(),
        move: vi.fn(),
        cancel: vi.fn(),
        model: vi.fn(),
        prepare: vi.fn()
      }

      const { bridge, emit } = fixture(undefined, 'vi', undefined, undefined, undefined, undefined, undefined, {}, false)
      bridge.executionPolicy = executionPolicy
      bridge.agentHome = agentHome
      emit(migrated)

      const trigger = await waitFor(() => {
        const found = document.querySelector<HTMLElement>('[data-matrix-agent-home]')
        expect(found).toBeTruthy()

        return found!
      })

      fireEvent.click(trigger)

      const popover = await waitFor(() => {
        const found = document.querySelector<HTMLElement>('[data-agent-home-popover]')
        expect(found).toBeTruthy()

        return found!
      })

      expect(popover.querySelector('[data-agent-home-current]')?.textContent).toBe('Đám mây')
      expect(popover.querySelector('[data-agent-home-destination]')).toBeTruthy()
      expect(agentHome.read).toHaveBeenCalledWith(principal)
      expect(document.querySelector('[data-matrix-execution-policy]')).toBeNull()
    })

    it.each([
      ['the cloud alone', ['cloud'] as Array<'cloud' | typeof MAC_A>],
      ['the cloud and this one Mac', ['cloud', MAC_A] as Array<'cloud' | typeof MAC_A>]
    ])('draws no placement control in the first chat when the person has %s', async (_name, order) => {
      const { executionPolicy, snapshot } = withPolicy(order)
      const { bridge, emit } = fixture()
      bridge.executionPolicy = executionPolicy
      emit(snapshot)

      // Wait for the chat itself, then see that no priority list or switches are on offer in it.
      await screen.findByRole('textbox', { name: COMPOSER })
      expect(document.querySelector('[data-matrix-execution-policy]')).toBeNull()
      expect(screen.queryByRole('button', { name: /About to answer on|Answering on/ })).toBeNull()
    })
  })

  it('with assistantPath=server keeps today’s listening branch (parity)', async () => {
    const { bridge } = await openChat({
      ...ready,
      assistantPath: 'server',
      hermesListening: { roomId: '!assistant:test', expiresAt: Date.now() + 60_000, queued: 0, state: 'listening' }
    })

    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: '!assistant:test', body: 'Hello', transactionId: TXN })
    )
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  it('pauses the composer while degraded, with a banner, and keeps the draft', async () => {
    const { bridge } = await openChat({
      ...ready,
      readiness: { phase: 'degraded', step: 'ai', code: 'offline', since: 1 }
    })

    expect(await screen.findByText(/You're offline\. I'll be back when you are\./)).toBeTruthy()
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Draft kept' } })
    expect((composer as HTMLTextAreaElement).value).toBe('Draft kept')
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(composer, { key: 'Enter' })
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    expect((composer as HTMLTextAreaElement).value).toBe('Draft kept')
  })

  it('sends staged Drive files through cloud even while this Mac is paused', async () => {
    const drive = taskDrive()

    const { bridge } = await openChat(
      { ...ready, hermes: 'unavailable', readiness: { phase: 'degraded', step: 'ai', code: 'offline', since: 1 } },
      drive.bridge
    )

    stageTask()
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Use these notes' } })

    await waitFor(() => {
      expect(drive.taskStatus).toHaveBeenCalledWith('!assistant:test')
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() =>
      expect(drive.sendTask).toHaveBeenCalledWith({
        roomId: '!assistant:test',
        body: 'Use these notes',
        revision: 9,
        selections: [{ id: 'opaque-notes', mode: 'read' }]
      })
    )
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
  })

  it('accepts a staged file with four Drive reads and sends both under the ten-input limit', async () => {
    const drive = taskDrive()
    const { bridge } = await openChat(ready, drive.bridge)
    act(() => {
      setMatrixDriveTaskScope({ ...owner, roomId: '!assistant:test' }, 9)

      for (let index = 1; index <= 4; index++) {
        selectMatrixDriveFile(`opaque-${index}`, `source-${index}.txt`, 'read')
      }
    })
    const notes = new File(['hello'], 'notes.txt')
    Object.defineProperty(notes, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [notes] } })
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Compare these sources' } })

    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'attach',
          roomId: '!assistant:test',
          name: 'notes.txt'
        })
      )
    )
    await waitFor(() =>
      expect(drive.sendTask).toHaveBeenCalledWith({
        roomId: '!assistant:test',
        body: 'Compare these sources',
        revision: 9,
        selections: Array.from({ length: 4 }, (_, index) => ({ id: `opaque-${index + 1}`, mode: 'read' }))
      })
    )
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the draft and staged files when the pre-ack Drive authority check fails', async () => {
    let available = true
    const drive = taskDrive(vi.fn(async () => ({ state: available ? ('ready' as const) : ('unavailable' as const) })))
    const { bridge } = await openChat(ready, drive.bridge)
    stageTask()
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Keep this draft' } })

    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)
    )
    available = false
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(drive.taskStatus).toHaveBeenCalledTimes(2))
    expect(drive.sendTask).not.toHaveBeenCalled()
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    expect((composer as HTMLTextAreaElement).value).toBe('Keep this draft')
    expect($matrixDriveTaskSelection.get().selections).toEqual([
      expect.objectContaining({ id: 'opaque-notes', mode: 'read' })
    ])
  })

  it('keeps the draft after a native Drive preflight returns not_sent', async () => {
    const drive = taskDrive(
      undefined,
      vi.fn(async () => ({ state: 'not_sent' as const }))
    )

    const { bridge } = await openChat(ready, drive.bridge)
    stageTask()
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Native metadata is not ready' } })
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(drive.sendTask).toHaveBeenCalledOnce())
    await waitFor(() => expect((composer as HTMLTextAreaElement).value).toBe('Native metadata is not ready'))
    expect($matrixDriveTaskSelection.get().selections).toHaveLength(1)
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  it('does not restore a Drive task draft after the native IPC reply is lost', async () => {
    const drive = taskDrive(
      undefined,
      vi.fn(async () => {
        throw new Error('lost IPC reply')
      })
    )

    const { bridge } = await openChat(ready, drive.bridge)
    stageTask()
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Do not duplicate delivery' } })
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Not sure the message was sent. Check the chat before sending again.')).toBeTruthy()
    expect((composer as HTMLTextAreaElement).value).toBe('')
    expect($matrixDriveTaskSelection.get().selections).toEqual([])
    expect(drive.sendTask).toHaveBeenCalledOnce()
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  it.each([
    {
      result: { state: 'grant_failed_after_ack', eventId: '$ack' } as MatrixDriveTaskResult,
      notice: 'Message sent; files were unavailable.'
    },
    {
      result: { state: 'send_unknown' } as MatrixDriveTaskResult,
      notice: 'Not sure the message was sent. Check the chat before sending again.'
    }
  ])('finishes an acknowledged Drive send without retrying when $result.state', async ({ result, notice }) => {
    const drive = taskDrive(
      undefined,
      vi.fn(async () => result)
    )

    const { bridge } = await openChat(ready, drive.bridge)
    stageTask()
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'One delivery only' } })

    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(drive.sendTask).toHaveBeenCalledOnce())
    expect(await screen.findByText(notice)).toBeTruthy()
    expect($matrixDriveTaskSelection.get().selections).toEqual([])
    expect((composer as HTMLTextAreaElement).value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(drive.sendTask).toHaveBeenCalledOnce()
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
  })

  it.each([
    ['owner', { ...ready, identity: { userId: '@other:test', deviceId: owner.deviceId } }],
    ['device', { ...ready, identity: { userId: owner.userId, deviceId: 'OTHER' } }],
    [
      'room',
      {
        ...ready,
        roomId: '!other:test',
        rooms: [...ready.rooms, { ...ready.rooms[0]!, id: '!other:test', name: 'Other assistant room' }]
      }
    ]
  ] satisfies Array<[string, MatrixSnapshot]>)(
    'clears staged Drive handles when the %s scope changes while chat is visible',
    async (_scope, next) => {
      const drive = taskDrive()
      const { emit } = await openChat(ready, drive.bridge)
      stageTask()
      expect($matrixDriveTaskSelection.get().selections).toHaveLength(1)
      emit(next)
      await waitFor(() => expect($matrixDriveTaskSelection.get().selections).toEqual([]))
    }
  )

  it('clears staged Drive handles when its revision changes while chat is visible', async () => {
    const drive = taskDrive()
    await openChat(ready, drive.bridge)
    stageTask()
    drive.emit({ state: 'ready', revision: 10, rows: [], canGoBack: false, truncated: false })
    await waitFor(() => expect($matrixDriveTaskSelection.get().selections).toEqual([]))
  })

  it('clears staged Drive handles when Drive access is withdrawn while chat is visible', async () => {
    const drive = taskDrive()
    await openChat(ready, drive.bridge)
    stageTask()
    drive.emit({ state: 'unavailable', revision: 9, rows: [], canGoBack: false, truncated: false })
    await waitFor(() => expect($matrixDriveTaskSelection.get().selections).toEqual([]))
  })

  it('shows the echo from the snapshot at once and never twice once room events arrive', async () => {
    const { emit } = await openChat()

    const waiting = {
      turnId,
      roomId: '!assistant:test',
      text: 'Echo me',
      createdAt: 5,
      state: 'waiting' as const,
      synced: { question: false, answer: false }
    }

    emit({ ...ready, localTurns: [waiting] })
    expect(await screen.findByText('Echo me')).toBeTruthy()
    // No status words under it: the assistant shows typing, as in any messaging app.
    expect(screen.queryByText('Waiting to start…')).toBeNull()
    expect(screen.getByRole('status', { name: 'Atum is typing…' })).toBeTruthy()

    emit({
      ...ready,
      localTurns: [{ ...waiting, state: 'answered', answer: 'Echoed', synced: { question: true, answer: false } }],
      messages: [
        {
          id: '$q',
          sender: '@owner:test',
          body: 'Echo me',
          timestamp: 6,
          own: true,
          encrypted: true,
          decryptionFailed: false,
          pending: false,
          failed: false,
          attachment: false,
          turn: turnId
        }
      ]
    })
    await waitFor(() => expect(screen.getAllByText('Echo me')).toHaveLength(1))
    expect(await screen.findByText('Echoed')).toBeTruthy()
    expect(screen.queryByRole('status', { name: 'Atum is typing…' })).toBeNull()
  })

  it('offers Try again on an interrupted turn', async () => {
    const { bridge } = await openChat({
      ...ready,
      localTurns: [
        {
          turnId,
          roomId: '!assistant:test',
          text: 'Do it',
          createdAt: 5,
          state: 'interrupted',
          synced: { question: true, answer: false }
        }
      ]
    })

    expect(await screen.findByText('Something went wrong while I was working on this. Try again?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(bridge.retryTurn).toHaveBeenCalledWith(turnId)
  })
})

describe("the person's other agents (per-agent runtime plan §2.8)", () => {
  const plate = () => window.document.querySelector('[data-slot="matrix-startup"]')
  const readiness = { phase: 'ready' as const, since: 1 }

  const agentView = (principal: string, userId: string, extra: Partial<MatrixAgentView> = {}): MatrixAgentView => ({
    principal,
    userId,
    isDefault: principal === 'default',
    ready: true,
    hermes: 'ready',
    readiness,
    atumModel: true,
    ...extra
  })

  const alfredRoom = {
    id: '!alfred:test',
    name: 'Alfred',
    membership: 'join',
    encrypted: true,
    direct: true,
    assistant: true,
    roomType: MATRIX_ASSISTANT_ROOM_TYPE,
    agentPrincipal: 'alfred',
    participants: [
      { userId: '@owner:test', membership: 'join' },
      { userId: '@alfred:test', membership: 'join' }
    ]
  }

  const ready: MatrixSnapshot = {
    ...signedOut,
    state: 'ready',
    identity: { userId: '@owner:test', deviceId: 'DEVICE' },
    assistant: { userId: '@atum:test', deviceId: 'ATUM' },
    domainEnabled: true,
    hermes: 'ready',
    assistantPath: 'local',
    readiness,
    roomId: '!assistant:test',
    rooms: [
      {
        ...assistantFields,
        id: '!assistant:test',
        name: 'Atum',
        membership: 'join',
        encrypted: true,
        direct: true,
        assistant: true,
        agentPrincipal: 'default'
      },
      alfredRoom
    ],
    agents: [
      agentView('default', '@atum:test'),
      agentView('alfred', '@alfred:test', { name: 'Alfred', deviceId: 'ALFRED' })
    ],
    agentTurns: [],
    agentCreation: true
  }

  const planSignIn = {
    phase: 'blocked' as const,
    step: 'assistant' as const,
    code: 'plan_sign_in',
    since: 1
  }

  const chatGptPlansBlocked = (): MatrixSnapshot => ({
    ...ready,
    readiness: planSignIn,
    ownModel: true,
    atumModel: false,
    connectedModel: { provider: 'openai-codex', model: 'gpt-5.6-luna' },
    agents: ready.agents!.map(agent => ({
      ...agent,
      ready: false,
      hermes: 'unavailable' as const,
      readiness: planSignIn,
      atumModel: false,
      connectedModel: { provider: 'openai-codex', model: 'gpt-5.6-luna' }
    }))
  })

  const agentRow = () => within(window.document.querySelector<HTMLElement>('[data-matrix-agent="alfred"]')!)
  // The chat's notice, not the roster row that also names the trouble in its description.
  const notRoster = { ignore: 'script, style, [data-atum-roster] *' }

  async function open(snapshot: MatrixSnapshot) {
    const harness = fixture(async () => snapshot)

    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)

    return harness
  }

  const coldWithdrawn = (phase: 'blocked' | 'degraded' = 'blocked'): MatrixSnapshot => {
    const withdrawn: NonNullable<MatrixSnapshot['readiness']> = {
      phase,
      step: 'authority',
      code: 'authority_withdrawn',
      since: 1
    }

    return {
      ...ready,
      // Main retains display-only roster metadata, not a withdrawn SDK identity.
      assistant: undefined,
      hermes: 'unavailable',
      readiness: withdrawn,
      agents: [
        agentView('default', '@atum:test', { ready: false, hermes: 'unavailable', readiness: withdrawn }),
        agentView('alfred', '@alfred:test', { name: 'Alfred', deviceId: 'ALFRED' })
      ]
    }
  }

  it('shows where the open assistant is working right after its name in the window title bar', async () => {
    // A cloud-only assistant on an Atum model works in the cloud (agent-place.ts); 293b202d no longer hides it.
    const cloud: MatrixSnapshot = {
      ...ready,
      assistantPath: 'server',
      agents: ready.agents!.map(agent => ({ ...agent, answering: 'cloud' as const, title: 'Chief of staff' }))
    }

    const readAgentPlans = vi.fn(async () => ({ published: true, plans: {}, selection: null }))

    const harness = fixture(async () => cloud, 'en', undefined, undefined, undefined, undefined, undefined, {
      // No Work page for this account (read: null); only the plan read the place icon shares.
      work: { subscribe: () => () => {}, read: async () => null, readAgentPlans } as unknown as NonNullable<MatrixUiBridge['work']>
    })

    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    harness.emit(cloud)

    const titleBar = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-atum-chat] [data-atum-main-header]')
      expect(found?.querySelector('[data-matrix-title-place] [data-agent-place="cloud"]')).toBeTruthy()

      return found!
    })

    const card = titleBar.querySelector<HTMLElement>('[data-matrix-header-card]')!
    const slot = titleBar.querySelector<HTMLElement>('[data-matrix-title-place]')!
    // The name's button, then the icon, then the title: one place icon and no second home control.
    expect(card.nextElementSibling).toBe(slot)
    expect(slot.nextElementSibling?.hasAttribute('data-matrix-agent-title')).toBe(true)
    expect(titleBar.querySelectorAll('[data-agent-place]')).toHaveLength(1)
    expect(titleBar.querySelector('[data-matrix-agent-home]')).toBeNull()
    expect(window.document.getElementById(card.getAttribute('aria-describedby')!)?.textContent).toBe('Working in the cloud')
    expect(readAgentPlans).toHaveBeenCalledWith('default')
  })

  it('keeps the Main star out of the roster and header (Atum Kit) and moves it with the role in the palette', async () => {
    const { emit } = await open(ready)

    const row = (principal: string) => window.document.querySelector<HTMLElement>(`[data-matrix-agent="${principal}"]`)!

    const header = () => window.document.querySelector<HTMLElement>('[data-matrix-header-card]')!

    const paletteStar = async (name: RegExp) => {
      fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
      const palette = await screen.findByRole('dialog', { name: 'Command palette' })
      const star = within(within(palette).getByRole('option', { name })).queryByRole('img', { name: 'Main agent' })
      fireEvent.keyDown(palette, { key: 'Escape', code: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull())

      return star
    }

    expect(within(row('default')).queryByRole('img', { name: 'Main agent' })).toBeNull()
    expect(within(header()).queryByRole('img', { name: 'Main agent' })).toBeNull()
    expect(await paletteStar(/Atum/)).toBeTruthy()
    expect(await paletteStar(/Alfred/)).toBeNull()

    emit({
      ...ready,
      agents: ready.agents!.map(agent => ({ ...agent, isDefault: agent.principal === 'alfred' }))
    })
    await waitFor(async () => expect(await paletteStar(/Alfred/)).toBeTruthy())
    expect(within(row('alfred')).queryByRole('img', { name: 'Main agent' })).toBeNull()
  })

  it.each(['blocked', 'degraded'] as const)(
    'opens the cold shell automatically for a %s withdrawn default without restoring its execution',
    async phase => {
      const { bridge } = await open(coldWithdrawn(phase))
      expect(window.document.querySelector('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(false)
      expect(await screen.findByText(/This Mac can no longer run this assistant/, notRoster)).toBeTruthy()
      expect(screen.getByText(/Your chats and saved setup are kept/)).toBeTruthy()
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Hi' } })
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Connect assistant' })).toBeNull()
      expect(bridge.setupAssistant).not.toHaveBeenCalled()
      expect(bridge.enrollHermes).not.toHaveBeenCalled()
      expect(bridge.revokeHermes).not.toHaveBeenCalled()
      expect(bridge.retryReadiness).not.toHaveBeenCalled()
      expect(bridge.sendTurn).not.toHaveBeenCalled()
    }
  )

  it('keeps human sends and a healthy named agent usable after a cold withdrawn-default launch', async () => {
    const human = { id: '!human:test', name: 'Morgan', membership: 'join', encrypted: true, direct: true }
    const cold = { ...coldWithdrawn(), rooms: [...ready.rooms, human], roomId: human.id }
    const { bridge, emit } = await open(cold)
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Hi Morgan' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: human.id, body: 'Hi Morgan', transactionId: TXN })
    )
    expect(bridge.sendTurn).not.toHaveBeenCalled()
    expect(bridge.sendAssistant).not.toHaveBeenCalled()

    fireEvent.click(await agentRow().findByRole('button', { name: 'Alfred' }))
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!alfred:test' }))
    emit({ ...cold, roomId: '!alfred:test' })
    expect(screen.queryByText(/This Mac can no longer run this assistant/, notRoster)).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Brief me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledWith('!alfred:test', 'Brief me'))
    expect(bridge.setupAssistant).not.toHaveBeenCalled()
    expect(bridge.enrollHermes).not.toHaveBeenCalled()
    expect(bridge.retryReadiness).not.toHaveBeenCalled()
  })

  it('does not let a withdrawn account finishing startup skip the next account’s normal gate', async () => {
    const { emit } = await open(coldWithdrawn())
    emit(signedOut)
    await screen.findByRole('button', { name: 'Continue with Google' })

    const next: MatrixSnapshot = {
      ...ready,
      identity: { userId: '@next:test', deviceId: 'NEXT' },
      readiness: { phase: 'blocked', step: 'signed_in', code: 'chat_unreachable', since: 1 }
    }

    emit(next)
    await waitFor(() => expect(plate()).not.toBeNull())
    expect(window.document.querySelector('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(true)
    expect(within(plate() as HTMLElement).getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('lists each other agent under Atum, and its row opens its own room', async () => {
    const { bridge } = await open(ready)
    fireEvent.click(await agentRow().findByRole('button', { name: 'Alfred' }))
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!alfred:test' }))
  })

  it("answers in another agent's room with that agent's own state: one broken agent never blocks another", async () => {
    // The default agent is degraded; Alfred is ready, so Alfred's room sends.
    const alfredSelected = {
      ...ready,
      roomId: '!alfred:test',
      readiness: { phase: 'degraded' as const, step: 'ai' as const, code: 'offline', since: 1 }
    }

    const { bridge, emit } = await open(alfredSelected)
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Brief me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledWith('!alfred:test', 'Brief me'))

    // Alfred degraded while the default is ready: Alfred's room pauses, and its row says so.
    emit({
      ...ready,
      roomId: '!alfred:test',
      agents: [
        agentView('default', '@atum:test'),
        agentView('alfred', '@alfred:test', { name: 'Alfred', readiness: { phase: 'degraded', since: 1 } })
      ]
    })
    fireEvent.change(await screen.findByRole('textbox', { name: COMPOSER }), { target: { value: 'Hi' } })
    await waitFor(() => expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true))
    expect(agentRow().getByRole('button', { name: /^Alfred/ }).textContent).toContain('Unavailable')
  })

  it('keeps chats, Drive and Settings usable when every optional ChatGPT plan needs reconnecting', async () => {
    const human = { id: '!human:test', name: 'Morgan', membership: 'join' as const, encrypted: true, direct: true }
    const blocked = { ...chatGptPlansBlocked(), roomId: human.id, rooms: [...ready.rooms, human] }
    const { bridge } = await open(blocked)

    expect(window.document.querySelector('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(false)
    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    fireEvent.change(composer, { target: { value: 'Hi Morgan' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'send', roomId: human.id, body: 'Hi Morgan', transactionId: TXN })
    )

    fireEvent.click(screen.getByRole('button', { name: 'Atum Drive' }))
    expect(await screen.findByText('Atum Drive is coming soon')).toBeTruthy()
    fireEvent.keyDown(window, { key: ',', code: 'Comma', metaKey: true })
    expect(window.document.querySelector<HTMLElement>('[data-matrix-settings]')?.hidden).toBe(false)
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  it('routes the ChatGPT recovery CTA through account Connections without assistant pages', async () => {
    const startChatGpt = vi.fn(async () => ({ status: 'connected' as const }))
    const harness = fixture(async () => chatGptPlansBlocked())
    harness.bridge.subscriptions = {
      status: vi.fn(async () => ({ scope: 'account' as const, providers: [] })),
      catalog: vi.fn(async () => ({ destination: 'this_mac' as const, providers: [] })),
      startChatGpt,
      pollChatGpt: vi.fn(async () => ({ status: 'pending' as const })),
      cancelChatGpt: vi.fn(async () => undefined),
      disconnectChatGpt: vi.fn(async () => undefined),
      connectOpenCode: vi.fn(async () => ({ status: 'applied' as const })),
      disconnectOpenCode: vi.fn(async () => undefined)
    }

    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    fireEvent.click(await screen.findByRole('button', { name: 'Connect ChatGPT' }))
    const settings = window.document.querySelector<HTMLElement>('[data-matrix-settings]')!

    await waitFor(() => expect(settings.hidden).toBe(false))
    expect(within(settings).getByRole('heading', { name: 'Connections' })).toBeTruthy()
    expect(settings.querySelector('[data-matrix-settings-section="subscriptions"]')).toBeTruthy()
    expect(startChatGpt).not.toHaveBeenCalled()
    expect(harness.bridge.pages).toBeUndefined()

    const codex = settings.querySelector<HTMLElement>('[data-atum-connection="codex"]')!
    fireEvent.click(within(codex).getByRole('button', { name: 'Connect' }))
    const sheet = await screen.findByRole('dialog', { name: 'Connect ChatGPT' })
    // This fixture has no Work bridge: the account sheet explains where to
    // connect, rather than starting the retired per-assistant device-code flow.
    expect(within(sheet).getByText('Open Atum on your Mac to connect.')).toBeTruthy()
    expect(startChatGpt).not.toHaveBeenCalled()
    expect(harness.bridge.retryReadiness).not.toHaveBeenCalled()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Connect ChatGPT' })).toBeNull())
  })

  it('offers a blocked default assistant an explicit Atum switch and never chooses it silently', async () => {
    const useAtumModel = vi.fn(async () => ({ state: 'ready' as const }))

    const harness = fixture(
      async () => chatGptPlansBlocked(),
      'en',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { useAtumModel }
    )

    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    expect(useAtumModel).not.toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Connect ChatGPT' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Switch back to Atum’s AI' }))
    await waitFor(() => expect(useAtumModel).toHaveBeenCalledOnce())
  })

  it('offers New assistant only where the platform can make assistants', async () => {
    await open({ ...ready, agentCreation: false })
    await agentRow().findByRole('button', { name: 'Alfred' })
    expect(screen.queryByRole('button', { name: 'New assistant' })).toBeNull()
  })

  it('ends the Assistants with New assistant, also for a cloud-only primary, and not in the "+"', async () => {
    // A cloud-only primary: this Mac holds no Matrix login for it (snapshot.assistant).
    await open({ ...ready, assistant: undefined })
    await agentRow().findByRole('button', { name: 'Alfred' })
    const roster = window.document.querySelector<HTMLElement>('[data-matrix-roster-conversations]')!
    const row = await within(roster).findByRole('button', { name: 'New assistant' })
    const rows = [...roster.querySelectorAll('[data-roster-row]')]
    const firstChat = rows.findIndex(each => !each.closest('[data-matrix-agent]') && each !== row)
    // After every assistant, before the chats.
    expect(rows.indexOf(row)).toBe(rows.filter(each => each.closest('[data-matrix-agent]')).length)
    expect(firstChat === -1 || firstChat > rows.indexOf(row)).toBe(true)
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'New…' }), { button: 0, ctrlKey: false, pointerType: 'mouse' })
    await screen.findByRole('menuitem', { name: 'New group' })
    expect(screen.queryByRole('menuitem', { name: 'New assistant' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.click(row)
    expect(await screen.findByRole('dialog', { name: 'New assistant' })).toBeTruthy()
  })

  it('shows an agent content failure without disabling its healthy composer or changing row navigation', async () => {
    const { bridge } = await open({
      ...ready,
      roomId: '!alfred:test',
      agents: [ready.agents![0]!, { ...ready.agents![1]!, content: { state: 'error', error: 'denied' } }]
    })

    fireEvent.click(await agentRow().findByRole('button', { name: 'Alfred' }))
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!alfred:test' }))
    fireEvent.contextMenu(agentRow().getByRole('button', { name: 'Alfred' }))
    // What it has on this Mac lives in its edit sheet now (Advanced), not this menu.
    expect(screen.queryByRole('menuitem', { name: /Content on this Mac/ })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Still ready' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledWith('!alfred:test', 'Still ready'))
    expect(agentRow().getByRole('button', { name: 'Alfred' })).toBeTruthy()
  })

  it.each(['blocked', 'degraded'] as const)(
    'keeps other agents usable while a %s withdrawn selected agent explains its stopped permission',
    async phase => {
      const { bridge, emit } = await open(ready)
      emit({
        ...ready,
        roomId: '!alfred:test',
        agents: [
          agentView('default', '@atum:test'),
          agentView('alfred', '@alfred:test', {
            name: 'Alfred',
            ready: false,
            readiness: { phase, step: 'authority', code: 'authority_withdrawn', since: 1 }
          })
        ]
      })
      await screen.findByText(/This Mac can no longer run this assistant/, notRoster)
      expect(screen.getByText(/Your chats and saved setup are kept/)).toBeTruthy()
      expect(screen.queryByText(/Sending is paused until it's back/)).toBeNull()
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Hi' } })
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
      expect(bridge.retryReadiness).not.toHaveBeenCalled()
      expect(bridge.sendTurn).not.toHaveBeenCalled()
      emit(ready)
      expect(await screen.findByRole('textbox', { name: COMPOSER })).toBeTruthy()
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), {
        target: { value: 'Default still works' }
      })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledWith('!assistant:test', 'Default still works'))
    }
  )

  it('creates an assistant from the roster row in one sheet, then opens its conversation and nothing else', async () => {
    const { bridge, emit } = await open(ready)
    const bea = agentView('bea', '@bea:test', { name: 'Bea', deviceId: 'BEA' })

    vi.mocked(bridge.createAgent).mockImplementationOnce(async () => {
      // Main lists the new assistant before it answers in its room.
      emit({ ...ready, agents: [...ready.agents!, bea] })

      return { principal: 'bea', roomId: '!bea:test' }
    })

    await openNewAssistant()
    const sheet = await screen.findByRole('dialog', { name: 'New assistant' })
    // One dialog at a time.
    expect(screen.getAllByRole('dialog')).toEqual([sheet])
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Display name' }), { target: { value: 'Bea' } })
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'What they do' }), {
      target: { value: 'Keeps my calendar.' }
    })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create assistant' }))
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!bea:test' }))
    expect(bridge.createAgent).toHaveBeenCalledExactlyOnceWith('Bea', '# Bea\n\n## What you do\n\nKeeps my calendar.')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Its card does not follow: everything it asks was asked in the sheet.
    expect(window.document.querySelector('[data-assistant-card]')).toBeNull()
  })

  it('creates an assistant from a name, who it is and what it does', async () => {
    const { bridge } = await open(ready)
    await openNewAssistant()
    fireEvent.change(await screen.findByRole('textbox', { name: 'Display name' }), { target: { value: '  Bea ' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Who they are' }), { target: { value: 'Warm and brief.' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'What they do' }), { target: { value: 'Keeps my calendar.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create assistant' }))
    await waitFor(() =>
      expect(bridge.createAgent).toHaveBeenCalledWith(
        'Bea',
        '# Bea\n\n## Who you are\n\nWarm and brief.\n\n## What you do\n\nKeeps my calendar.'
      )
    )
    // Its room opens once it answers there.
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!agent:test' }))
  })

  it('keeps the dialog open with the reason when the platform refuses the name', async () => {
    const { bridge } = await open(ready)
    vi.mocked(bridge.createAgent).mockResolvedValueOnce({ refused: 'name' })
    await openNewAssistant()
    // A name the app's own rules allow, so the refusal is the platform's.
    fireEvent.change(await screen.findByRole('textbox', { name: 'Display name' }), { target: { value: 'Linh' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create assistant' }))
    expect(await screen.findByText("That name can't be used. Try another one.")).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Display name' })).toBeTruthy()
  })

  it('imports through the native picker without sending a path or persona from the renderer', async () => {
    const { bridge } = await open(ready)
    await openNewAssistant()
    fireEvent.change(await screen.findByRole('textbox', { name: 'Display name' }), { target: { value: ' Bach ' } })
    // Importing is an advanced path, folded away until asked for.
    expect(screen.queryByRole('button', { name: 'Import a prepared profile…' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }))
    fireEvent.click(screen.getByRole('button', { name: 'Import a prepared profile…' }))
    await waitFor(() => expect(bridge.importAgent).toHaveBeenCalledWith('Bach'))
    expect(bridge.createAgent).not.toHaveBeenCalled()
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!imported:test' }))
  })

  it('keeps an import form available after the native picker is cancelled', async () => {
    const { bridge } = await open(ready)
    vi.mocked(bridge.importAgent).mockResolvedValueOnce({ cancelled: true })
    await openNewAssistant()
    fireEvent.change(await screen.findByRole('textbox', { name: 'Display name' }), { target: { value: 'Bach' } })
    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }))
    fireEvent.click(screen.getByRole('button', { name: 'Import a prepared profile…' }))
    await waitFor(() => expect(bridge.importAgent).toHaveBeenCalledOnce())
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Import a prepared profile…' }) as HTMLButtonElement).disabled).toBe(
        false
      )
    )
    expect(screen.getByRole('textbox', { name: 'Display name' })).toBeTruthy()
    expect(bridge.createAgent).not.toHaveBeenCalled()
  })

  it('deletes an agent only after a confirmation that says it is permanent', async () => {
    const { bridge } = await open(ready)
    fireEvent.contextMenu(await screen.findByRole('button', { name: 'Alfred' }))
    expect(bridge.retireAgent).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete Alfred' }))
    expect(await screen.findByRole('dialog', { name: 'Delete Alfred permanently?' })).toBeTruthy()
    expect(screen.getByText(/Alfred stops answering for good/)).toBeTruthy()
    expect(bridge.retireAgent).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(bridge.retireAgent).toHaveBeenCalledWith('alfred'))
  })

  it('opens the chosen named agent’s one conversation from New message, never a newer earlier chat', async () => {
    const owner = '@owner:test'

    const main = {
      ...alfredRoom,
      lastActiveAt: 1,
      conversation: { role: 'main' as const, main: alfredRoom.id, at: 2 },
      conversationOwnerId: owner
    }

    const earlier = {
      ...alfredRoom,
      id: '!alfred-earlier:test',
      lastActiveAt: 9,
      conversation: { role: 'earlier' as const, main: alfredRoom.id, at: 2 },
      conversationOwnerId: owner
    }

    const { bridge } = await open({ ...ready, rooms: [ready.rooms[0]!, main, earlier] })
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', metaKey: true })
    const start = await screen.findByRole('dialog', { name: 'Start a chat' })
    expect(bridge.command).not.toHaveBeenCalled()
    fireEvent.click(
      within(within(start).getByRole('group', { name: 'Assistants' })).getByRole('button', { name: /^Alfred/ })
    )
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!alfred:test' }))
    expect(bridge.command).not.toHaveBeenCalledWith({ kind: 'select', roomId: '!alfred-earlier:test' })
    expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'create' }))
    expect(bridge.createAgent).not.toHaveBeenCalled()
    expect(bridge.retireAgent).not.toHaveBeenCalled()
  })

  it('finds a named agent once in the palette and opens its main conversation, never an earlier chat', async () => {
    const owner = '@owner:test'

    const main = {
      ...alfredRoom,
      lastActiveAt: 1,
      conversation: { role: 'main' as const, main: alfredRoom.id, at: 2 },
      conversationOwnerId: owner
    }

    // Newer and waiting unread, yet earlier: it is not the conversation.
    const earlier = {
      ...alfredRoom,
      id: '!alfred-earlier:test',
      firstLine: 'Old plan',
      lastActiveAt: 9,
      unreadNotifications: 3,
      conversation: { role: 'earlier' as const, main: alfredRoom.id, at: 2 },
      conversationOwnerId: owner
    }

    const { bridge } = await open({ ...ready, rooms: [ready.rooms[0]!, main, earlier] })
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    expect(within(palette).getAllByRole('option', { name: /Alfred/ })).toHaveLength(1)
    expect(within(palette).queryByRole('option', { name: /Old plan/ })).toBeNull()
    fireEvent.click(within(palette).getByRole('option', { name: /Alfred/ }))
    await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: '!alfred:test' }))
    expect(bridge.command).not.toHaveBeenCalledWith({ kind: 'select', roomId: '!alfred-earlier:test' })
  })

  it("shows another agent's question with its room, and stops that agent's turn", async () => {
    const prompt: MatrixHermesPrompt = {
      id: 'prompt-1',
      kind: 'clarify',
      question: 'Which calendar?',
      choices: [],
      deadlineAt: Date.now() + 60_000
    }

    const { bridge } = await open({ ...ready, agentTurns: [{ roomId: '!alfred:test', prompts: [prompt] }] })

    const banner = await screen.findByRole('region', { name: matrixActionCopy.en.hermesNeedsInput })
    expect(banner.textContent).toContain('Alfred')
    fireEvent.click(within(banner).getByRole('button', { name: matrixActionCopy.en.cancelHermes }))
    await waitFor(() => expect(bridge.cancelHermes).toHaveBeenCalledWith('!alfred:test'))
  })
})

describe("Home's chat (launch night, second wave)", () => {
  const owner = { userId: '@owner:test', deviceId: 'DEVICE' }
  const plate = () => window.document.querySelector('[data-slot="matrix-startup"]')

  const message = (id: string, extra: Partial<MatrixSnapshot['messages'][number]> = {}) => ({
    id,
    sender: owner.userId,
    body: `Message ${id}`,
    timestamp: 1,
    own: true,
    encrypted: true,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false,
    ...extra
  })

  /** A first chat whose hidden welcome request the assistant has answered with its own welcome. */
  const greeted = (snapshot: MatrixSnapshot, body = 'Hi Minh, I’m here. Connect what you’d like me to learn from.'): MatrixSnapshot => ({
    ...snapshot,
    messages: [
      message('$seed', { body: 'io.atum.first-run.greeting/1 en Minh' }),
      message('$welcome', { own: false, sender: '@atum:test', body, timestamp: 2 })
    ]
  })

  const assistantRoom = {
    ...assistantFields,
    id: '!assistant:test',
    name: 'Atum',
    membership: 'join',
    encrypted: true,
    direct: true,
    assistant: true
  }

  const group = {
    id: '!group:test',
    name: 'Design team',
    membership: 'join',
    encrypted: true,
    canInvite: true,
    participants: [
      { userId: owner.userId, membership: 'join' },
      { userId: '@linh:test', membership: 'join' },
      { userId: '@quan:test', membership: 'join' }
    ]
  }

  const ready: MatrixSnapshot = {
    ...signedOut,
    state: 'ready',
    identity: owner,
    assistant: { userId: '@atum:test', deviceId: 'ATUM' },
    domainEnabled: true,
    hermes: 'ready',
    assistantPath: 'local',
    readiness: { phase: 'ready', since: 1 },
    agentRoster: { state: 'ready', since: 1 },
    roomId: assistantRoom.id,
    rooms: [assistantRoom, group],
    messages: [
      message('$q', { body: 'Plan a trip to Đà Lạt' }),
      message('$a', { own: false, sender: '@atum:test', body: 'Here is a **plan**.', replyTo: '$q' })
    ]
  }

  async function openChat(snapshot: MatrixSnapshot = ready, command?: MatrixUiBridge['command']) {
    const harness = fixture(async () => snapshot, 'en', undefined, command)
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    await waitFor(
      () => expect(window.document.querySelector('[data-matrix-shell-layer]')?.hasAttribute('inert')).toBe(false),
      LAUNCH_OPENS
    )
    await screen.findByRole('textbox', { name: COMPOSER })

    return harness
  }

  it('keeps Send muted until there is something to send', async () => {
    await openChat()
    const send = () => screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement
    expect(send().disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: '   ' } })
    expect(send().disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Hi' } })
    expect(send().disabled).toBe(false)
  })

  it('puts every bubble\'s time inside it, bottom right, with room kept on its last line (Telegram, owner 11-18)', async () => {
    const at = Date.UTC(2026, 10, 18, 4, 51)

    const snapshot: MatrixSnapshot = {
      ...ready,
      messages: [
        message('$q', { body: 'Plan a trip', timestamp: at }),
        message('$q2', { body: 'Two nights,\nnot three', timestamp: at + 1, sent: true }),
        message('$a1', { own: false, sender: '@atum:test', body: 'On it.', timestamp: at + 2 }),
        message('$a2', { own: false, sender: '@atum:test', body: 'Here is a **plan**.\n\n- Day 1\n- Day 2', timestamp: at + 3 }),
        message('$f', { own: false, sender: '@atum:test', body: 'plan.pdf', attachment: true, attachmentSize: 2048, timestamp: at + 4 }),
        message('$p', { body: 'Thanks', pending: true, timestamp: at + 5 })
      ]
    }

    const { emit, view } = await openChat(snapshot)
    const root = (id: string) => view.container.querySelector<HTMLElement>(`[data-matrix-message-id="${id}"]`)!
    const corner = (id: string) => root(id).querySelector<HTMLElement>('[data-matrix-bubble-meta]')

    // Every bubble of a run has its own time, not only the last one, and nothing under it.
    for (const id of ['$q', '$q2', '$a1', '$a2']) {
      expect(corner(id)?.querySelector('time')?.getAttribute('dateTime')).toBeTruthy()
      expect(corner(id)?.parentElement?.classList.contains('matrix-bubble-timed')).toBe(true)
    }

    expect(view.container.querySelector('[data-matrix-run-time]')).toBeNull()
    // The text's last line keeps room as wide as the corner (a CSS spacer sized by --matrix-meta-room).
    expect(root('$q2').querySelector<HTMLElement>('.composer-human-message')?.dataset.matrixMetaFlow).toBe('plain')
    expect(root('$q2').querySelector('.composer-human-message > p')).toBeTruthy()
    expect(root('$q2').querySelector<HTMLElement>('.composer-human-message')?.style.getPropertyValue('--matrix-meta-room')).toMatch(/^calc\(/)
    expect(root('$a2').querySelector('.matrix-chat-bubble')?.getAttribute('data-matrix-meta-flow')).toBe('markdown')

    // A corner holds the time, and while sending its clock: nothing else (no tick, no "Sent" word).
    const cornerExtras = (id: string) =>
      [...corner(id)!.children].filter(node => !node.matches('time, [data-matrix-edited], [data-matrix-sending]'))

    expect(cornerExtras('$q2')).toHaveLength(0)
    expect(corner('$q2')?.querySelector('svg')).toBeNull()
    // Still sending: the clock sits in the corner, named for screen readers.
    expect(within(corner('$p')!).getByRole('status', { name: 'Sending' })).toBeTruthy()
    // Once the server has it, the clock goes and the time is all the corner says.
    emit({ ...snapshot, messages: snapshot.messages.map(m => (m.id === '$p' ? { ...m, pending: false, sent: true } : m)) })
    await waitFor(() => expect(corner('$p')?.querySelector('[data-matrix-sending]')).toBeNull())
    expect(cornerExtras('$p')).toHaveLength(0)
    expect(corner('$p')?.querySelector('svg')).toBeNull()
    // A file shows its time on the size line, never over the Save button.
    expect(root('$f').querySelector('[data-matrix-file-card] [data-matrix-bubble-meta] time')).toBeTruthy()
  })

  const answerMore = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-matrix-message-id="$a"] [data-matrix-message-more]')!

  const openAnswerMenu = (container: HTMLElement) =>
    fireEvent.keyDown(answerMore(container).querySelector('[data-matrix-answer-menu]')!, { key: 'Enter' })

  it('draws an answer like a normal chat message: no row under it, only a "…" beside it (owner 12-14)', async () => {
    const { view } = await openChat()
    const more = answerMore(view.container)
    const answer = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$a"]')!

    expect(view.container.querySelector('[data-matrix-answer-actions]')).toBeNull()
    expect(within(answer).queryByRole('button', { name: 'Good answer' })).toBeNull()
    expect(within(answer).queryByRole('button', { name: 'Bad answer' })).toBeNull()
    // Its time sits inside its bubble, bottom right, as a person's does (Telegram, owner 11-18).
    expect(answer.querySelector('.matrix-chat-bubble > [data-matrix-bubble-meta] time')).toBeTruthy()
    expect(answer.querySelector('[data-matrix-run-time]')).toBeNull()
    // Beside the bubble, at its first line, always there: no hover-only bar of buttons.
    expect(more.dataset.matrixMessageMore).toBe('start')
    expect(more.parentElement!.querySelector(':scope > [data-matrix-bubble-column]')).toBeTruthy()
    expect(answer.querySelector('[data-matrix-message-toolbar]')).toBeNull()
    expect(more.classList.contains('opacity-0')).toBe(false)
    expect(more.classList.contains('pointer-events-none')).toBe(false)
    expect(within(more).getAllByRole('button')).toHaveLength(1)
    expect(more.querySelector<HTMLElement>('[data-matrix-answer-menu]')!.tabIndex).toBe(0)
    expect(within(answer).queryByRole('button', { name: 'Reply' })).toBeNull()
    // Your own bubble has the same bare "…" beside it, level with its middle.
    const own = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$q"] [data-matrix-message-more]')!
    expect(own.dataset.matrixMessageMore).toBe('center')
    expect(own.parentElement!.querySelector(':scope > [data-matrix-bubble-column]')).toBeTruthy()
    expect(within(own).getAllByRole('button')).toHaveLength(1)
    // Reply, Forward and the rest are in the "…".
    openAnswerMenu(view.container)
    expect(screen.getByRole('menuitem', { name: 'Reply' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Copy' })).toBeTruthy()
  })

  it("asks an answer's question again and copies it from the answer's menu", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const { bridge, view } = await openChat()

    openAnswerMenu(view.container)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Retry' }))
    await waitFor(() =>
      expect(bridge.sendTurn).toHaveBeenCalledExactlyOnceWith('!assistant:test', 'Plan a trip to Đà Lạt')
    )
    openAnswerMenu(view.container)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Here is a **plan**.'))
    expect(bridge.command).not.toHaveBeenCalled()
  })

  it("copies through the Matrix window's clipboard bridge, never the refused web clipboard", async () => {
    // The Matrix window has no hermesDesktop and its session denies the web clipboard, so the
    // renderer must hand the text to main through window.atumMatrix.clipboard.
    const refused = vi.fn(async () => {
      throw new DOMException('Write permission denied.', 'NotAllowedError')
    })

    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: refused } })
    const { bridge, view } = await openChat()

    const writeText = vi.fn(async (_text: string) => {})

    ;(bridge as { clipboard?: unknown }).clipboard = { writeText }

    openAnswerMenu(view.container)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith('Here is a **plan**.'))
    expect(refused).not.toHaveBeenCalled()
  })

  it('opens the same menu when the message is right-clicked, and leaves a text selection alone', async () => {
    const { view } = await openChat()
    const answer = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$a"]')!
    const own = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$q"]')!

    expect(fireEvent.contextMenu(answer.querySelector('.matrix-chat-bubble')!, { clientX: 120, clientY: 80 })).toBe(false)
    expect((await screen.findByRole('menu')).hasAttribute('data-matrix-message-context-menu')).toBe(true)
    expect(await screen.findByRole('menuitem', { name: 'Copy' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Retry' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    // Yours opens your own "…" (Edit and Delete).
    expect(fireEvent.contextMenu(own.querySelector('.composer-human-message')!)).toBe(false)
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    // Words the person has selected keep the browser's own menu (copy that selection).
    const bubble = answer.querySelector('.matrix-chat-bubble')!
    window.getSelection()!.selectAllChildren(bubble)
    expect(fireEvent.contextMenu(bubble)).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
    window.getSelection()!.removeAllRanges()
  })

  it('says under an answer that a fallback gave it, with no row of its own and never a cost (owner 11-11)', async () => {
    const fallback = { plan: 'chatgpt' as const, reason: 'offline' as const, servedBy: 'nguyet-thuc' }

    await openChat({
      ...ready,
      messages: [
        ...ready.messages,
        message('$fallback', {
          own: false,
          sender: '@atum:test',
          body: '',
          notice: true,
          replyTo: '$a',
          subscriptionFallback: fallback
        })
      ]
    })

    const root = (id: string) => window.document.querySelector<HTMLElement>(`[data-matrix-message-id="${id}"]`)
    await waitFor(() => expect(root('$a')).toBeTruthy())
    expect(root('$fallback')).toBeNull()
    const line = root('$a')!.querySelector<HTMLElement>('[data-matrix-subscription-fallback]')
    expect(line?.textContent).toBe('Answered with a fallback')
    expect(root('$a')!.textContent).not.toMatch(/Proton/u)
    // Your own question never carries it.
    expect(root('$q')?.querySelector('[data-matrix-subscription-fallback]')).toBeNull()
  })

  it('shows a working line only while its turn works: an ended one, a settled one and a removed one leave nothing', async () => {
    const line = (id: string, body: string, extra: Partial<MatrixSnapshot['messages'][number]> = {}) =>
      message(id, {
        own: false,
        sender: '@atum:test',
        body,
        notice: true,
        replyTo: '$q',
        progress: {
          profile: 'atum.agent-turns/1.3',
          scope: 'owner_private',
          phase: 'working',
          kind: 'todo',
          revision: 0
        },
        ...extra
      })

    const working = {
      ...ready,
      messages: [
        message('$q', { body: 'Plan a trip to Đà Lạt' }),
        message('$ack', { own: false, sender: '@atum:test', body: 'Để mình xem rồi lên kế hoạch nhé.', interim: true }),
        line('$line', 'Đang tra cứu trên web…')
      ]
    }

    const root = (id: string) => window.document.querySelector<HTMLElement>(`[data-matrix-message-id="${id}"]`)
    const { emit } = await openChat(working)
    // The acknowledgement is a real message; the working line is one muted row under the
    // typing bubble, never a transcript message of its own.
    expect(root('$ack')).toBeTruthy()
    expect(root('$line')).toBeNull()
    const workingLine = window.document.querySelector<HTMLElement>('[data-matrix-progress-line]')
    expect(workingLine?.textContent).toBe('Đang tra cứu trên web…')
    expect(workingLine?.closest('[data-matrix-agent-working]')).toBeTruthy()

    emit({
      ...working,
      messages: [
        ...working.messages,
        // History: a settled line of an earlier build, an old fixed wait line, and a line the agent removed.
        line('$settled', 'Sắp xong.', {
          progress: {
            profile: 'atum.agent-turns/1.3',
            scope: 'owner_private',
            phase: 'settled',
            kind: 'settled',
            revision: 2
          }
        }),
        message('$waited', { own: false, sender: '@atum:test', body: 'Đã chờ máy Mac của bạn.', notice: true }),
        message('$removed', { own: false, sender: '@atum:test', body: '', redacted: true }),
        message('$a', { own: false, sender: '@atum:test', body: 'Here is a plan.', replyTo: '$q' })
      ]
    })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-message-id="$a"]')).toBeTruthy())

    for (const id of ['$line', '$settled', '$waited', '$removed']) {
      expect(window.document.querySelector(`[data-matrix-message-id="${id}"]`)).toBeNull()
    }

    expect(window.document.querySelector('[data-matrix-progress-line]')).toBeNull()
    // The acknowledgement stays: it was a real message.
    expect(root('$ack')).toBeTruthy()
    expect(screen.queryByText('Message deleted')).toBeNull()
  })

  it('edits your newest question for real, then asks it again as the next turn', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => '$edit')
    const { bridge } = await openChat(ready, command)
    const box = () => screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
    fireEvent.change(box(), { target: { value: 'a draft' } })
    const trigger = window.document.querySelector<HTMLButtonElement>('[data-matrix-message-actions]')!
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    await waitFor(() => expect(box().value).toBe('Plan a trip to Đà Lạt'))
    // Your newest question in your assistant's chat: it answers again once changed.
    expect(screen.getByText('Editing · Atum will answer again')).toBeTruthy()
    expect(bridge.sendTurn).not.toHaveBeenCalled()

    fireEvent.change(box(), { target: { value: 'Plan a trip to Huế' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({
        kind: 'edit',
        roomId: '!assistant:test',
        eventId: '$q',
        body: 'Plan a trip to Huế'
      })
    )
    // Append-only: the changed words are the next turn, nothing earlier is rewritten.
    await waitFor(() =>
      expect(bridge.sendTurn).toHaveBeenCalledExactlyOnceWith('!assistant:test', 'Plan a trip to Huế')
    )
    // The draft that was in the box comes back.
    await waitFor(() => expect(box().value).toBe('a draft'))
    expect(screen.queryByText('Editing · Atum will answer again')).toBeNull()
    // Answered already: Find the answer is not offered.
    fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(screen.queryByRole('menuitem', { name: 'Find the answer' })).toBeNull()
  })

  it('never drops a send that still reaches the box while the assistant is paused', async () => {
    const { bridge, emit, view } = await openChat()
    const box = () => screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
    fireEvent.change(box(), { target: { value: 'Book the train' } })
    // The assistant pauses between typing and sending: Send goes off at once, and so does an
    // answer's Retry…
    emit({ ...ready, readiness: { phase: 'degraded', step: 'ai', code: 'offline', since: 2 } })
    await waitFor(() => expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true))
    openAnswerMenu(view.container)
    expect(screen.getByRole('menuitem', { name: 'Retry' }).hasAttribute('data-disabled')).toBe(true)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    // …and a send that gets through anyway keeps its words, and says why.
    fireEvent.submit(box().closest('form')!)
    expect(await screen.findByText('Atum isn’t ready yet, so nothing was sent. Try again in a moment.')).toBeTruthy()
    expect(box().value).toBe('Book the train')
    expect(bridge.sendTurn).not.toHaveBeenCalled()

    // Back to ready, the same words go out.
    emit(ready)
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledExactlyOnceWith('!assistant:test', 'Book the train'))
  })

  it('never lets a retry of an older message too long to send replace the draft in the box', async () => {
    // Sent by an earlier build (16,000 characters), now over one message's bytes (FR20).
    const legacy = '字'.repeat(16_000)

    const { bridge, view } = await openChat({
      ...ready,
      messages: [
        message('$q', { body: legacy }),
        message('$a', { own: false, sender: '@atum:test', body: 'Here is a **plan**.', replyTo: '$q' })
      ]
    })

    const box = () => screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
    fireEvent.change(box(), { target: { value: 'a draft' } })
    openAnswerMenu(view.container)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Retry' }))

    expect(await screen.findByText(/too long to send in one go/)).toBeTruthy()
    expect(box().value).toBe('a draft')
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  it('keeps an edit that asks again in its bar while the assistant is paused, saving nothing', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => '$edit')
    const { bridge, emit } = await openChat(ready, command)
    const box = () => screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    await waitFor(() => expect(box().value).toBe('Plan a trip to Đà Lạt'))
    expect(screen.getByText('Editing · Atum will answer again')).toBeTruthy()
    fireEvent.change(box(), { target: { value: 'Plan a trip to Huế' } })
    emit({ ...ready, readiness: { phase: 'starting', step: 'hermes', since: 2 } })
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true))
    fireEvent.submit(box().closest('form')!)

    expect(await screen.findByText('Atum isn’t ready yet, so nothing was sent. Try again in a moment.')).toBeTruthy()
    expect(box().value).toBe('Plan a trip to Huế')
    expect(screen.getByText('Editing · Atum will answer again')).toBeTruthy()
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'edit' }))
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  it('stages a chosen file as a chip, sends it before the words, and says plainly when it is too big', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    const { bridge } = await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const input = screen.getByLabelText('Attach file (up to 20 MB)') as HTMLInputElement

    const big = new File(['x'], 'huge.mov')
    Object.defineProperty(big, 'size', { value: MATRIX_MAX_FILE_BYTES + 1 })
    fireEvent.change(input, { target: { files: [big] } })
    expect(screen.getByRole('alert').textContent).toBe('Choose a file no larger than 20 MB.')
    expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()

    const notes = new File(['hello'], 'notes.txt')
    Object.defineProperty(notes, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
    fireEvent.change(input, { target: { files: [notes] } })
    expect(screen.queryByRole('alert')).toBeNull()
    const chip = window.document.querySelector<HTMLElement>('[data-matrix-staged-file]')!
    expect(within(chip).getByText('notes.txt')).toBeTruthy()
    // Choosing never sends: the file waits for Send.
    expect(command).not.toHaveBeenCalled()

    fireEvent.click(within(chip).getByRole('button', { name: 'Remove notes.txt' }))
    expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()

    fireEvent.change(input, { target: { files: [notes] } })
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), {
      target: { value: 'Here are the notes' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(command).toHaveBeenCalledTimes(2))
    expect(command.mock.calls[0]![0]).toMatchObject({ kind: 'attach', roomId: group.id, name: 'notes.txt' })
    expect(command.mock.calls[1]![0]).toEqual({ kind: 'send', roomId: group.id, body: 'Here are the notes', transactionId: TXN })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull())
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  it('sends a staged file on its own, from the button or Enter', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const notes = new File(['hello'], 'notes.txt')
    Object.defineProperty(notes, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })

    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [notes] } })
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement
    expect(send.disabled).toBe(false)
    fireEvent.click(send)
    await waitFor(() => expect(command).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'attach' })))

    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [notes] } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: COMPOSER }), { key: 'Enter' })
    await waitFor(() => expect(command).toHaveBeenCalledTimes(2))
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
  })

  it('prepares a photo from the Photos picker: Send waits, a data: thumbnail shows, and the photo goes as inline media', async () => {
    mediaPrepare.image.mockReset()
    mediaPrepare.video.mockReset()
    let finish: (prepared: PreparedMediaAttachment) => void = () => {}
    mediaPrepare.image.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const photo = new File(['raw'], 'beach.jpg', { type: 'image/jpeg' })

    fireEvent.change(screen.getByLabelText('Photos and videos'), { target: { files: [photo] } })

    expect(mediaPrepare.image).toHaveBeenCalledExactlyOnceWith(photo, { signal: expect.any(AbortSignal) })
    const chip = window.document.querySelector<HTMLElement>('[data-matrix-staged-file]')!
    expect(within(chip).getByText('beach.jpg')).toBeTruthy()
    expect(chip.querySelector('[data-matrix-staged-preview="preparing"]')).not.toBeNull()
    expect(within(chip).getByRole('status').textContent).toBe('Preparing to send…')
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    // Enter can't send it either while it is being prepared.
    fireEvent.keyDown(screen.getByRole('textbox', { name: COMPOSER }), { key: 'Enter' })
    expect(command).not.toHaveBeenCalled()

    const bytes = new Uint8Array([1, 2, 3])

    const media = {
      kind: 'image' as const,
      mimeType: 'image/jpeg',
      width: 4,
      height: 3,
      thumbnail: { bytes: new Uint8Array([4]), mimeType: 'image/jpeg' as const, width: 4, height: 3 }
    }

    act(() => finish({ name: 'beach.jpg', bytes, contentType: 'image/jpeg', media, previewUrl: 'data:image/jpeg;base64,BA==' }))

    const preview = await waitFor(() => {
      const image = chip.querySelector<HTMLImageElement>('img[data-matrix-staged-preview]')
      expect(image).not.toBeNull()

      return image!
    })
    // The window's CSP paints `data:` images only, never `blob:`.
    expect(preview.getAttribute('src')).toBe('data:image/jpeg;base64,BA==')
    expect(within(chip).queryByRole('status')).toBeNull()
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledExactlyOnceWith({
        kind: 'attach',
        roomId: group.id,
        name: 'beach.jpg',
        contentType: 'image/jpeg',
        bytes,
        media,
        matrixTransactionId: expect.stringMatching(/^atum-a-[A-Za-z0-9-]{8,57}$/)
      })
    )
    await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull())
  })

  it('says a photo that could not be read and a video that is too big, and sends neither', async () => {
    mediaPrepare.image.mockReset()
    mediaPrepare.video.mockReset()
    mediaPrepare.image.mockImplementation(async () => { throw new Error('media_unreadable') })
    mediaPrepare.video.mockImplementation(async () => { throw new Error('matrix_file_invalid') })
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const photos = screen.getByLabelText('Photos and videos')

    fireEvent.change(photos, { target: { files: [new File(['?'], 'broken.heic', { type: 'image/heic' })] } })
    await waitFor(() =>
      expect(window.document.querySelector('[data-matrix-media-unreadable]')?.textContent).toBe(
        'This photo or video could not be read. Choose another file.'
      )
    )
    expect(window.document.querySelector('[data-matrix-media-unreadable]')!.getAttribute('role')).toBe('status')
    expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()

    fireEvent.change(photos, { target: { files: [new File(['v'], 'trip.mp4', { type: 'video/mp4' })] } })
    expect(window.document.querySelector('[data-matrix-media-unreadable]')).toBeNull()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('Choose a file no larger than 20 MB.')
    expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()
    expect(command).not.toHaveBeenCalled()
  })

  it('stages a readable video this window cannot play as an ordinary file', async () => {
    mediaPrepare.image.mockReset()
    mediaPrepare.video.mockReset()
    const bytes = new Uint8Array([9, 9])
    mediaPrepare.video.mockImplementation(async file => ({ name: file.name, bytes, contentType: 'video/quicktime', fallbackFile: true }))
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const hevc = new File(['hevc'], 'hevc.mov', { type: 'video/quicktime' })
    Object.defineProperty(hevc, 'arrayBuffer', { value: async () => new TextEncoder().encode('hevc').buffer })

    fireEvent.change(screen.getByLabelText('Photos and videos'), { target: { files: [hevc] } })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-preview]')).toBeNull())
    expect(window.document.querySelector('[data-matrix-media-unreadable]')).toBeNull()
    const chip = window.document.querySelector<HTMLElement>('[data-matrix-staged-file]')!
    expect(within(chip).getByText('hevc.mov')).toBeTruthy()
    await waitFor(() => expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false))

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(command).toHaveBeenCalledOnce())
    expect(command.mock.calls[0]![0]).toMatchObject({ kind: 'attach', name: 'hevc.mov', contentType: 'video/quicktime' })
    expect(command.mock.calls[0]![0]).not.toHaveProperty('media')
  })

  it('prepares staged photos one at a time, and aborts a preparation when its photo is removed, never showing the stale one', async () => {
    mediaPrepare.image.mockReset()
    mediaPrepare.video.mockReset()
    const signals: AbortSignal[] = []
    const finishers: Array<(prepared: PreparedMediaAttachment) => void> = []

    mediaPrepare.image.mockImplementation((_file, options?: { signal?: AbortSignal }) => new Promise((resolve, reject) => {
      signals.push(options!.signal!)
      finishers.push(resolve)
      options!.signal!.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }))

    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const photos = screen.getByLabelText('Photos and videos')
    const first = new File(['1'], 'first.jpg', { type: 'image/jpeg' })
    const second = new File(['2'], 'second.jpg', { type: 'image/jpeg' })

    fireEvent.change(photos, { target: { files: [first] } })
    fireEvent.change(photos, { target: { files: [second] } })
    // Both wait in the box; only one decodes at a time.
    expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(2)
    expect(signals).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Remove first.jpg' }))
    expect(signals[0]!.aborted).toBe(true)
    await waitFor(() => expect(signals).toHaveLength(2))
    expect(signals[1]!.aborted).toBe(false)
    finishers[0]!({ name: 'first.jpg', bytes: new Uint8Array([1]), contentType: 'image/jpeg', previewUrl: 'data:image/jpeg;base64,AQ==' })
    await waitFor(() => {
      const chips = window.document.querySelectorAll<HTMLElement>('[data-matrix-staged-file]')
      expect(chips).toHaveLength(1)
      expect(within(chips[0]!).getByText('second.jpg')).toBeTruthy()
    })
    expect(window.document.querySelector('img[data-matrix-staged-preview]')).toBeNull()
    expect(window.document.querySelector('[data-matrix-media-unreadable]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Remove second.jpg' }))
    expect(signals[1]!.aborted).toBe(true)
    await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull())
    expect(window.document.querySelector('[data-matrix-media-unreadable]')).toBeNull()
    expect(command).not.toHaveBeenCalled()
  })

  /** A drag from Finder: `Files` in its types, each file as an item (a folder's entry says so). */
  function fileDrag(files: File[], { folders = [] as File[], types = ['Files'] } = {}) {
    const entries = [...files.map(file => ({ file, directory: false })), ...folders.map(file => ({ file, directory: true }))]

    return {
      dataTransfer: {
        types,
        files: entries.map(entry => entry.file),
        items: entries.map(entry => ({
          kind: 'file',
          type: entry.file.type,
          getAsFile: () => entry.file,
          webkitGetAsEntry: () => ({ isDirectory: entry.directory })
        })),
        dropEffect: 'none'
      }
    }
  }

  const readable = (file: File, text: string) => {
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(text).buffer })

    return file
  }

  const dropZone = () => window.document.querySelector<HTMLElement>('[data-matrix-drop-zone="chat"]')!
  const overlay = () => window.document.querySelector<HTMLElement>('[data-matrix-drop-overlay]')

  const preparedPhoto = (file: File) => ({
    name: file.name,
    bytes: new Uint8Array([7]),
    contentType: 'image/jpeg',
    media: {
      kind: 'image' as const,
      mimeType: 'image/jpeg',
      width: 4,
      height: 3,
      thumbnail: { bytes: new Uint8Array([8]), mimeType: 'image/jpeg' as const, width: 4, height: 3 }
    },
    previewUrl: 'data:image/jpeg;base64,Bw=='
  })

  it('shows a steady drop frame for files from Finder over the chat, and ignores drags that carry no files', async () => {
    await openChat({ ...ready, roomId: group.id, messages: [] })
    const notes = new File(['hello'], 'notes.txt')

    // Text or a sidebar room dragged over the chat is not a file drop.
    fireEvent.dragEnter(dropZone(), fileDrag([], { types: ['text/plain'] }))
    fireEvent.dragEnter(dropZone(), fileDrag([], { types: ['application/x-atum-team-space-room'] }))
    expect(overlay()).toBeNull()

    fireEvent.dragEnter(dropZone(), fileDrag([notes]))
    expect(overlay()?.textContent).toBe('Drop files to attach')
    // Crossing into a child and back out of the parent keeps the frame (no flicker).
    const transcript = window.document.querySelector<HTMLElement>('[data-matrix-transcript], [data-slot="composer-rich-input"]')!
    fireEvent.dragEnter(transcript, fileDrag([notes]))
    fireEvent.dragLeave(dropZone(), fileDrag([notes]))
    expect(overlay()).not.toBeNull()
    expect(fireEvent.dragOver(transcript, fileDrag([notes]))).toBe(false)
    fireEvent.dragLeave(transcript, fileDrag([notes]))
    expect(overlay()).toBeNull()

    fireEvent.dragEnter(dropZone(), fileDrag([notes]))
    expect(overlay()).not.toBeNull()
    fireEvent.drop(dropZone(), fileDrag([notes]))
    expect(overlay()).toBeNull()
  })

  it('stages a dropped photo and several files with previews, and sends each in order before the words', async () => {
    mediaPrepare.image.mockReset()
    mediaPrepare.video.mockReset()
    mediaPrepare.image.mockImplementation(async file => preparedPhoto(file))
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const photo = new File(['raw'], 'beach.jpg', { type: 'image/jpeg' })
    const pdf = readable(new File(['pdf'], 'report.pdf', { type: 'application/pdf' }), 'pdf')
    const pptx = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    const deck = readable(new File(['pptx'], 'deck.pptx', { type: pptx }), 'pptx')

    fireEvent.dragEnter(dropZone(), fileDrag([photo, pdf, deck]))
    expect(fireEvent.drop(dropZone(), fileDrag([photo, pdf, deck]))).toBe(false)

    await waitFor(() => expect(window.document.querySelector('img[data-matrix-staged-preview]')).not.toBeNull())
    const chips = [...window.document.querySelectorAll<HTMLElement>('[data-matrix-staged-file]')]
    expect(chips.map(chip => chip.querySelector('[data-matrix-file-card]')?.textContent?.split(/\d/)[0])).toEqual([
      'beach.jpg', 'report.pdf', 'deck.pptx'
    ])
    expect(chips[0]!.querySelector('img[data-matrix-staged-preview]')!.getAttribute('src')).toBe('data:image/jpeg;base64,Bw==')
    expect(command).not.toHaveBeenCalled()

    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'From the trip' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(command).toHaveBeenCalledTimes(4))
    expect(command.mock.calls[0]![0]).toEqual({
      kind: 'attach', roomId: group.id, name: 'beach.jpg', contentType: 'image/jpeg',
      bytes: new Uint8Array([7]), media: preparedPhoto(photo).media, matrixTransactionId: expect.stringMatching(/^atum-a-/)
    })
    // Each staged file has its own transaction.
    expect(new Set(command.mock.calls.slice(0, 3).map(([request]) => (request as { matrixTransactionId?: string }).matrixTransactionId)).size)
      .toBe(3)
    expect(command.mock.calls[1]![0]).toMatchObject({ kind: 'attach', name: 'report.pdf', contentType: 'application/pdf' })
    expect(command.mock.calls[1]![0]).not.toHaveProperty('media')
    expect(command.mock.calls[2]![0]).toMatchObject({ kind: 'attach', name: 'deck.pptx' })
    expect(command.mock.calls[3]![0]).toEqual({ kind: 'send', roomId: group.id, body: 'From the trip', transactionId: TXN })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull())
  })

  it('keeps only the unsent files and the words when one upload fails partway', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async request => {
      if (request.kind === 'attach' && request.name === 'two.txt') {
        throw new Error("Error invoking remote method 'matrix:ui': Error: matrix_not_ready")
      }

      return null
    })

    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const files = ['one.txt', 'two.txt', 'three.txt'].map(name => readable(new File([name], name), name))
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files } })
    expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(3)
    const box = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'Three notes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(window.document.querySelector('[data-matrix-failure]')).not.toBeNull())
    await waitFor(() => expect(box.value).toBe('Three notes'))
    const left = [...window.document.querySelectorAll<HTMLElement>('[data-matrix-staged-file]')]
    expect(left.map(chip => within(chip).getByText(/\.txt$/).textContent)).toEqual(['two.txt', 'three.txt'])
    expect(command.mock.calls.filter(([request]) => request.kind === 'attach').map(([request]) => (request as { name: string }).name))
      .toEqual(['one.txt', 'two.txt'])
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
  })

  it('retries a file whose upload failed under the same transaction, so it posts once', async () => {
    let attempts = 0

    const command = vi.fn<MatrixUiBridge['command']>(async request => {
      if (request.kind === 'attach' && attempts++ === 0) {
        throw new Error("Error invoking remote method 'matrix:ui': Error: matrix_not_ready")
      }

      return request.kind === 'attach' ? '$file' : null
    })

    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), {
      target: { files: [readable(new File(['notes'], 'notes.txt'), 'notes')] }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-failure]')).not.toBeNull())
    expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull())
    const attaches = command.mock.calls.map(([request]) => request).filter(request => request.kind === 'attach')
    expect(attaches).toHaveLength(2)
    expect(attaches[0]!.matrixTransactionId).toMatch(/^atum-a-[A-Za-z0-9-]{8,57}$/)
    expect(attaches[1]!.matrixTransactionId).toBe(attaches[0]!.matrixTransactionId)
  })

  it('hands a file whose message failed at send to its bubble: it leaves the box, never posts twice, and the rest wait', async () => {
    const pendingId = '~!group:test:file-failed'
    const snapshot = { ...ready, roomId: group.id, messages: [] }
    let emit!: (snapshot: MatrixSnapshot) => void

    const command = vi.fn<MatrixUiBridge['command']>(async request => {
      if (request.kind === 'attach' && request.name === 'one.txt') {
        // Uploaded, then the event send failed: the SDK keeps the failed message in its pending list.
        emit({ ...snapshot, messages: [message(pendingId, { body: 'one.txt', failed: true, timestamp: Date.now() })] })
        throw new Error("Error invoking remote method 'matrix:ui': Error: matrix_send_failed_pending")
      }

      if (request.kind === 'resend') {
        emit({ ...snapshot, messages: [message('$one', { body: 'one.txt', sent: true })] })

        return '$one'
      }

      return request.kind === 'attach' ? '$two' : '$words'
    })

    const chat = await openChat(snapshot, command)
    emit = chat.emit
    const files = ['one.txt', 'two.txt'].map(name => readable(new File([name], name), name))
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files } })
    const box = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'Two notes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    const retry = await screen.findByRole('button', { name: 'Try now' })
    // The failed file's only retry is its bubble; the next file and the words stay in the box.
    await waitFor(() => expect(box.value).toBe('Two notes'))
    const left = [...window.document.querySelectorAll<HTMLElement>('[data-matrix-staged-file]')]
    expect(left.map(chip => within(chip).getByText(/\.txt$/).textContent)).toEqual(['two.txt'])

    fireEvent.click(retry)
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'resend', roomId: group.id, eventId: pendingId }))

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'send', roomId: group.id, body: 'Two notes', transactionId: TXN }))
    const attaches = command.mock.calls.map(([request]) => request).filter(request => request.kind === 'attach')
    expect(attaches.map(request => (request as { name: string }).name)).toEqual(['one.txt', 'two.txt'])
    expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()
  })

  it('says why dropped folders, oversized files and files past the limit stayed out, and stages the rest', async () => {
    await openChat({ ...ready, roomId: group.id, messages: [] })
    const big = new File(['x'], 'huge.mov')
    Object.defineProperty(big, 'size', { value: MATRIX_MAX_FILE_BYTES + 1 })
    const notes = new File(['hello'], 'notes.txt')

    fireEvent.drop(dropZone(), fileDrag([big, notes], { folders: [new File([], 'Holiday')] }))
    expect(screen.getByRole('alert').textContent).toBe('Choose a file no larger than 20 MB.')
    expect(window.document.querySelector('[data-matrix-attach-notice]')?.textContent)
      .toBe('Folders can’t be attached. Drop the files inside instead.')
    expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(1)

    const many = Array.from({ length: 10 }, (_, index) => new File(['x'], `f${index}.txt`))
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: many } })
    expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(10)
    expect(window.document.querySelector('[data-matrix-attach-notice="overflow"]')?.textContent)
      .toBe('Attach up to 10 files at a time. The rest weren’t added.')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  /** What the system clipboard offers a paste: its files (also as items) and any text flavours. */
  function clipboardPaste(files: File[], text: Record<string, string> = {}) {
    return {
      clipboardData: {
        types: [...(files.length ? ['Files'] : []), ...Object.keys(text)],
        files,
        items: [
          ...files.map(file => ({ kind: 'file', type: file.type, getAsFile: () => file })),
          ...Object.keys(text).map(type => ({ kind: 'string', type, getAsFile: () => null }))
        ],
        getData: (type: string) => text[type] ?? ''
      }
    }
  }

  it('stages a pasted screenshot as an inline photo under a clean name and sends it as prepared media', async () => {
    mediaPrepare.image.mockReset()
    mediaPrepare.video.mockReset()
    mediaPrepare.image.mockImplementation(async file => ({ ...preparedPhoto(file), contentType: 'image/png' }))
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const shot = new File(['png'], 'image.png', { type: 'image/png' })
    const box = screen.getByRole('textbox', { name: COMPOSER })

    expect(fireEvent.paste(box, clipboardPaste([shot]))).toBe(false)
    expect(mediaPrepare.image).toHaveBeenCalledOnce()
    const pasted = mediaPrepare.image.mock.calls[0]![0]
    expect(pasted.name).toMatch(/^Pasted image \d{4}-\d{2}-\d{2} at \d{2}\.\d{2}\.\d{2}\.png$/)
    await waitFor(() => expect(window.document.querySelector('img[data-matrix-staged-preview]')).not.toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(command).toHaveBeenCalledOnce())
    expect(command.mock.calls[0]![0]).toMatchObject({ kind: 'attach', name: pasted.name, contentType: 'image/png', media: expect.any(Object) })
  })

  it('stages a file pasted from Finder without its name landing in the box, and leaves a text paste alone', async () => {
    mediaPrepare.image.mockReset()
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const box = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement

    // Plain and formatted words are typing: never consumed, nothing staged.
    expect(fireEvent.paste(box, clipboardPaste([], { 'text/plain': 'hello' }))).toBe(true)
    expect(fireEvent.paste(box, clipboardPaste([], { 'text/html': '<b>hello</b>', 'text/plain': 'hello' }))).toBe(true)
    expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()

    const pdf = readable(new File(['pdf'], 'contract.pdf', { type: 'application/pdf' }), 'pdf')
    expect(fireEvent.paste(box, clipboardPaste([pdf], { 'text/plain': 'contract.pdf' }))).toBe(false)
    expect(box.value).toBe('')
    expect(within(window.document.querySelector<HTMLElement>('[data-matrix-staged-file]')!).getByText('contract.pdf')).toBeTruthy()
    expect(mediaPrepare.image).not.toHaveBeenCalled()

    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(command).toHaveBeenCalledOnce())
    expect(command.mock.calls[0]![0]).toMatchObject({ kind: 'attach', name: 'contract.pdf', contentType: 'application/pdf' })
  })

  it('offers no drop and stages nothing while editing a message, but still keeps the file from opening', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)

    await openChat({ ...ready, roomId: group.id, messages: [message('$mine', { body: 'Draft agenda' })] }, command)
    const box = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    await waitFor(() => expect(box.value).toBe('Draft agenda'))
    const notes = new File(['hello'], 'notes.txt')

    fireEvent.dragEnter(dropZone(), fileDrag([notes]))
    expect(overlay()).toBeNull()
    expect(fireEvent.dragOver(dropZone(), fileDrag([notes]))).toBe(false)
    expect(fireEvent.drop(dropZone(), fileDrag([notes]))).toBe(false)
    expect(fireEvent.paste(box, clipboardPaste([notes], { 'text/plain': 'notes.txt' }))).toBe(true)
    expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()
    expect(command).not.toHaveBeenCalled()
  })

  // BUG-EDIT-MODE-PHOTO-PICKER-NORMAL-CHATS: editing a sent message in an ordinary chat offered the Photos picker; the
  // chosen photo waited in the box, Save changed only the words, and the photo went out with the next message.
  describe('an edit in an ordinary chat takes no photo or file (BUG-EDIT-MODE-PHOTO-PICKER-NORMAL-CHATS)', () => {
    const direct = {
      id: '!linh:test',
      name: 'Linh',
      membership: 'join',
      encrypted: true,
      direct: true,
      participants: [{ userId: owner.userId, membership: 'join' }, { userId: '@linh:test', membership: 'join' }]
    }

    const sent = (room: { id: string }): MatrixSnapshot => ({
      ...ready,
      rooms: [...ready.rooms, direct],
      roomId: room.id,
      messages: [message('$mine', { body: 'Draft agenda' })]
    })

    const photoPicker = () => screen.getByLabelText('Photos and videos') as HTMLInputElement
    const filePicker = () => screen.getByLabelText('Attach file (up to 20 MB)') as HTMLInputElement
    const stagedChips = () => window.document.querySelectorAll('[data-matrix-staged-file]')

    const kindsOf = (command: ReturnType<typeof vi.fn<MatrixUiBridge['command']>>) =>
      command.mock.calls.map(([request]) => (request as { kind: string }).kind)

    async function openPlusMenu() {
      fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions' }), { button: 0, ctrlKey: false })

      return screen.findByRole('menu')
    }

    async function startEdit() {
      const box = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
      fireEvent.keyDown(box, { key: 'ArrowUp' })
      await waitFor(() => expect(box.value).toBe('Draft agenda'))

      return box
    }

    beforeEach(() => {
      mediaPrepare.image.mockReset()
      mediaPrepare.video.mockReset()
      mediaPrepare.image.mockImplementation(async file => preparedPhoto(file))
    })

    it.each([['a group', group], ['a one-to-one chat with a person', direct]])(
      'offers neither picker during an edit in %s, saves only the words, and queues nothing for the next message',
      async (_label, room) => {
        const command = vi.fn<MatrixUiBridge['command']>(async () => '$edit')
        await openChat(sent(room), command)
        await waitFor(() => expect(photoPicker().disabled).toBe(false))
        expect(filePicker().disabled).toBe(false)
        const box = await startEdit()

        expect(photoPicker().disabled).toBe(true)
        expect(filePicker().disabled).toBe(true)
        const menu = await openPlusMenu()
        expect(within(menu).queryByRole('menuitem', { name: 'Photos and videos' })).toBeNull()
        expect(within(menu).queryByRole('menuitem', { name: 'Files' })).toBeNull()
        fireEvent.keyDown(menu, { key: 'Escape' })

        // A picker result that still arrives is ignored, from either picker.
        fireEvent.change(photoPicker(), { target: { files: [new File(['1'], 'beach.jpg', { type: 'image/jpeg' })] } })
        fireEvent.change(filePicker(), { target: { files: [new File(['2'], 'notes.txt', { type: 'text/plain' })] } })
        expect(stagedChips()).toHaveLength(0)
        expect(mediaPrepare.image).not.toHaveBeenCalled()

        fireEvent.change(box, { target: { value: 'Final agenda' } })
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        await waitFor(() => expect(command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'edit', body: 'Final agenda' })))
        await waitFor(() => expect(photoPicker().disabled).toBe(false))
        expect(filePicker().disabled).toBe(false)
        expect(stagedChips()).toHaveLength(0)

        // The next message carries its own words only.
        fireEvent.change(box, { target: { value: 'See you there' } })
        fireEvent.click(screen.getByRole('button', { name: 'Send' }))
        await waitFor(() => expect(kindsOf(command)).toContain('send'))
        expect(kindsOf(command)).not.toContain('attach')
      }
    )

    it('ignores what the Photos picker returns once the box went into an edit while it was open', async () => {
      await openChat(sent(group))
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      const click = vi.spyOn(photoPicker(), 'click').mockImplementation(() => {})
      const menu = await openPlusMenu()
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Photos and videos' }))
      await waitFor(() => expect(click).toHaveBeenCalledOnce())

      // The native picker is still open when the person starts editing; then it returns a photo.
      await startEdit()
      const picker = photoPicker()
      Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['1'], 'beach.jpg', { type: 'image/jpeg' })] })
      picker.disabled = false
      fireEvent.change(picker)
      expect(stagedChips()).toHaveLength(0)
      expect(mediaPrepare.image).not.toHaveBeenCalled()
    })

    it.each(['success', 'failure'])('preserves the restored caption and photo after a late edit %s', async outcome => {
      let finishEdit!: () => void
      let finishPhoto!: () => void
      const photo = new File(['raw'], 'beach.jpg', { type: 'image/jpeg' })
      mediaPrepare.image.mockImplementationOnce(() => new Promise(resolve => {
        finishPhoto = () => resolve(preparedPhoto(photo))
      }))
      const command = vi.fn<MatrixUiBridge['command']>(async request => {
        if (request.kind !== 'edit') {return '$sent'}
        return new Promise<string>((resolve, reject) => {
          finishEdit = outcome === 'success' ? () => resolve('$edited') : () => reject(new Error('edit failed'))
        })
      })
      await openChat(sent(group), command)
      const box = () => screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
      fireEvent.change(box(), { target: { value: 'Trip caption' } })
      fireEvent.change(photoPicker(), { target: { files: [photo] } })
      fireEvent.keyDown(window.document.querySelector<HTMLButtonElement>('[data-matrix-message-id="$mine"] [data-matrix-message-actions]')!, { key: 'Enter' })
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
      fireEvent.change(box(), { target: { value: 'Revised agenda' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(kindsOf(command)).toContain('edit'))
      fireEvent.click(screen.getByRole('button', { name: 'Cancel editing' }))
      await waitFor(() => expect(box().value).toBe('Trip caption'))
      await act(async () => {
        finishEdit()
        finishPhoto()
      })
      await waitFor(() => expect(box().value).toBe('Trip caption'))
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'send', body: 'Trip caption' })))
      expect(kindsOf(command).filter(kind => kind === 'attach' || kind === 'send')).toEqual(['attach', 'send'])
    })

    it('keeps a photo staged before the edit out of the edit, then sends it with the next message', async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => '$edit')
      await openChat(sent(group), command)
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      const photo = new File(['raw'], 'beach.jpg', { type: 'image/jpeg' })
      fireEvent.change(photoPicker(), { target: { files: [photo] } })
      await waitFor(() => expect(window.document.querySelector('img[data-matrix-staged-preview]')).not.toBeNull())

      // Up in the empty box edits the last message: the staged photo waits out of sight, as the draft does.
      const box = await startEdit()
      expect(stagedChips()).toHaveLength(0)
      fireEvent.change(box, { target: { value: 'Final agenda' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'edit', body: 'Final agenda' })))
      expect(kindsOf(command)).not.toContain('attach')

      // The edit over, the photo is back in the box and goes, as ever, before the words.
      await waitFor(() => expect(stagedChips()).toHaveLength(1))
      fireEvent.change(box, { target: { value: 'From the trip' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(kindsOf(command)).toContain('send'))
      expect(kindsOf(command).filter(kind => kind === 'attach' || kind === 'send')).toEqual(['attach', 'send'])
      expect(command.mock.calls.find(([request]) => (request as { kind: string }).kind === 'attach')![0])
        .toMatchObject({ kind: 'attach', roomId: group.id, name: 'beach.jpg', media: preparedPhoto(photo).media })
      expect(mediaPrepare.image).toHaveBeenCalledOnce()
    })
  })

  describe('an app’s chat (REQ-MOON-PHOTOS-DESKTOP-01)', () => {
    const moonApp = (transport: 'bot_api' | 'legacy'): AppDescriptor => ({
      app: 'moon',
      app_id: '00000000-0000-4000-8000-00000000a001',
      app_version_id: '00000000-0000-4000-8000-00000000a002',
      name: { en: 'Moon' },
      subtitle: null,
      description: null,
      icon: null,
      accent: null,
      affiliation: 'first_party',
      verified: true,
      verification: 'official',
      availability: 'available',
      roster_default: true,
      roster_order: 0,
      supported_modes: [],
      matrix_room_context: 'addressed_only',
      has_surface: false,
      link: { mode: 'external_account', state: 'never_linked' },
      bot: {
        v: 1,
        user_id: '@app-moon:test',
        handle: 'moon_bot',
        display_name: 'Moon',
        avatar: { url: 'data:image/png;base64,cG9ydHJhaXQ=', sha256: 'a'.repeat(64) },
        device_generation: 1,
        device: { device_id: 'MOON_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
        state: 'active',
        groups: false,
        consent: 'accepted',
        disclosure_version: 1,
        open_route_id: 'chat',
        open_shared_memory: false,
        purchase_route_id: 'chat',
        ...(transport === 'bot_api' ? { transport_mode: 'bot_api' as const } : {})
      }
    })

    const moonRoom: MatrixRoom = {
      id: '!moon:test',
      name: 'Moon',
      membership: 'join',
      encrypted: false,
      direct: true,
      participants: [{ userId: owner.userId, membership: 'join' }, { userId: '@app-moon:test', membership: 'join' }]
    }

    const moonChat = (transport: 'bot_api' | 'legacy' = 'bot_api'): MatrixSnapshot => ({
      ...ready,
      apps: { state: 'ready', apps: [moonApp(transport)], connections: {} },
      rooms: [...ready.rooms, moonRoom],
      roomId: moonRoom.id,
      members: [
        { userId: owner.userId, name: 'Owner', membership: 'join', canRemove: false },
        { userId: '@app-moon:test', name: 'Moon', membership: 'join', canRemove: false }
      ],
      messages: []
    })

    const photoPicker = () => screen.getByLabelText('Photos and videos') as HTMLInputElement
    const filePicker = () => screen.getByLabelText('Attach file (up to 20 MB)') as HTMLInputElement
    const stagedNames = () => [...window.document.querySelectorAll<HTMLElement>('[data-matrix-staged-file]')]
      .map(chip => chip.querySelector('[data-matrix-file-card]')?.textContent?.split(/\d/)[0])
    const notice = (kind: string) => window.document.querySelector(`[data-matrix-attach-notice="${kind}"]`)?.textContent

    async function openPlusMenu() {
      fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions' }), { button: 0, ctrlKey: false })

      return screen.findByRole('menu')
    }

    beforeEach(() => {
      mediaPrepare.image.mockReset()
      mediaPrepare.video.mockReset()
      mediaPrepare.image.mockImplementation(async file => preparedPhoto(file))
    })

    it('takes photos but greys Files in a Bot API app’s chat, with the photos-and-text reason', async () => {
      await openChat(moonChat())
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      expect(filePicker().disabled).toBe(true)
      expect(photoPicker().accept).toBe('image/jpeg,image/png,image/webp')

      const menu = await openPlusMenu()
      expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Photos and videos', 'Files'])
      expect(within(menu).getByRole('menuitem', { name: 'Photos and videos' }).getAttribute('aria-disabled')).toBeNull()
      const files = within(menu).getByRole('menuitem', { name: 'Files' })
      expect(files.getAttribute('aria-disabled')).toBe('true')
      expect(window.document.getElementById(files.getAttribute('aria-describedby')!)?.textContent)
        .toBe('Moon can read text and photos, but not files yet.')
      expect(screen.queryByText('Moon can only read text messages for now.')).toBeNull()
    })

    it('keeps a legacy app’s chat text only: both pickers off, the text-only reason', async () => {
      // A legacy app's direct chat opens its own setup over the shell, so its box is read without the a11y filter.
      fixture(async () => moonChat('legacy'), 'en')
      await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
      const box = await screen.findByRole('textbox', { name: COMPOSER, hidden: true })
      const plus = () => screen.getByRole('button', { name: 'More actions', hidden: true })
      await waitFor(() => expect(plus().hasAttribute('data-attach-closed')).toBe(true))
      expect(photoPicker().disabled).toBe(true)
      expect(filePicker().disabled).toBe(true)

      fireEvent.pointerDown(plus(), { button: 0, ctrlKey: false })
      const menu = await screen.findByRole('menu', { hidden: true })
      expect(within(menu).getAllByRole('menuitem', { hidden: true }).map(item => item.textContent)).toEqual(['Files'])
      const files = within(menu).getByRole('menuitem', { name: 'Files', hidden: true })
      expect(window.document.getElementById(files.getAttribute('aria-describedby')!)?.textContent)
        .toBe('Moon can only read text messages for now.')
      fireEvent.keyDown(menu, { key: 'Escape' })

      // Drop and paste follow the same gate: nothing stages.
      const photo = new File(['raw'], 'moon.jpg', { type: 'image/jpeg' })
      fireEvent.drop(dropZone(), fileDrag([photo]))
      expect(fireEvent.paste(box, clipboardPaste([photo]))).toBe(true)
      expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()
    })

    it('stages only JPEG, PNG and WebP photos from a drop, saying why the rest stayed out', async () => {
      await openChat(moonChat())
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      const jpeg = new File(['1'], 'night.jpg', { type: 'image/jpeg' })
      const webp = new File(['2'], 'crescent.webp', { type: 'image/webp' })
      const gif = new File(['3'], 'spin.gif', { type: 'image/gif' })
      const pdf = new File(['4'], 'chart.pdf', { type: 'application/pdf' })

      fireEvent.dragEnter(dropZone(), fileDrag([jpeg, gif, pdf, webp]))
      expect(fireEvent.drop(dropZone(), fileDrag([jpeg, gif, pdf, webp]))).toBe(false)

      await waitFor(() => expect(stagedNames()).toEqual(['night.jpg', 'crescent.webp']))
      expect(notice('photo-type')).toBe('Only JPEG, PNG, and WebP photos can be attached here.')
      expect(mediaPrepare.image).toHaveBeenCalledTimes(2)
    })

    it('stages at most four photos from a paste, and refuses a fifth with the limit', async () => {
      await openChat(moonChat())
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      const box = screen.getByRole('textbox', { name: COMPOSER })
      const photos = Array.from({ length: 4 }, (_, index) => new File([`${index}`], `phase-${index}.png`, { type: 'image/png' }))

      expect(fireEvent.paste(box, clipboardPaste(photos))).toBe(false)
      await waitFor(() => expect(stagedNames()).toHaveLength(4))
      expect(notice('photo-limit')).toBeUndefined()

      const fifth = new File(['5'], 'phase-5.png', { type: 'image/png' })
      expect(fireEvent.paste(box, clipboardPaste([fifth]))).toBe(false)
      expect(stagedNames()).toHaveLength(4)
      expect(notice('photo-limit')).toBe('Attach up to 4 photos per message.')

      // The Photos picker ends in the same gate: a video is not a photo the app reads.
      const firstChip = window.document.querySelector<HTMLElement>('[data-matrix-staged-file]')!
      fireEvent.click(within(firstChip).getByRole('button', { name: /^Remove / }))
      fireEvent.change(photoPicker(), { target: { files: [new File(['v'], 'clip.mp4', { type: 'video/mp4' })] } })
      expect(stagedNames()).toHaveLength(3)
      expect(notice('photo-type')).toBe('Only JPEG, PNG, and WebP photos can be attached here.')
    })

    it('sends a staged photo to the app’s room as an inline image before the words', async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => null)
      await openChat(moonChat(), command)
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      const photo = new File(['raw'], 'moon.jpg', { type: 'image/jpeg' })

      fireEvent.change(photoPicker(), { target: { files: [photo] } })
      await waitFor(() => expect(window.document.querySelector('img[data-matrix-staged-preview]')).not.toBeNull())
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'What phase is this?' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))

      await waitFor(() => expect(command.mock.calls.some(([request]) => (request as { kind: string }).kind === 'send')).toBe(true))
      const kinds = command.mock.calls.map(([request]) => (request as { kind: string }).kind).filter(kind => kind === 'attach' || kind === 'send')
      expect(kinds).toEqual(['attach', 'send'])
      expect(command.mock.calls.find(([request]) => (request as { kind: string }).kind === 'attach')![0]).toEqual({
        kind: 'attach', roomId: moonRoom.id, name: 'moon.jpg', contentType: 'image/jpeg',
        bytes: new Uint8Array([7]), media: preparedPhoto(photo).media, matrixTransactionId: expect.stringMatching(/^atum-a-/)
      })
      expect(command.mock.calls.find(([request]) => (request as { kind: string }).kind === 'send')![0])
        .toMatchObject({ kind: 'send', roomId: moonRoom.id, body: 'What phase is this?' })
    })

    // R2: a chat that becomes a Bot API app's once its catalog arrives, with the box already holding a draft.
    const beforeCatalog = (): MatrixSnapshot => ({ ...moonChat(), apps: undefined })
    const kindsOf = (command: ReturnType<typeof vi.fn<MatrixUiBridge['command']>>) =>
      command.mock.calls.map(([request]) => (request as { kind: string }).kind)

    it('drops staged files when the chat turns photos-only, says why, and still takes a new photo', async () => {
      const { emit } = await openChat(beforeCatalog())
      await waitFor(() => expect(filePicker().disabled).toBe(false))
      const pdfs = Array.from({ length: 4 }, (_, index) => new File([`${index}`], `chart-${index}.pdf`, { type: 'application/pdf' }))
      fireEvent.change(filePicker(), { target: { files: pdfs } })
      expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(4)

      emit(moonChat())
      await waitFor(() => expect(filePicker().disabled).toBe(true))
      // Nothing is hidden yet counted: the box is empty and says why.
      await waitFor(() => expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(0))
      expect(notice('photo-type')).toBe('Only JPEG, PNG, and WebP photos can be attached here.')

      fireEvent.change(photoPicker(), { target: { files: [new File(['1'], 'night.jpg', { type: 'image/jpeg' })] } })
      await waitFor(() => expect(stagedNames()).toEqual(['night.jpg']))
      expect(notice('photo-limit')).toBeUndefined()
    })

    it('keeps four of six staged photos when the chat turns photos-only, says so, and sends exactly what it shows', async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => null)
      const { emit } = await openChat(beforeCatalog(), command)
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      const photos = Array.from({ length: 6 }, (_, index) => new File([`${index}`], `phase${String.fromCharCode(97 + index)}.png`, { type: 'image/png' }))
      fireEvent.change(photoPicker(), { target: { files: photos } })
      await waitFor(() => expect(stagedNames()).toHaveLength(6))

      emit(moonChat())
      await waitFor(() => expect(stagedNames()).toEqual(['phasea.png', 'phaseb.png', 'phasec.png', 'phased.png']))
      expect(notice('photo-limit')).toBe('Attach up to 4 photos per message.')

      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(kindsOf(command).filter(kind => kind === 'attach')).toHaveLength(4))
      expect(command.mock.calls.filter(([request]) => (request as { kind: string }).kind === 'attach')
        .map(([request]) => (request as { name: string }).name)).toEqual(['phasea.png', 'phaseb.png', 'phasec.png', 'phased.png'])
      await waitFor(() => expect(window.document.querySelectorAll('[data-matrix-staged-file]')).toHaveLength(0))
    })

    const sentByOwner = (): MatrixSnapshot => ({ ...moonChat(), messages: [message('$mine', { body: 'Draft agenda' })] })

    async function startEdit() {
      const box = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
      fireEvent.keyDown(box, { key: 'ArrowUp' })
      await waitFor(() => expect(box.value).toBe('Draft agenda'))

      return box
    }

    it('takes no photo into an edit in a Bot API app’s chat, and queues nothing for the next message', async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => '$edit')
      await openChat(sentByOwner(), command)
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      const box = await startEdit()

      expect(photoPicker().disabled).toBe(true)
      const menu = await openPlusMenu()
      expect(within(menu).queryByRole('menuitem', { name: 'Photos and videos' })).toBeNull()
      fireEvent.keyDown(menu, { key: 'Escape' })

      // A picker result that still arrives is ignored.
      fireEvent.change(photoPicker(), { target: { files: [new File(['1'], 'night.jpg', { type: 'image/jpeg' })] } })
      expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()

      fireEvent.change(box, { target: { value: 'Final agenda' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'edit', body: 'Final agenda' })))
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()
      expect(kindsOf(command)).not.toContain('attach')
    })

    it('ignores what the Photos picker returns once the box went into an edit while it was open', async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => '$edit')
      await openChat(sentByOwner(), command)
      await waitFor(() => expect(photoPicker().disabled).toBe(false))
      const click = vi.spyOn(photoPicker(), 'click').mockImplementation(() => {})
      const menu = await openPlusMenu()
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Photos and videos' }))
      await waitFor(() => expect(click).toHaveBeenCalledOnce())

      // The native picker is still open when the person starts editing; then it returns a photo.
      await startEdit()
      const picker = photoPicker()
      Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['1'], 'night.jpg', { type: 'image/jpeg' })] })
      picker.disabled = false
      fireEvent.change(picker)
      expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()
      expect(mediaPrepare.image).not.toHaveBeenCalled()
    })

    it('keeps photos off for the selected bot in a room another Bot API bot shares, despite a stale direct marker', async () => {
      const sun: AppDescriptor = {
        ...moonApp('bot_api'),
        app: 'sun',
        app_id: '00000000-0000-4000-8000-00000000b001',
        app_version_id: '00000000-0000-4000-8000-00000000b002',
        name: { en: 'Sun' },
        bot: { ...moonApp('bot_api').bot!, user_id: '@app-sun:test', handle: 'sun_bot', display_name: 'Sun' }
      }

      const sunAnswer: MatrixSnapshot['messages'][number] = {
        ...message('$sun', { own: false, sender: '@app-sun:test', body: 'Hello', encrypted: false }),
        botApi: { version: 'io.atum.bot_api/1', botId: sun.app_id, publicMessageId: 1, fallbackText: 'Hello' }
      }

      // Moon (a legacy app) is the room's implicit recipient; Sun's authenticated Bot API message is in the room too.
      await openChat({
        ...moonChat('legacy'),
        apps: { state: 'ready', apps: [moonApp('legacy'), sun], connections: {} },
        rooms: [...ready.rooms, {
          ...moonRoom,
          participants: [...moonRoom.participants!, { userId: '@app-sun:test', membership: 'join' }]
        }],
        members: [...moonChat().members!, { userId: '@app-sun:test', name: 'Sun', membership: 'join', canRemove: false }],
        messages: [sunAnswer]
      }).catch(() => undefined)
      await waitFor(() => expect(screen.getByRole('textbox', { name: COMPOSER, hidden: true })).toBeTruthy())
      await waitFor(() => expect(screen.getByRole('button', { name: 'More actions', hidden: true }).hasAttribute('data-attach-closed')).toBe(true))
      expect(photoPicker().disabled).toBe(true)
      expect(filePicker().disabled).toBe(true)
    })

    // R3: the catalog arrives while a file staged before it is still uploading.
    function pendingAttach() {
      const settle: { resolve?: () => void; reject?: (error: Error) => void } = {}
      let first = true

      const command = vi.fn<MatrixUiBridge['command']>(async request => {
        if ((request as { kind: string }).kind === 'attach' && first) {
          first = false

          return new Promise<null>((resolve, reject) => {
            settle.resolve = () => resolve(null)
            settle.reject = reject
          })
        }

        return null
      })

      return { command, settle }
    }

    const attachCalls = (command: ReturnType<typeof vi.fn<MatrixUiBridge['command']>>) =>
      command.mock.calls.filter(([request]) => (request as { kind: string }).kind === 'attach')
        .map(([request]) => request as { name: string; media?: unknown })

    it('never requeues a file that went out while the chat turned photos-only mid-upload', async () => {
      const { command, settle } = pendingAttach()
      const { emit } = await openChat(beforeCatalog(), command)
      await waitFor(() => expect(filePicker().disabled).toBe(false))
      fireEvent.change(filePicker(), { target: { files: [readable(new File(['jpg'], 'night.jpg', { type: 'image/jpeg' }), 'jpg')] } })
      expect(stagedNames()).toEqual(['night.jpg'])

      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(attachCalls(command)).toHaveLength(1))
      emit(moonChat())
      await waitFor(() => expect(filePicker().disabled).toBe(true))
      settle.resolve!()

      await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull())
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull()
      expect(attachCalls(command).map(call => call.name)).toEqual(['night.jpg'])
    })

    it('keeps a file whose upload failed once, reconciled to a photo after the send, and sends it once on retry', async () => {
      const { command, settle } = pendingAttach()
      const { emit } = await openChat(beforeCatalog(), command)
      await waitFor(() => expect(filePicker().disabled).toBe(false))
      fireEvent.change(filePicker(), { target: { files: [readable(new File(['jpg'], 'night.jpg', { type: 'image/jpeg' }), 'jpg')] } })

      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(attachCalls(command)).toHaveLength(1))
      emit(moonChat())
      await waitFor(() => expect(filePicker().disabled).toBe(true))
      // While it uploads, the box never prepares a second copy of the same file.
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(mediaPrepare.image).not.toHaveBeenCalled()
      settle.reject!(new Error('network'))

      // Still there once, now a prepared photo under photos-only rules.
      await waitFor(() => expect(window.document.querySelector('img[data-matrix-staged-preview]')).not.toBeNull())
      expect(stagedNames()).toEqual(['night.jpg'])

      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(attachCalls(command)).toHaveLength(2))
      expect(attachCalls(command)[1]).toMatchObject({ name: 'night.jpg', media: preparedPhoto(new File([''], 'night.jpg')).media })
      await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull())
      expect(attachCalls(command)).toHaveLength(2)
    })

    it('keeps photos off for a legacy-declared app even with its own Bot API history in the room', async () => {
      const history: MatrixSnapshot['messages'][number] = {
        ...message('$moon', { own: false, sender: '@app-moon:test', body: 'Hello', encrypted: false }),
        botApi: { version: 'io.atum.bot_api/1', botId: moonApp('legacy').app_id, publicMessageId: 1, fallbackText: 'Hello' }
      }

      fixture(async () => ({ ...moonChat('legacy'), messages: [history] }), 'en')
      await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
      await screen.findByRole('textbox', { name: COMPOSER, hidden: true })
      await waitFor(() => expect(screen.getByRole('button', { name: 'More actions', hidden: true }).hasAttribute('data-attach-closed')).toBe(true))
      expect(photoPicker().disabled).toBe(true)
      expect(filePicker().disabled).toBe(true)
    })
  })

  it('offers Forward for a received photo but not a received video, which forwarding cannot carry', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)

    const { view } = await openChat(
      {
        ...ready,
        roomId: group.id,
        members: [
          { userId: owner.userId, name: 'Owner', membership: 'join', canRemove: false },
          { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }
        ],
        messages: [
          message('$photo', {
            own: false, sender: '@linh:test', body: 'beach.jpg', attachment: true,
            rich: { kind: 'image', mimeType: 'image/jpeg', width: 4, height: 3 }
          }),
          message('$video', {
            own: false, sender: '@linh:test', body: 'trip.mp4', attachment: true,
            rich: { kind: 'video', mimeType: 'video/mp4' }
          })
        ]
      },
      command
    )

    const row = (id: string) => view.container.querySelector<HTMLElement>(`[data-matrix-message-id="${id}"]`)!

    // Forward lives in each message's "…".
    const forwardOffered = async (id: string) => {
      fireEvent.keyDown(row(id).querySelector<HTMLElement>('[data-matrix-message-more] button')!, { key: 'Enter' })
      const menu = await screen.findByRole('menu')
      const offered = menu.querySelector('[data-matrix-forward-item]') !== null
      fireEvent.keyDown(menu, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

      return offered
    }

    await waitFor(() => expect(row('$photo').querySelector('[data-matrix-message-more] button')).not.toBeNull())
    expect(await forwardOffered('$photo')).toBe(true)
    expect(within(row('$video')).getByRole('button', { name: 'Play video' })).toBeTruthy()
    expect(await forwardOffered('$video')).toBe(false)
  })

  it('stages anything else from the Photos picker as an ordinary file, unprepared', async () => {
    mediaPrepare.image.mockReset()
    mediaPrepare.video.mockReset()
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const vector = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })
    Object.defineProperty(vector, 'arrayBuffer', { value: async () => new TextEncoder().encode('<svg/>').buffer })

    fireEvent.change(screen.getByLabelText('Photos and videos'), { target: { files: [vector] } })
    expect(mediaPrepare.image).not.toHaveBeenCalled()
    expect(window.document.querySelector('[data-matrix-staged-preview]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(command).toHaveBeenCalledOnce())
    expect(command.mock.calls[0]![0]).toMatchObject({ kind: 'attach', name: 'logo.svg', contentType: 'image/svg+xml' })
    expect(command.mock.calls[0]![0]).not.toHaveProperty('media')
  })

  it('keeps the staged file and the words when the send fails, and Try again sends both', async () => {
    let refuse = true

    const command = vi.fn<MatrixUiBridge['command']>(async request => {
      if (request.kind === 'attach' && refuse) {
        refuse = false
        throw new Error("Error invoking remote method 'matrix:ui': Error: matrix_not_ready")
      }

      return null
    })

    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    const notes = new File(['hello'], 'notes.txt')
    Object.defineProperty(notes, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [notes] } })
    const box = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'Here are the notes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    const failure = () => window.document.querySelector<HTMLElement>('[data-matrix-failure]')
    await waitFor(() => expect(failure()?.dataset.matrixFailure).toBe('not_ready'))
    expect(failure()!.textContent).not.toContain('finishing another step')
    await waitFor(() => expect(box.value).toBe('Here are the notes'))
    expect(within(window.document.querySelector<HTMLElement>('[data-matrix-staged-file]')!).getByText('notes.txt')).toBeTruthy()
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))

    fireEvent.click(within(failure()!).getByRole('button', { name: 'Retry' }))
    await waitFor(() =>
      expect(command).toHaveBeenLastCalledWith({ kind: 'send', roomId: group.id, body: 'Here are the notes', transactionId: TXN })
    )
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'attach', name: 'notes.txt' }))
    await waitFor(() => expect(window.document.querySelector('[data-matrix-staged-file]')).toBeNull())
    await waitFor(() => expect(box.value).toBe(''))
  })

  it('keeps the attach entry where the assistant answers on this Mac', async () => {
    await openChat()
    expect(screen.getByLabelText('Attach file (up to 20 MB)')).toBeTruthy()
  })

  it("offers the attach entry, stages one file, and sends it in a cloud assistant's chat", async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    const { emit, view } = await openChat(ready, command)
    expect(screen.getByLabelText('Attach file (up to 20 MB)')).toBeTruthy()

    const cloud: MatrixSnapshot = {
      ...ready,
      assistant: undefined,
      rooms: ready.rooms.map(each => (each.assistant ? { ...each, agentPrincipal: 'cloud-t' } : each)),
      agents: [
        {
          principal: 'cloud-t',
          userId: '@atum:test',
          ready: false,
          isDefault: true,
          atumModel: true,
          hermes: 'unavailable',
          answering: 'cloud'
        }
      ]
    }

    emit(cloud)
    await waitFor(() => expect(screen.getByLabelText('Attach file (up to 20 MB)')).toBeTruthy())

    // Over 20 MB (the controller's per-file bound): the localized reason, and nothing staged.
    const big = new File(['x'], 'huge.mov')
    Object.defineProperty(big, 'size', { value: MATRIX_MAX_FILE_BYTES + 1 })
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [big] } })
    expect(screen.getByRole('alert').textContent).toBe('Choose a file no larger than 20 MB.')
    expect(view.container.querySelector('[data-matrix-staged-file]')).toBeNull()

    const notes = new File(['hello'], 'notes.txt')
    Object.defineProperty(notes, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
    fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [notes] } })
    const chip = view.container.querySelector<HTMLElement>('[data-matrix-staged-file]')!
    expect(within(chip).getByText('notes.txt')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ kind: 'attach', roomId: assistantRoom.id, name: 'notes.txt' })
      )
    )
  })

  it("shows a received file as a card with Save, and people's markdown rendered", async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)

    const { view } = await openChat(
      {
        ...ready,
        roomId: group.id,
        members: [
          { userId: owner.userId, name: 'Owner', membership: 'join', canRemove: false },
          { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }
        ],
        messages: [
          message('$m1', { own: false, sender: '@linh:test', body: 'The **menu** is in.' }),
          message('$m2', { own: false, sender: '@linh:test', body: 'menu.pdf', attachment: true, attachmentSize: 2048 })
        ]
      },
      command
    )

    expect((await screen.findByText('menu')).closest('[data-streamdown="strong"]')).toBeTruthy()
    expect(screen.queryByText(/\*\*/)).toBeNull()
    // One name for the run, not one per message.
    expect(view.container.querySelectorAll('[data-matrix-sender]')).toHaveLength(1)
    const card = view.container.querySelector<HTMLElement>('[data-matrix-file-card]')!
    expect(within(card).getByText('menu.pdf')).toBeTruthy()
    expect(within(card).getByText(/2\s*kB/i)).toBeTruthy()
    fireEvent.click(within(card).getByRole('button', { name: 'Save menu.pdf' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'download', roomId: group.id, eventId: '$m2' }))
  })

  it("draws Matrix HTML from both people and agents through the typed reader (REQ-RICH-TEXT-AND-LINK-PREVIEWS-01)", async () => {
    const bea = {
      principal: 'bea-principal',
      userId: '@bea:test',
      name: 'Bea',
      isDefault: false,
      ready: true,
      hermes: 'ready' as const,
      atumModel: true
    }

    const { view } = await openChat({
      ...ready,
      roomId: group.id,
      agents: [bea],
      members: [
        { userId: owner.userId, name: 'Owner', membership: 'join', canRemove: false },
        { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false },
        { userId: bea.userId, name: 'Bea', membership: 'join', canRemove: false }
      ],
      messages: [
        message('$rich-person', {
          own: false,
          sender: '@linh:test',
          body: '* steady\n* focused',
          formattedBody: '<ul><li>steady</li><li><span data-mx-spoiler>focused</span></li></ul><script>alert(1)</script>'
        }),
        message('$rich-agent', {
          own: false,
          sender: bea.userId,
          body: 'The **plan** is ready.',
          formattedBody: '<p>The <strong>html</strong> copy</p>'
        })
      ]
    })

    const person = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$rich-person"] [data-matrix-rich-text="person"]')
      expect(found).toBeTruthy()

      return found!
    })

    expect([...person.querySelectorAll('li')].map(item => item.textContent)).toEqual(['steady', 'focused'])
    expect(person.querySelector('[data-matrix-rich-spoiler="hidden"]')?.textContent).toBe('focused')
    expect(person.closest('[data-matrix-meta-flow]')?.getAttribute('data-matrix-meta-flow')).toBe('row')
    expect(view.container.querySelector('script')).toBeNull()

    const agent = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$rich-agent"]')!
    expect(agent.querySelector('[data-matrix-rich-text] strong')?.textContent).toBe('html')
    expect(within(agent).queryByText('plan')).toBeNull()
  })

  it("keeps an agent's maths and code from its adapter's Matrix HTML (REQ-RICH-TEXT-AND-LINK-PREVIEWS-01)", async () => {
    const bea = {
      principal: 'bea-principal',
      userId: '@bea:test',
      name: 'Bea',
      isDefault: false,
      ready: true,
      hermes: 'ready' as const,
      atumModel: true
    }

    const adapter = (name: string) => richTextAdapterOutput.find(entry => entry.name === name)!

    const { view } = await openChat({
      ...ready,
      roomId: group.id,
      agents: [bea],
      members: [
        { userId: owner.userId, name: 'Owner', membership: 'join', canRemove: false },
        { userId: bea.userId, name: 'Bea', membership: 'join', canRemove: false }
      ],
      messages: ['display_maths', 'fenced_code'].map((name, index) =>
        message(`$agent-${name}`, {
          own: false,
          sender: bea.userId,
          body: adapter(name).body,
          formattedBody: adapter(name).formatted_body,
          timestamp: index + 1
        })
      )
    })

    const maths = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$agent-display_maths"] [data-matrix-rich-math="display"]')
      expect(found?.querySelector('.katex-display')).toBeTruthy()

      return found!
    })

    expect(maths.querySelector('annotation')?.textContent).toBe('A = \\pi r^2')
    expect(view.container.querySelector('[data-matrix-message-id="$agent-display_maths"]')?.textContent).not.toContain('$$')

    const code = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$agent-fenced_code"] [data-matrix-rich-language="python"]')!
    expect(code.textContent).toContain('python')
    expect(code.textContent).not.toContain('```')
  })

  it('offers Try now inline and keeps Delete last in the failed message menu', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat(
      {
        ...ready,
        roomId: group.id,
        messages: [message('~!group:test:m1', { failed: true, body: 'Taste on Thursday?' })]
      },
      command
    )

    const failed = window.document.querySelector<HTMLElement>('[data-matrix-send-failed]')!
    expect(within(failed).getByText('Not sent')).toBeTruthy()
    expect(within(failed).queryByRole('button', { name: 'Delete' })).toBeNull()
    // A message that didn't go keeps its one line and its retry, and carries no read marker.
    const failedRoot = failed.closest<HTMLElement>('[data-matrix-message-id]')!
    expect(failedRoot.querySelector('[data-matrix-seen]')).toBeNull()
    fireEvent.click(within(failed).getByRole('button', { name: 'Try now' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({ kind: 'resend', roomId: group.id, eventId: '~!group:test:m1' })
    )
    fireEvent.keyDown(within(failedRoot).getByRole('button', { name: /Message actions/ }), { key: 'Enter' })
    const items = screen.getAllByRole('menuitem')
    expect(items.at(-1)?.textContent).toBe('Delete')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete for everyone?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({ kind: 'discard', roomId: group.id, eventId: '~!group:test:m1' })
    )
  })

  it('shows a reason beside Try now when the SDK no longer has the restored send', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async input => {
      if (input.kind === 'resend') {
        throw new Error("Error invoking remote method 'matrix:ui': Error: matrix_unsent_message_changed")
      }

      return null
    })

    await openChat({
      ...ready,
      roomId: group.id,
      messages: [message('~!group:test:restored', { failed: true, body: 'Still here' })]
    }, command)

    const failed = window.document.querySelector<HTMLElement>('[data-matrix-send-failed]')!
    fireEvent.click(within(failed).getByRole('button', { name: 'Try now' }))
    expect(await within(failed).findByText('This message is no longer available to retry.')).toBeTruthy()
    expect(screen.getByText('Still here')).toBeTruthy()
  })

  it.each([
    ['matrix_operation_failed', 'That didn’t work. Try again.'],
    ['matrix_send_connection_failed', 'Couldn’t reach the messaging service. Check your connection and try again.'],
    ['matrix_send_server_limit', 'The messaging service has reached a limit. Try again later.']
  ])('keeps the %s retry reason when a resend goes from sending back to failed', async (code, reason) => {
    const event = message('~!group:test:m1', { failed: true, body: 'Still here' })
    const snapshot = { ...ready, roomId: group.id, messages: [event] }
    let rejectRetry!: (error: Error) => void

    const command = vi.fn<MatrixUiBridge['command']>(async input =>
      input.kind === 'resend' ? new Promise((_, reject) => { rejectRetry = reject }) : null
    )

    const { emit } = await openChat(snapshot, command)

    fireEvent.click(screen.getByRole('button', { name: 'Try now' }))
    emit({ ...snapshot, messages: [{ ...event, failed: false, pending: true }] })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull())

    emit(snapshot)
    await act(async () => rejectRetry(new Error(`Error invoking remote method 'matrix:ui': Error: ${code}`)))
    const retry = await screen.findByRole('button', { name: 'Try now' })
    expect(within(retry.parentElement!).getByText(reason)).toBeTruthy()
  })

  it('lets the SDK retain a failed send and retries its original event without refilling the composer', async () => {
    const pendingId = '~!group:test:storage-failure'
    const body = 'One copy only'
    const snapshot = { ...ready, roomId: group.id, messages: [] }
    let emit!: (snapshot: MatrixSnapshot) => void

    const command = vi.fn<MatrixUiBridge['command']>(async input => {
      if (input.kind === 'send') {
        emit({ ...snapshot, messages: [message(pendingId, { body, failed: true, timestamp: Date.now() })] })
        throw new Error('matrix_send_failed_pending')
      }

      if (input.kind === 'resend') {
        emit({ ...snapshot, messages: [message('$sent', { body, sent: true })] })

        return '$sent'
      }

      return null
    })

    const chat = await openChat(snapshot, command)
    emit = chat.emit

    const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: COMPOSER })
    fireEvent.change(box, { target: { value: body } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await screen.findByRole('button', { name: 'Try now' })
    await waitFor(() => expect(screen.getAllByText(body)).toHaveLength(1))
    expect(box.value).toBe('')
    // Re-query after the outgoing echo clears so we never click a button detached when the list shrank.
    const retry = screen.getByRole<HTMLButtonElement>('button', { name: 'Try now' })
    await waitFor(() => expect(retry.disabled).toBe(false))
    fireEvent.click(retry)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull())
    expect(command).toHaveBeenCalledWith({ kind: 'resend', roomId: group.id, eventId: pendingId })
    expect(command.mock.calls.filter(([input]) => input.kind === 'send')).toHaveLength(1)
    expect(screen.getAllByText(body)).toHaveLength(1)
  })

  it("says a message can't be read on this Mac, and Restore messages opens recovery in Settings", async () => {
    await openChat({
      ...ready,
      roomId: group.id,
      security: { recovery: 'idle', backupAvailable: true },
      messages: [message('$x', { own: false, sender: '@linh:test', decryptionFailed: true, body: '' })]
    })
    expect(screen.getByText("Couldn't load this message.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Restore messages' }))
    const settings = window.document.querySelector<HTMLElement>('[data-matrix-settings]')!
    await waitFor(() => expect(settings.hidden).toBe(false))
    // The link lands on Privacy & security, its own section in the one Settings window.
    expect(settings.querySelector('[data-matrix-settings-pane="privacy"]')?.getAttribute('aria-current')).toBe('page')
    expect(settings.querySelector('[data-matrix-settings-section="privacy"]')).toBeTruthy()
  })

  it.each([undefined, false])(
    'does not offer Restore for an unknown message without a confirmed backup (%s)',
    async backupAvailable => {
      await openChat({
        ...ready,
        roomId: group.id,
        security: { recovery: 'idle', backupAvailable },
        messages: [message('$x', { own: false, sender: '@linh:test', decryptionFailed: true, body: '' })]
      })

      expect(screen.getByText("Couldn't load this message.")).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Restore messages' })).toBeNull()
    }
  )

  it('logs an automatic existing-room refresh failure without raising the window band', async () => {
    const { bridge } = await openChat()
    const diagnostic = vi.fn()
    bridge.windowFailureDiagnostic = diagnostic
    vi.mocked(bridge.connectHermes).mockRejectedValueOnce(
      new Error("Error invoking remote method 'matrix:ui': Error: matrix_agent_unavailable")
    )
    fireEvent.click(screen.getByRole('button', { name: /^Atum$/ }))
    await waitFor(() => expect(bridge.connectHermes).toHaveBeenCalledWith('!assistant:test'))
    await waitFor(() =>
      expect(diagnostic).toHaveBeenCalledWith({
        source: 'connectHermes',
        code: 'matrix_agent_unavailable',
        retryable: true
      })
    )
    expect(screen.queryByText('That didn’t work. Try again.')).toBeNull()
    expect(screen.queryByText('This assistant isn’t available right now. Try again in a moment.')).toBeNull()
  })

  it('never holds the launch for a delayed roster, and suppresses provisional setup notices meanwhile (NF-2)', async () => {
    const cold: MatrixSnapshot = {
      ...ready, assistant: undefined, agents: [], domainEnabled: true,
      assistantSetup: 'failed',
      readiness: { phase: 'blocked', step: 'assistant', code: 'setup_failed', since: 1 },
      agentRoster: { state: 'loading', since: 1 }
    }

    const { emit, view } = fixture(async () => cold)
    await waitFor(() => expect(view.container.querySelector('[data-slot="matrix-startup"]')).toBeNull())
    expect(screen.queryByText('Atum isn’t set up on this Mac yet.')).toBeNull()
    expect(screen.queryByText(/not connected to your current assistant/)).toBeNull()
    expect(screen.queryByText(/Your assistant isn't ready yet/)).toBeNull()
    emit({
      ...cold, agentRoster: { state: 'ready', since: 2 }, assistantSetup: undefined,
      readiness: { phase: 'ready', since: 2 },
      agents: [{ principal: 'root', userId: '@atum:test', name: 'Raymond', isDefault: true,
        ready: true, hermes: 'unavailable', atumModel: true, answering: 'cloud' }]
    })
    await waitFor(() => expect(view.container.querySelector('[data-slot="matrix-startup"]')).toBeNull())
    expect(screen.getByRole('button', { name: /^Raymond$/ })).toBeTruthy()
  })

  it('opens the cloud primary’s existing chat without local custody', async () => {
    const cloud: MatrixSnapshot = {
      ...ready,
      rooms: ready.rooms.map(room =>
        room.id === assistantRoom.id ? { ...room, agentPrincipal: '066233c7-raymond' } : room
      ),
      agents: [
        {
          principal: '066233c7-raymond',
          userId: '@atum:test',
          name: 'Raymond',
          isDefault: true,
          ready: true,
          hermes: 'unavailable',
          atumModel: true,
          answering: 'cloud'
        }
      ]
    }

    const { bridge } = await openChat(cloud)
    vi.mocked(bridge.connectHermes).mockClear()
    vi.mocked(bridge.command).mockClear()
    fireEvent.click(screen.getByRole('button', { name: /^Raymond$/ }))
    await waitFor(() =>
      expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: assistantRoom.id })
    )
    expect(bridge.connectHermes).not.toHaveBeenCalled()
    expect(screen.queryByText('That didn’t work. Try again.')).toBeNull()
  })

  it("opens a new person's first chat on the greeting and inline connector card, with no checklist", async () => {
    const firstRun = { allow: vi.fn(async () => {}), decline: vi.fn(async () => {}), finish: vi.fn(async () => {}) }

    const fresh: MatrixSnapshot = {
      ...ready,
      messages: [],
      ownProfile: { userId: owner.userId, displayName: 'Minh', avatarMxc: null },
      firstRunMarker: 'unseen',
      firstRunWelcome: 'open',
      firstRun: 'offer',
      firstRunOpen: true,
      googleAssistant: { state: 'connect' },
      agents: [
        {
          principal: '00000000-0000-4000-8000-576f18824476',
          userId: '@atum:test',
          name: 'Atum',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ]
    }

    const { bridge, emit } = fixture(async () => fresh)
    bridge.firstRun = firstRun
    bridge.googleConnections = {
      status: vi.fn(async () => ({ status: { sources: [], available: true } })),
      connect: vi.fn(async () => ({ status: null, error: 'cancelled' as const })),
      disconnect: vi.fn(async () => ({ status: { sources: [], available: true } })),
      setSourcePreferences: vi.fn(async () => ({ status: { sources: [], available: true } }))
    }
    bridge.assistants = {
      read: vi.fn<MatrixAssistantCardsBridge['read']>(async () => ({ ok: false, error: 'unavailable' })),
      save: vi.fn<MatrixAssistantCardsBridge['save']>(async () => ({ ok: false, error: 'unavailable' })),
      avatar: vi.fn<MatrixAssistantCardsBridge['avatar']>(async () => ({ ok: false, error: 'unavailable' }))
    }
    emit(greeted(fresh))

    const card = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-matrix-first-run="offer"]')
      expect(found).not.toBeNull()

      return found!
    })

    // The welcome is the assistant's own message, never ready-made copy. Naming is the person's reply in the
    // composer, answered by the assistant itself: no form, no chips.
    expect(card.textContent).toContain('Hi Minh, I’m here.')
    expect(card.textContent).not.toContain('You can rename me anytime')
    expect(card.querySelector('input:not([type="checkbox"]), textarea, form')).toBeNull()
    expect(within(card).queryByRole('button', { name: 'Na' })).toBeNull()
    expect(within(card).queryByRole('button', { name: 'Save name' })).toBeNull()
    expect(card.textContent).not.toContain('What would you like to call me?')
    expect(window.document.querySelector('[data-matrix-greeting]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Plan a trip' })).toBeNull()

    // There is no checklist and no multi-step ask: minute one is Connect Google · Not now (owner decision B2).
    expect(card.querySelector('[data-matrix-first-run-checklist]')).toBeNull()
    expect(card.querySelector('[data-checklist-row]')).toBeNull()
    expect(card.querySelectorAll('[data-atum-first-run-connections]')).toHaveLength(1)
    expect(await within(card).findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Not now' })).toBeTruthy()
    expect(within(card).queryByRole('button', { name: /Sure|Choose what to connect/u })).toBeNull()
    expect(card.querySelector('[data-atum-ask="folders"], [data-atum-ask="messages"], [data-atum-first-run-row="mac-reach"]')).toBeNull()
    expect(card.textContent).not.toContain('If Google warns you')
    expect(bridge.assistants.read).not.toHaveBeenCalled()
    expect(bridge.assistants.save).not.toHaveBeenCalled()
    expect(bridge.enrollHermes).not.toHaveBeenCalled()
    expect(firstRun.allow).not.toHaveBeenCalled()

    // Answered (anywhere): the ordinary greeting and starters come back for new chats, without the invitation.
    emit({
      ...fresh,
      firstRun: undefined,
      firstRunOpen: undefined,
      firstRunMarker: 'answered',
      firstRunWelcome: 'done'
    })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-greeting]')).not.toBeNull())
    expect(window.document.body.textContent).not.toContain('You can rename me anytime')
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  describe('a new account whose primary assistant answers in the cloud', () => {
    // The folder review is this Mac's, so main sets no `firstRun` for a cloud-placed primary; the
    // welcome is the account's, so `firstRunOpen` is set all the same.
    const cloudFresh: MatrixSnapshot = {
      ...ready,
      messages: [],
      ownProfile: { userId: owner.userId, displayName: 'Minh', avatarMxc: null },
      firstRunMarker: 'unseen',
      firstRunWelcome: 'open',
      firstRunOpen: true,
      googleAssistant: { state: 'connect' },
      agents: [
        {
          principal: '00000000-0000-4000-8000-576f18824476',
          userId: '@atum:test',
          name: 'Atum Bot',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ]
    }

    const welcome = () => window.document.querySelector<HTMLElement>('[data-matrix-first-run="open"]')
    const skipped = () => window.document.querySelector<HTMLElement>('[data-matrix-first-run="skipped"]')
    const nudge = () => window.document.querySelector('[data-matrix-google-nudge]')

    const google: MatrixGoogleConnectionBridge = {
      status: vi.fn(async () => ({ status: { sources: [], available: true } })),
      connect: vi.fn(async () => ({ status: null, error: 'cancelled' as const })),
      disconnect: vi.fn(async () => ({ status: { sources: [], available: true } })),
      setSourcePreferences: vi.fn(async () => ({ status: { sources: [], available: true } }))
    }

    it.each(['notice', 'progress'] as const)('keeps the welcome through a startup %s before or after its seed', async kind => {
      const { bridge, emit } = fixture(async () => cloudFresh)
      const seed = 'io.atum.first-run.greeting/1 en Minh'
      const startup = message('$startup', {
        own: false,
        sender: '@atum:test',
        body: 'Starting up.',
        ...(kind === 'notice' ? { notice: true } : {
          progress: { profile: 'atum.agent-turns/1.3', scope: 'owner_private', kind: 'interim', phase: 'working', revision: 1 }
        })
      })
      const active = {
        ...cloudFresh,
        rooms: cloudFresh.rooms.map(room => room.id === cloudFresh.roomId ? { ...room, dialogue: 'started' as const } : room)
      }
      emit(kind === 'notice' ? { ...active, messages: [startup] } : cloudFresh)
      const card = await waitFor(() => {
        expect(welcome()).not.toBeNull()
        return welcome()!
      })
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))
      await waitFor(() => expect(seedSends(bridge, seed)).toHaveLength(1))

      const pending = { ...active, messages: [message('$seed', { body: seed }), startup] }
      emit(pending)
      await waitFor(() => expect(card.querySelector('[data-matrix-first-run-greeting="pending"]')).not.toBeNull())
      expect(welcome()).toBe(card)

      emit({
        ...pending,
        messages: [...pending.messages, message('$welcome', { own: false, sender: '@atum:test', body: 'Welcome, Minh.' })]
      })
      expect(await within(card).findByText('Welcome, Minh.')).toBeTruthy()
      expect(welcome()).toBe(card)
      expect(within(card).getByRole('button', { name: 'Connect Google' })).toBeTruthy()
      expect(seedSends(bridge, seed)).toHaveLength(1)
    })

    it('sends the welcome to the primary cloud room without a local assistant session', async () => {
      const fresh: MatrixSnapshot = {
        ...cloudFresh, assistant: undefined,
        rooms: cloudFresh.rooms.map(room => room.id === cloudFresh.roomId ? { ...room, agentPrincipal: cloudFresh.agents![0]!.principal } : room),
        agents: cloudFresh.agents!.map(agent => ({ ...agent, answering: 'cloud' }))
      }
      const { bridge, emit } = fixture(async () => fresh)
      emit(fresh)
      await waitFor(() => expect(bridge.command).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'send', roomId: fresh.roomId, body: 'io.atum.first-run.greeting/1 en Minh'
      })))
      expect(bridge.sendTurn).not.toHaveBeenCalled()
    })

    it('waits for the managed welcome room on launch even when the fallback was remembered', async () => {
      const agent = { ...cloudFresh.agents![0]!, answering: 'cloud' as const, managedSignupRoomId: null }
      const fallback = {
        ...cloudFresh.rooms.find(room => room.id === cloudFresh.roomId)!,
        agentPrincipal: agent.principal
      }
      const pending: MatrixSnapshot = {
        ...cloudFresh, assistant: undefined, rooms: [fallback], roomId: null, destination: null, agents: [agent]
      }
      $matrixLastChatByAccount.set({ [owner.userId]: fallback.id })
      const { bridge, emit } = fixture(async () => pending)
      emit(pending)
      await screen.findByRole('navigation', { name: 'Main navigation' })
      expect(window.document.querySelector('[data-matrix-first-run-panel]')).not.toBeNull()
      expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'select' }))

      const managed = {
        ...fallback, id: '!managed:test', roomType: undefined,
        encrypted: false, plainAgent: true, managedSignupRoom: true as const
      }
      const joined: MatrixSnapshot = {
        ...pending, rooms: [fallback, managed], agents: [{ ...agent, managedSignupRoomId: managed.id }]
      }
      emit(joined)
      await waitFor(() => expect(bridge.command).toHaveBeenCalledWith({ kind: 'select', roomId: managed.id }))
      emit({ ...joined, roomId: managed.id })
      await waitFor(() => expect(bridge.command).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'send', roomId: managed.id, body: 'io.atum.first-run.greeting/1 en Minh'
      })))
      expect(vi.mocked(bridge.command).mock.calls.filter(([command]) => command.kind === 'select'))
        .toEqual([[{ kind: 'select', roomId: managed.id }]])
      expect(bridge.command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'create' }))
    })

    it('sends the managed welcome only to the platform room when a fallback chat already exists', async () => {
      const agent = { ...cloudFresh.agents![0]!, answering: 'cloud' as const, managedSignupRoomId: null }
      const fallback = {
        ...cloudFresh.rooms.find(room => room.id === cloudFresh.roomId)!,
        agentPrincipal: agent.principal
      }
      const pending: MatrixSnapshot = {
        ...cloudFresh, assistant: undefined, rooms: [fallback], roomId: fallback.id, agents: [agent]
      }
      const { bridge, emit } = fixture(async () => pending)
      const seed = 'io.atum.first-run.greeting/1 en Minh'
      emit(pending)
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))
      await screen.findByRole('textbox', { name: 'Message Atum Bot' })
      expect(seedSends(bridge, seed)).toHaveLength(0)

      const managed = {
        ...fallback, id: '!managed:test', roomType: undefined,
        encrypted: false, plainAgent: true, managedSignupRoom: true as const
      }
      const joined = { ...pending, rooms: [fallback, managed], agents: [{ ...agent, managedSignupRoomId: managed.id }] }
      emit(joined)
      expect(bridge.command).not.toHaveBeenCalledWith({ kind: 'select', roomId: managed.id })
      expect(seedSends(bridge, seed)).toHaveLength(0)

      emit({ ...joined, roomId: managed.id })
      await waitFor(() => expect(bridge.command).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'send', roomId: managed.id, body: seed })
      ))
      expect(seedSends(bridge, seed)).toHaveLength(1)
      expect(bridge.sendTurn).not.toHaveBeenCalled()
    })

    it('opens its first chat on the same welcome and Atum asks card', async () => {
      const firstRun = { allow: vi.fn(async () => {}), decline: vi.fn(async () => {}), finish: vi.fn(async () => {}) }
      const { bridge, emit } = fixture(async () => cloudFresh)
      bridge.firstRun = firstRun
      bridge.googleConnections = google
      emit(greeted(cloudFresh))

      const card = await waitFor(() => {
        expect(welcome()).not.toBeNull()

        return welcome()!
      })

      expect(card.textContent).toContain('Hi Minh, I’m here.')
      expect(window.document.querySelector('[data-matrix-greeting]')).toBeNull()
      expect(card.querySelector('[data-matrix-first-run-checklist]')).toBeNull()
      expect(card.querySelector('[data-checklist-row]')).toBeNull()
      expect(await within(card).findByRole('button', { name: 'Connect Google' })).toBeTruthy()
      expect(nudge()).toBeNull()

      // Team spaces need no prompt, so Atum connected them before asking. Not now asks nothing more and learning starts on
      // what is connected (an older bridge's allow), rather than being declined.
      await waitFor(() => expect(bridge.agentSources!.set).toHaveBeenCalledExactlyOnceWith('team_spaces', true))
      fireEvent.click(within(card).getByRole('button', { name: 'Not now' }))
      await waitFor(() => expect(firstRun.allow).toHaveBeenCalledOnce())
      expect(within(card).queryByRole('button', { name: 'Not now' })).toBeNull()
      expect(within(card).getByRole('button', { name: /Manage in Settings/u })).toBeTruthy()
      expect(firstRun.decline).not.toHaveBeenCalled()

      emit({ ...greeted(cloudFresh), firstRunOpen: undefined, firstRunMarker: 'answered', firstRunWelcome: 'dismissed' })
      await waitFor(() => expect(welcome()).toBeNull())
      // Skipped: the welcome stays in the chat with the same list under it; there is no separate Google chip any more.
      expect(await screen.findByText('Hi Minh, I’m here. Connect what you’d like me to learn from.')).toBeTruthy()
      expect(window.document.querySelectorAll('[data-atum-first-run-connections]')).toHaveLength(1)
      expect(skipped()).toBeNull()
      expect(nudge()).toBeNull()
    })

    const seedSends = (bridge: MatrixUiBridge, seed: string) => [
      ...vi.mocked(bridge.sendTurn).mock.calls.filter(call => call[1] === seed),
      ...vi.mocked(bridge.command).mock.calls.filter(call => (call[0] as { body?: string }).body === seed)
    ]

    it('asks for the welcome in the language the first sign-in carried', async () => {
      window.localStorage.setItem('io.atum.desktop.language.first', 'vi')
      const { bridge, emit } = fixture(async () => cloudFresh)
      bridge.googleConnections = google
      emit(cloudFresh)
      await waitFor(() => expect(welcome()).not.toBeNull())
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))
      await waitFor(() => expect(seedSends(bridge, 'io.atum.first-run.greeting/1 vi Minh')).toHaveLength(1))
      expect(seedSends(bridge, 'io.atum.first-run.greeting/1 en Minh')).toHaveLength(0)
    })

    it('treats a failed first welcome request as sent: one retry, then the quiet line, never an endless bubble', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const seed = 'io.atum.first-run.greeting/1 en Minh'
      const command = vi.fn(async (input: unknown) => {
        if ((input as { body?: string }).body === seed) {
          throw new Error('matrix_send_failed')
        }

        return null
      })
      const { bridge, emit } = fixture(async () => cloudFresh, 'en', undefined, command)
      bridge.googleConnections = google
      // Whichever route the room uses (the local turn, or the Matrix send), the request fails.
      vi.mocked(bridge.sendTurn).mockImplementation(async (_roomId, body) => {
        if (body === seed) {
          throw new Error('matrix_send_failed')
        }

        return { turnId: '00000000-0000-4000-8000-11e594f48195' }
      })
      emit(cloudFresh)
      await waitFor(() => expect(welcome()).not.toBeNull())
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))
      await waitFor(() => expect(seedSends(bridge, seed)).toHaveLength(1))
      // The send failed: the typing bubble now counts its wait like a request that went out.
      await waitFor(() => expect($firstRunGreetingFailed.get().has(cloudFresh.roomId!)).toBe(true))
      expect(window.document.querySelector('[data-matrix-first-run-greeting="pending"]')).not.toBeNull()

      await act(async () => vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
      await waitFor(() => expect(window.document.querySelector('[data-matrix-first-run-greeting="retrying"]')).not.toBeNull())
      expect(seedSends(bridge, seed)).toHaveLength(2)

      await act(async () => vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
      await waitFor(() => expect(window.document.querySelector('[data-matrix-first-run-greeting="quiet"]')).not.toBeNull())
      expect(window.document.querySelector('[data-matrix-first-run-greeting="pending"]')).toBeNull()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    })

    it('arms the greeting retry and quiet timers reactively after sending without waiting for a new snapshot', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const seed = 'io.atum.first-run.greeting/1 en Minh'
      const command = vi.fn(async (input: unknown) => {
        if ((input as { body?: string }).body === seed) {
          return new Promise(() => {})
        }

        return null
      })
      const { bridge, emit } = fixture(async () => cloudFresh, 'en', undefined, command)
      bridge.googleConnections = google
      vi.mocked(bridge.sendTurn).mockImplementation(async (_roomId, body) => {
        if (body === seed) {
          return new Promise(() => {})
        }

        return { turnId: '00000000-0000-4000-8000-11e594f481a5' }
      })
      emit(cloudFresh)
      await waitFor(() => expect(welcome()).not.toBeNull())
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))
      await waitFor(() => expect(seedSends(bridge, seed)).toHaveLength(1))
      expect($firstRunGreetingSent.get().has(cloudFresh.roomId!)).toBe(true)

      await act(async () => vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
      await waitFor(() => expect(window.document.querySelector('[data-matrix-first-run-greeting="retrying"]')).not.toBeNull())
      expect(seedSends(bridge, seed)).toHaveLength(2)

      await act(async () => vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
      await waitFor(() => expect(window.document.querySelector('[data-matrix-first-run-greeting="quiet"]')).not.toBeNull())
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    })

    it('keeps check-ins intro off the first-run welcome ask until onboarding settles', async () => {
      const intro = matrixCheckInsCopy.en.intro('8:00 AM')
      const checkIns = {
        settings: defaultMatrixCheckInSettings(),
        feedback: { muted: [], snoozed: [], ackAt: 0 },
        ledger: emptyMatrixCheckInLedger(),
        writable: true
      }
      const initial = greeted({ ...cloudFresh, checkIns })
      let emitSnapshot!: (snapshot: MatrixSnapshot) => void
      const firstRun = {
        allow: vi.fn(async () => {}),
        decline: vi.fn(async () => {
          emitSnapshot({ ...initial, firstRunOpen: undefined, firstRunMarker: 'answered', firstRunWelcome: 'dismissed' })
        }),
        finish: vi.fn(async () => {})
      }
      const agentSources = {
        read: vi.fn(async () => ({
          gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
          macs: [],
          sources: [
            { kind: 'mac.files' as const, optOutGate: 'folders' as const, grantable: true, status: 'not_connected' as const, availability: 'unavailable' as const },
            { kind: 'google.mail' as const, optOutGate: 'google' as const, grantable: true, status: 'not_connected' as const, availability: 'not_configured' as const }
          ]
        })),
        set: vi.fn()
      }
      const { bridge, emit } = fixture(async () => initial, 'en', undefined, undefined, undefined, undefined, agentSources)
      emitSnapshot = emit
      bridge.firstRun = firstRun
      bridge.googleConnections = google
      emit(initial)

      const card = await waitFor(() => {
        expect(welcome()).not.toBeNull()
        return welcome()!
      })
      expect(await within(card).findByRole('button', { name: 'Connect Google' })).toBeTruthy()
      expect(screen.queryByText(intro)).toBeNull()

      fireEvent.click(within(card).getByRole('button', { name: 'Not now' }))
      await waitFor(() => expect(firstRun.decline).toHaveBeenCalledOnce())
      await waitFor(() => expect(welcome()).toBeNull())
      expect(await screen.findByText(intro)).toBeTruthy()
    })

    it('keeps minute-one presentation and welcome retry after Google Not now while the welcome is still pending', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const seed = 'io.atum.first-run.greeting/1 en Minh'
      let emitSnapshot!: (snapshot: MatrixSnapshot) => void
      const syncedSeedSnapshot: MatrixSnapshot = {
        ...cloudFresh,
        rooms: cloudFresh.rooms.map(room => room.id === cloudFresh.roomId ? { ...room, dialogue: 'started' as const } : room),
        messages: [message('$seed', { body: seed })],
        typing: ['@atum:test']
      }
      const firstRun = {
        allow: vi.fn(async () => {}),
        decline: vi.fn(async () => {
          emitSnapshot({ ...syncedSeedSnapshot, firstRunOpen: undefined, firstRunMarker: 'answered', firstRunWelcome: 'dismissed' })
        }),
        finish: vi.fn(async () => {})
      }
      const agentSources = {
        read: vi.fn(async () => ({
          gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
          macs: [],
          sources: [
            { kind: 'mac.files' as const, optOutGate: 'folders' as const, grantable: true, status: 'not_connected' as const, availability: 'unavailable' as const },
            { kind: 'mac.messages' as const, optOutGate: 'messages' as const, grantable: true, status: 'not_connected' as const, availability: 'unavailable' as const },
            { kind: 'google.mail' as const, optOutGate: 'google' as const, grantable: true, status: 'not_connected' as const, availability: 'not_configured' as const }
          ]
        })),
        set: vi.fn()
      }
      const { bridge, emit } = fixture(async () => cloudFresh, 'en', undefined, undefined, undefined, undefined, agentSources)
      emitSnapshot = emit
      bridge.firstRun = firstRun
      bridge.googleConnections = google
      emit(cloudFresh)

      const card = await waitFor(() => {
        expect(welcome()).not.toBeNull()
        return welcome()!
      })
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))
      await waitFor(() => expect(seedSends(bridge, seed)).toHaveLength(1))
      emit(syncedSeedSnapshot)
      expect(await within(card).findByRole('button', { name: 'Connect Google' })).toBeTruthy()

      fireEvent.click(within(card).getByRole('button', { name: 'Not now' }))
      await waitFor(() => expect(firstRun.decline).toHaveBeenCalledOnce())
      await waitFor(() => expect(skipped()).not.toBeNull())

      const settledCard = skipped()!
      expect(settledCard).toBe(card)
      expect(settledCard.querySelector('[data-atum-first-run-connections="ask"]')).not.toBeNull()
      expect(settledCard.querySelector('[data-atum-ask="folders"], [data-atum-ask="messages"], [data-atum-first-run-row="mac-reach"]')).toBeNull()
      expect(within(settledCard).queryByRole('button', { name: 'Connect Google' })).toBeNull()
      expect(within(settledCard).getByRole('button', { name: /Manage in Settings/u })).toBeTruthy()

      await act(async () => { await vi.advanceTimersByTimeAsync(FIRST_RUN_GREETING_RETRY_MS) })
      await waitFor(() => expect(seedSends(bridge, seed)).toHaveLength(2))
      expect(settledCard.querySelector('[data-matrix-first-run-greeting="retrying"]')).not.toBeNull()

      await act(async () => { await vi.advanceTimersByTimeAsync(FIRST_RUN_GREETING_RETRY_MS) })
      await waitFor(() => expect(settledCard.querySelector('[data-matrix-first-run-greeting="quiet"]')).not.toBeNull())
      expect(within(settledCard).getByRole('button', { name: 'Try again' })).toBeTruthy()
    })

    it('never mounts a pending welcome or retries a greeting on a returning dismissed chat with a saved greeting marker', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const seed = 'io.atum.first-run.greeting/1 en Minh'
      window.localStorage.setItem(`atum.first-run-greeting.v1:${cloudFresh.roomId}`, '1')
      const returningDismissed: MatrixSnapshot = {
        ...cloudFresh,
        firstRunOpen: undefined,
        firstRunMarker: 'answered',
        firstRunWelcome: 'dismissed',
        rooms: cloudFresh.rooms.map(room => room.id === cloudFresh.roomId ? { ...room, dialogue: 'started' as const } : room),
        messages: []
      }
      const { bridge, emit } = fixture(async () => returningDismissed)
      bridge.googleConnections = google
      emit(returningDismissed)

      await act(async () => { await vi.advanceTimersByTimeAsync(FIRST_RUN_GREETING_RETRY_MS * 2) })
      expect(welcome()).toBeNull()
      expect(skipped()).toBeNull()
      expect(window.document.querySelector('[data-matrix-first-run-greeting="pending"]')).toBeNull()
      expect(seedSends(bridge, seed)).toHaveLength(0)
    })

    it('preserves the Atum Free Google warning, the Connected summary and the notice hold across card-to-transcript handoff', async () => {
      const intro = matrixCheckInsCopy.en.intro('8:00 AM')
      const checkIns = {
        settings: defaultMatrixCheckInSettings(),
        feedback: { muted: [], snoozed: [], ackAt: 0 },
        ledger: emptyMatrixCheckInLedger(),
        writable: true
      }
      const freeAgent = {
        ...cloudFresh.agents![0]!,
        modelDestinations: {
          recommended: 'nguyet-thuc' as const,
          choices: [
            {
              id: 'cloud',
              kind: 'cloud' as const,
              current: 'nguyet-thuc' as const,
              recommended: true,
              models: ['nguyet-thuc' as const],
              unavailable: [],
              external: {
                source: 'openrouter_free' as const,
                providerLabel: 'Atum Free',
                model: 'openrouter/free',
                modelLabel: 'Atum Free',
                effort: 'medium' as const
              }
            }
          ]
        }
      }
      const initial = greeted({ ...cloudFresh, agents: [freeAgent], checkIns })
      let sourceView = {
        gates: { google: false, folders: false, messages: false, browser: false, location: true, team_spaces: false },
        macs: [],
        notice: { sources: ['messages' as const] },
        sources: [
          { kind: 'mac.location', optOutGate: 'location', grantable: true, status: 'ready' as const, availability: 'available' as const },
          { kind: 'mac.files', optOutGate: 'folders', grantable: true, status: 'not_connected' as const, availability: 'unavailable' as const },
          { kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected' as const, availability: 'not_configured' as const }
        ]
      }
      let emitSnapshot!: (snapshot: MatrixSnapshot) => void
      const start = vi.fn(async () => {
        emitSnapshot({ ...initial, firstRunOpen: undefined, firstRunMarker: 'answered', firstRunWelcome: 'done' })
      })
      const { bridge, emit } = fixture(async () => initial)
      emitSnapshot = emit
      bridge.firstRun = { start, allow: vi.fn(async () => {}), decline: vi.fn(async () => {}), finish: vi.fn(async () => {}) }
      let googleReady = false
      const readyStatus = { status: { available: true, accountState: 'ready' as const, sources: [] } }
      bridge.googleConnections = {
        ...google,
        status: vi.fn(async () => (googleReady ? readyStatus : { status: { sources: [], available: true } })),
        connect: vi.fn(async () => {
          googleReady = true
          return readyStatus
        })
      }
      bridge.agentSources = {
        read: vi.fn(async () => sourceView),
        set: vi.fn(async (gate: keyof typeof sourceView.gates, enabled: boolean) => {
          sourceView = { ...sourceView, gates: { ...sourceView.gates, [gate]: enabled } }
          return sourceView
        })
      }

      emit(initial)
      const card = await waitFor(() => {
        expect(welcome()).not.toBeNull()
        return welcome()!
      })
      expect(screen.queryByText(intro)).toBeNull()
      expect(window.document.querySelector('[data-matrix-mac-sources-notice]')).toBeNull()

      // Minute one: the Atum Free warning sits with Connect Google, and the other notices wait for the row's answer.
      expect(await within(card).findByRole('button', { name: 'Connect Google' })).toBeTruthy()
      expect(card.querySelector('[data-matrix-google-free-warning]')).not.toBeNull()
      fireEvent.click(within(card).getByRole('button', { name: 'Connect Google' }))

      // Google connecting admits first learning, which closes the welcome card; the row moves into the transcript, answered.
      await waitFor(() => expect(start).toHaveBeenCalledOnce())
      await waitFor(() => expect(welcome()).toBeNull())
      await waitFor(() =>
        expect(window.document.querySelector('[data-atum-first-run-ask]')?.getAttribute('data-atum-first-run-ask')).toBe('done')
      )
      expect(window.document.querySelector('[data-atum-first-run-summary]')?.textContent).toBe('Google · Connected')
      // Once the row is answered, both the Check-ins intro and the Mac sources notice may appear.
      expect(await screen.findByText(intro)).toBeTruthy()
      await waitFor(() =>
        expect(window.document.querySelector('[data-matrix-mac-sources-notice]')?.textContent).toContain('Messages')
      )
    })

    it('keeps check-ins and Mac sources notices visible for a returning account with historical Connections rows', async () => {
      const intro = matrixCheckInsCopy.en.intro('8:00 AM')
      const checkIns = {
        settings: defaultMatrixCheckInSettings(),
        feedback: { muted: [], snoozed: [], ackAt: 0 },
        ledger: emptyMatrixCheckInLedger(),
        writable: true
      }
      const returned = {
        ...greeted(cloudFresh),
        checkIns,
        firstRunOpen: undefined,
        firstRunMarker: 'answered' as const,
        firstRunWelcome: 'done' as const,
        messages: [
          ...greeted(cloudFresh).messages,
          message('$owner-turn', { body: 'Hello again', timestamp: 3 })
        ]
      }
      const agentSources = {
        read: vi.fn(async () => ({
          gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: true },
          macs: [],
          notice: { sources: ['messages' as const] },
          sources: [{ kind: 'mac.files' as const, optOutGate: 'folders' as const, grantable: true, status: 'not_connected' as const, availability: 'unavailable' as const }]
        })),
        set: vi.fn()
      }
      const { bridge, emit } = fixture(async () => returned, 'en', undefined, undefined, undefined, undefined, agentSources)
      bridge.googleConnections = google
      emit(returned)

      expect(await screen.findByText(intro)).toBeTruthy()
      await waitFor(() =>
        expect(window.document.querySelector('[data-matrix-mac-sources-notice]')?.textContent).toContain('Messages')
      )
      expect(window.document.querySelector('[data-atum-first-run-connections]')).not.toBeNull()
    })

    it('sends the hidden greeting intent once, never shows it, and shows the generated welcome above Connections', async () => {
      const { bridge, emit } = fixture(async () => cloudFresh)
      bridge.googleConnections = google
      emit(cloudFresh)
      await waitFor(() => expect(welcome()).not.toBeNull())
      // The launch pick settles (here: nothing to adopt), so the intent goes at once.
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))

      const seed = 'io.atum.first-run.greeting/1 en Minh'

      const sentSeeds = () => [
        ...vi.mocked(bridge.sendTurn).mock.calls.filter(call => call[1] === seed),
        ...vi.mocked(bridge.command).mock.calls.filter(call => (call[0] as { body?: string }).body === seed)
      ]

      await waitFor(() => expect(sentSeeds()).toHaveLength(1))

      // The seed is in the room now, and the assistant is writing: the welcome stays, with a quiet typing bubble.
      const seeded: MatrixSnapshot = {
        ...cloudFresh,
        messages: [message('$seed', { body: seed })],
        rooms: cloudFresh.rooms.map(room => (room.id === cloudFresh.roomId ? { ...room, dialogue: 'started' as const } : room))
      }

      emit(seeded)
      await waitFor(() => expect(window.document.querySelector('[data-matrix-first-run-greeting="pending"]')).not.toBeNull())
      expect(window.document.body.textContent).not.toContain('io.atum.first-run.greeting')

      // Its own welcome arrives: shown in the card, above the Connections block; the seed still never shows.
      emit({
        ...seeded,
        messages: [
          message('$seed', { body: seed }),
          message('$welcome', { own: false, sender: '@atum:test', body: 'Hi Minh. We’re starting on GPT-6 Luna.', timestamp: 2 })
        ]
      })

      const greeting = await waitFor(() => {
        const found = window.document.querySelector<HTMLElement>('[data-matrix-first-run-greeting="generated"]')
        expect(found).not.toBeNull()

        return found!
      })

      expect(greeting.textContent).toContain('We’re starting on GPT-6 Luna.')
      const connections = window.document.querySelector('[data-atum-first-run-connections]')!
      expect(greeting.compareDocumentPosition(connections) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(window.document.body.textContent).not.toContain('io.atum.first-run.greeting')
      expect(welcome()?.textContent).not.toContain('You can rename me anytime')

      // Later snapshots never send it again.
      emit({ ...cloudFresh })
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(sentSeeds()).toHaveLength(1)
    })

    it('uses the account language for the greeting even when the desktop UI is English', async () => {
      const fresh: MatrixSnapshot = { ...cloudFresh, ownerLanguage: 'vi' }
      const { bridge, emit } = fixture(async () => fresh, 'en')
      bridge.googleConnections = google
      emit(fresh)
      await waitFor(() => expect(welcome()).not.toBeNull())
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))

      const seed = 'io.atum.first-run.greeting/1 vi Minh'
      await waitFor(() => expect([
        ...vi.mocked(bridge.sendTurn).mock.calls.filter(call => call[1] === seed),
        ...vi.mocked(bridge.command).mock.calls.filter(call => (call[0] as { body?: string }).body === seed)
      ]).toHaveLength(1))
    })

    it('lets the greeting give way to the conversation after the person replies', async () => {
      const firstRun = { allow: vi.fn(async () => {}), decline: vi.fn(async () => {}), finish: vi.fn(async () => {}) }
      const { bridge, emit } = fixture(async () => cloudFresh)
      bridge.firstRun = firstRun
      bridge.googleConnections = google
      emit(cloudFresh)
      await waitFor(() => expect(welcome()).not.toBeNull())

      // The person replies with a name and the assistant answers: the chat now has messages.
      const exchanged: MatrixSnapshot = {
        ...cloudFresh,
        messages: [
          message('$name', { body: 'Bông' }),
          message('$done', { own: false, sender: '@atum:test', body: 'Done. I’m Bông now.', timestamp: 2 })
        ],
        agents: [{ ...cloudFresh.agents![0]!, name: 'Bông' }]
      }

      emit(exchanged)
      expect(await screen.findByText('Done. I’m Bông now.')).toBeTruthy()
      await waitFor(() => expect(welcome()).toBeNull())
      expect(screen.queryByText(/You can rename me anytime/)).toBeNull()
      expect(firstRun.decline).not.toHaveBeenCalled()
      expect(firstRun.finish).not.toHaveBeenCalled()
      expect(nudge()).toBeNull()
    })
  })

  describe('the welcome follows the account’s record, not the window', () => {
    const cloudAccount: MatrixSnapshot = {
      ...ready,
      messages: [],
      ownProfile: { userId: owner.userId, displayName: 'Minh', avatarMxc: null },
      firstRunMarker: 'unseen',
      firstRunWelcome: 'open',
      firstRunOpen: true,
      googleAssistant: { state: 'connect' },
      agents: [
        {
          principal: '00000000-0000-4000-8000-576f18824476',
          userId: '@atum:test',
          name: 'Atum Bot',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ]
    }

    const exchanged: MatrixSnapshot = {
      ...cloudAccount,
      messages: [
        message('$name', { body: 'Bông' }),
        message('$done', { own: false, sender: '@atum:test', body: 'Done. I’m Bông now.', timestamp: 2 })
      ],
      agents: [{ ...cloudAccount.agents![0]!, name: 'Bông' }]
    }

    const welcome = () => window.document.querySelector<HTMLElement>('[data-matrix-first-run="open"]')

    const google: MatrixGoogleConnectionBridge = {
      status: vi.fn(async () => ({ status: { sources: [], available: true } })),
      connect: vi.fn(async () => ({ status: null, error: 'cancelled' as const })),
      disconnect: vi.fn(async () => ({ status: { sources: [], available: true } })),
      setSourcePreferences: vi.fn(async () => ({ status: { sources: [], available: true } }))
    }

    const open = (snapshot: MatrixSnapshot) => {
      const view = fixture(async () => snapshot)
      view.bridge.firstRun = {
        allow: vi.fn(async () => {}),
        decline: vi.fn(async () => {}),
        finish: vi.fn(async () => {})
      }
      view.bridge.googleConnections = google
      view.emit(snapshot)

      return view
    }

    it('shows an existing account no welcome above its history: no folder answer is not a new account', async () => {
      // A cloud-first account from before the welcome existed: a week of chat with its assistant and no
      // folder answer, so its marker is "unseen". Main evaluated it once and wrote its record `done`.
      const history: MatrixSnapshot = { ...exchanged, firstRunWelcome: 'done', firstRunOpen: undefined }

      open(history)
      expect(await screen.findByText('Done. I’m Bông now.')).toBeTruthy()
      expect(window.document.querySelector('[data-matrix-first-run]')).toBeNull()
      expect(screen.queryByRole('heading', { name: 'Let me help with more' })).toBeNull()
      expect(window.document.body.textContent).not.toContain('You can rename me anytime')
    })

    it('shows nothing before the account has been evaluated, even with history, and never invents a welcome', async () => {
      for (const evaluating of [{ firstRunWelcome: 'unseen' as const }, { firstRunWelcome: 'unknown' as const }, {}]) {
        const unevaluated: MatrixSnapshot = { ...exchanged, firstRunOpen: undefined, ...evaluating }
        const { emit } = open(unevaluated)

        expect(await screen.findByText('Done. I’m Bông now.')).toBeTruthy()
        expect(window.document.querySelector('[data-matrix-first-run]')).toBeNull()
        emit({ ...unevaluated, rooms: [] })
        cleanup()
      }
    })

    it('opens the greeting for a new account and never pins it above real dialogue', async () => {
      const first = open(cloudAccount)
      await waitFor(() => expect(welcome()).not.toBeNull())
      expect(window.document.querySelector('[data-matrix-greeting]')).toBeNull()

      // The first exchange is the conversation now; no setup surface is pinned above it.
      first.emit(exchanged)
      expect(await screen.findByText('Done. I’m Bông now.')).toBeTruthy()
      await waitFor(() => expect(welcome()).toBeNull())
      cleanup()

      // A reload: a fresh window over the same synced account, with the history already there.
      open(exchanged)
      expect(await screen.findByText('Done. I’m Bông now.')).toBeTruthy()
      expect(welcome()).toBeNull()
    })

    it('Not now records the legacy dismissal on an older bridge when nothing could connect by itself', async () => {
      const { bridge } = open(greeted(cloudAccount))
      // Nothing promptless here: the team spaces switch is refused, so nothing is connected when Not now comes.
      vi.mocked(bridge.agentSources!.set).mockRejectedValue(new Error('refused'))
      await waitFor(() => expect(within(welcome()!).getByRole('button', { name: 'Not now' })).toBeTruthy())

      fireEvent.click(within(welcome()!).getByRole('button', { name: 'Not now' }))
      await waitFor(() => expect(bridge.firstRun!.decline).toHaveBeenCalledOnce())
      await waitFor(() => expect(within(welcome()!).queryByRole('button', { name: 'Not now' })).toBeNull())
      expect(bridge.firstRun!.finish).not.toHaveBeenCalled()
      expect(bridge.firstRun!.allow).not.toHaveBeenCalled()
    })

    it('answers the minute-one row when Google becomes connected elsewhere', async () => {
      const { emit } = open(greeted(cloudAccount))
      expect(await within(await waitFor(() => welcome()!)).findByRole('button', { name: 'Connect Google' })).toBeTruthy()

      emit({
        ...greeted(cloudAccount),
        googleAssistant: {
          state: 'ready',
          services: { gmail: true, send: true, calendar: true, drive: true }
        }
      })
      await waitFor(() => expect(welcome()!.querySelector('[data-atum-first-run-ask]')?.getAttribute('data-atum-first-run-ask')).toBe('done'))
      expect(within(welcome()!).queryByRole('button', { name: 'Connect Google' })).toBeNull()
    })
  })

  it('uses the same minimal minute-one row when the first run answers on this Mac: Google only, never Full Disk Access', async () => {
    const firstRun = { allow: vi.fn(async () => {}), decline: vi.fn(async () => {}), finish: vi.fn(async () => {}) }

    const fresh: MatrixSnapshot = {
      ...ready,
      ownProfile: { userId: owner.userId, displayName: 'Minh', avatarMxc: null },
      firstRunMarker: 'unseen',
      firstRunWelcome: 'open',
      firstRun: 'offer',
      firstRunOpen: true,
      googleAssistant: { state: 'connect' },
      messages: [],
      agents: [
        {
          principal: 'default',
          userId: '@atum:test',
          name: 'Bông',
          isDefault: true,
          ready: true,
          hermes: 'ready',
          atumModel: true
        }
      ]
    }

    const { bridge, emit } = fixture(async () => fresh)
    bridge.firstRun = firstRun
    bridge.googleConnections = {
      status: vi.fn(async () => ({ status: { sources: [], available: true } })),
      connect: vi.fn(async () => ({ status: null, error: 'cancelled' as const })),
      disconnect: vi.fn(async () => ({ status: { sources: [], available: true } })),
      setSourcePreferences: vi.fn(async () => ({ status: { sources: [], available: true } }))
    }
    emit(greeted(fresh, 'Hi Minh, I’m Bông.'))

    const card = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-matrix-first-run="offer"]')
      expect(found).not.toBeNull()

      return found!
    })

    expect(card.querySelector('[data-matrix-first-run-checklist]')).toBeNull()
    expect(card.querySelector('[data-checklist-row]')).toBeNull()
    expect(await within(card).findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    expect(card.querySelector('[data-atum-ask="messages"], [data-atum-ask="folders"]')).toBeNull()
    expect(card.textContent).not.toMatch(/Full Disk Access/u)
    expect(bridge.enrollHermes).not.toHaveBeenCalled()
    expect(firstRun.allow).not.toHaveBeenCalled()
    expect(card.textContent).toContain('I’m Bông.')

    emit({
      ...fresh,
      firstRun: undefined,
      firstRunOpen: undefined,
      firstRunMarker: 'answered',
      firstRunWelcome: 'done'
    })
    await waitFor(() => expect(window.document.querySelector('[data-matrix-first-run]')).toBeNull())
  })

  // Two launch-night lanes meet in the assistant's first chat: conversational first run and
  // check-ins' first mention (heartbeat). The gift/balance notice never enters onboarding.
  it("keeps check-ins' first mention off the first message, until the assistant has spoken", async () => {
    const firstRun = { allow: vi.fn(async () => {}), decline: vi.fn(async () => {}), finish: vi.fn(async () => {}) }
    const intro = matrixCheckInsCopy.en.intro('8:00 AM')

    const fresh: MatrixSnapshot = {
      ...ready,
      messages: [],
      ownProfile: { userId: owner.userId, displayName: 'Minh', avatarMxc: null },
      firstRunMarker: 'unseen',
      firstRunWelcome: 'open',
      firstRun: 'offer',
      firstRunOpen: true,
      // Check-ins belong to the default assistant's own chat.
      agents: [
        { principal: 'default', userId: '@atum:test', isDefault: true, ready: true, hermes: 'ready', atumModel: true }
      ],
      checkIns: {
        settings: defaultMatrixCheckInSettings(),
        feedback: { muted: [], snoozed: [], ackAt: 0 },
        ledger: emptyMatrixCheckInLedger(),
        writable: true
      }
    }

    const { bridge, emit } = fixture(async () => fresh)
    bridge.firstRun = firstRun
    emit(fresh)

    await waitFor(() => expect(window.document.querySelector('[data-matrix-first-run="offer"]')).not.toBeNull())
    expect(screen.queryByText(intro)).toBeNull()

    // The review has answered: the first message has given way, and the mention may come.
    emit({
      ...fresh,
      firstRun: undefined,
      firstRunOpen: undefined,
      firstRunMarker: 'answered',
      firstRunWelcome: 'done',
      messages: [message('$review', { own: false, sender: '@atum:test', body: 'Here’s what I see: …', timestamp: 2 })]
    })

    expect(await screen.findByText(intro)).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-first-run]')).toBeNull()

    // Check-ins are the assistant's own: Change opens its card, never Settings.
    act(() => $assistantCard.set(null))
    fireEvent.click(screen.getByRole('button', { name: matrixCheckInsCopy.en.introChange }))
    expect($assistantCard.get()).toEqual({ kind: 'agent', principal: 'default' })
    expect(window.document.querySelector<HTMLElement>('[data-matrix-settings]')?.hidden ?? true).toBe(true)
  })

  it('shows only the short System Settings recovery after a just-in-time folder denial', async () => {
    const firstRun = { allow: vi.fn(async () => {}), decline: vi.fn(async () => {}), finish: vi.fn(async () => {}) }
    const openSettings = vi.fn(async () => {})

    const blocked: MatrixSnapshot = {
      ...ready,
      messages: [],
      firstRunMarker: 'unseen',
      firstRunWelcome: 'open',
      firstRun: 'blocked',
      firstRunOpen: true
    }

    const { bridge, emit } = fixture(async () => blocked)
    bridge.firstRun = firstRun
    bridge.permissions = {
      status: vi.fn(async () => ({
        platform: 'macos',
        permissions: {
          accessibility: 'not-granted',
          screen: 'not-granted',
          microphone: 'not-granted',
          automation: 'not-granted',
          files: 'not-granted',
          fullDisk: 'not-granted',
          location: 'not-determined'
        }
      }) satisfies MatrixPermissionsSnapshot),
      openSettings
    }
    emit(blocked)

    const card = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-matrix-first-run="blocked"]')
      expect(found).not.toBeNull()

      return found!
    })

    expect(card.querySelector('[data-matrix-first-run-checklist]')).toBeNull()
    expect(card.querySelector('[data-checklist-row]')).toBeNull()
    expect(screen.getByText('macOS kept those folders closed.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(openSettings).not.toHaveBeenCalled()
    expect(firstRun.allow).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Open System Settings' }))
    await waitFor(() => expect(openSettings).toHaveBeenCalledExactlyOnceWith('files'))
    expect(firstRun.decline).not.toHaveBeenCalled()
  })

  it('shows the first message in the main panel while the assistant is still getting ready', async () => {
    const firstRun = { allow: vi.fn(async () => {}), decline: vi.fn(async () => {}), finish: vi.fn(async () => {}) }

    const starting: MatrixSnapshot = {
      ...ready,
      roomId: null,
      rooms: [],
      messages: [],
      readiness: { phase: 'starting', step: 'hermes', since: Date.now() },
      firstRunMarker: 'unseen',
      firstRunWelcome: 'open',
      firstRun: 'offer',
      firstRunOpen: true,
      googleAssistant: { state: 'connect' }
    }

    const { bridge, emit } = fixture(async () => starting, 'vi')
    bridge.firstRun = firstRun
    bridge.googleConnections = {
      status: vi.fn(async () => ({ status: { sources: [], available: true } })),
      connect: vi.fn(async () => ({ status: null, error: 'cancelled' as const })),
      disconnect: vi.fn(async () => ({ status: { sources: [], available: true } })),
      setSourcePreferences: vi.fn(async () => ({ status: { sources: [], available: true } }))
    }
    emit(starting)

    const panel = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-matrix-first-run-panel]')
      expect(found).not.toBeNull()

      return found!
    })

    // No ready-made welcome while the assistant starts: the assistant is shown writing, beside the real readiness line.
    expect(panel.querySelector('[data-matrix-first-run-greeting="pending"]')).not.toBeNull()
    expect(panel.textContent).not.toContain('Bạn có thể đổi tên mình')
    expect(panel.querySelector('input:not([type="checkbox"]), textarea, form')).toBeNull()
    expect(panel.querySelector('[data-matrix-launch-line="starting"]')).not.toBeNull()
    expect(panel.querySelector('[data-matrix-first-run-checklist]')).toBeNull()
    expect(bridge.enrollHermes).not.toHaveBeenCalled()
    expect(firstRun.allow).not.toHaveBeenCalled()
  })

  it('fills the box from a starter in an empty chat, without sending', async () => {
    const { bridge } = await openChat({ ...ready, messages: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Plan a trip' }))
    await waitFor(() =>
      expect((screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement).value).toBe(
        'Help me plan a trip to '
      )
    )
    expect(bridge.sendTurn).not.toHaveBeenCalled()
  })

  it('puts the caret in the box when a chat opens, and the skip link goes there too', async () => {
    await openChat()
    await waitFor(() => expect(window.document.activeElement).toBe(screen.getByRole('textbox', { name: COMPOSER })))
    act(() => (window.document.activeElement as HTMLElement).blur())
    fireEvent.click(screen.getByRole('link', { name: 'Skip to message box' }))
    expect(window.document.activeElement).toBe(screen.getByRole('textbox', { name: COMPOSER }))
  })

  it('opens New message (the start sheet) from Cmd+N and returns to the assistant’s existing conversation', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    const { bridge } = await openChat(ready, command)
    fireEvent.keyDown(screen.getByRole('textbox', { name: COMPOSER }), {
      key: 'n',
      code: 'KeyN',
      metaKey: true
    })
    const start = await screen.findByRole('dialog', { name: 'Start a chat' })
    fireEvent.click(
      within(within(start).getByRole('group', { name: 'Assistants' })).getByRole('button', { name: /^Atum/ })
    )
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: '!assistant:test' }))
    await waitFor(() => expect(bridge.connectHermes).toHaveBeenCalledWith('!assistant:test'))
    expect(command).not.toHaveBeenCalledWith({ kind: 'create', name: '', invite: ['@atum:test'], direct: true })
  })

  it('moves to the main when the open room becomes earlier, with the draft, and the next send goes there', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    const { bridge, emit } = await openChat(ready, command)
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), {
      target: { value: 'Keep this draft with Atum' }
    })

    const main = {
      ...assistantRoom,
      id: '!main:test',
      name: 'Atum main',
      agentPrincipal: 'atum',
      conversation: { role: 'main' as const, main: '!main:test', at: 2 },
      conversationOwnerId: owner.userId
    }

    const earlier = {
      ...assistantRoom,
      agentPrincipal: 'atum',
      conversation: { role: 'earlier' as const, main: main.id, at: 2 },
      conversationOwnerId: owner.userId
    }

    const agents = [
      {
        principal: 'atum',
        userId: '@atum:test',
        name: 'Atum',
        isDefault: true,
        ready: true,
        hermes: 'ready' as const,
        atumModel: true
      }
    ]

    expect(resolveProjectedConversation([earlier, main], owner.userId, '@atum:test')).toMatchObject({
      main: main.id,
      earlier: [earlier.id]
    })
    // The 0.20 move made a plain main while the old chat was open: the agent no longer answers
    // there, so the window goes to the main by itself. No Earlier banner, no button.
    emit({ ...ready, rooms: [earlier, main, group], agents })
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: main.id }))
    expect(command).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/This conversation is closed/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()

    // Main selects it: the draft is in the main's box, and sending it goes to the main.
    emit({ ...ready, roomId: main.id, rooms: [earlier, main, group], agents })
    await waitFor(() =>
      expect((screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement).value).toBe(
        'Keep this draft with Atum'
      )
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bridge.sendTurn).toHaveBeenCalledWith(main.id, 'Keep this draft with Atum'))
    expect(bridge.sendTurn).not.toHaveBeenCalledWith(earlier.id, expect.anything())
    expect(command).toHaveBeenCalledTimes(1)
  })

  it('keeps the words in the old chat when the move to the main fails, with no copy left for the main', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async request =>
      request.kind === 'select' ? Promise.reject(new Error('matrix_not_ready')) : null
    )

    const { emit } = await openChat(ready, command)
    fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Still here' } })

    const main = {
      ...assistantRoom,
      id: '!main:test',
      conversation: { role: 'main' as const, main: '!main:test', at: 2 },
      conversationOwnerId: owner.userId
    }

    const earlier = {
      ...assistantRoom,
      conversation: { role: 'earlier' as const, main: main.id, at: 2 },
      conversationOwnerId: owner.userId
    }

    emit({ ...ready, rooms: [earlier, main, group] })
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: main.id }))
    await waitFor(() => expect($matrixStoreDraft.get()).toBeNull())
    expect((screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement).value).toBe('Still here')
    expect(command).toHaveBeenCalledTimes(1)
  })

  it('stays in a chat with no marks yet, and in the main itself', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    const { emit } = await openChat(ready, command)
    const second = { ...assistantRoom, id: '!second:test', name: 'Atum 2', lastActiveAt: 9 }
    emit({ ...ready, rooms: [assistantRoom, second, group] })

    const main = {
      ...assistantRoom,
      conversation: { role: 'main' as const, main: assistantRoom.id, at: 2 },
      conversationOwnerId: owner.userId
    }

    const earlier = {
      ...second,
      conversation: { role: 'earlier' as const, main: main.id, at: 2 },
      conversationOwnerId: owner.userId
    }

    emit({ ...ready, rooms: [main, earlier, group] })
    await act(async () => {})
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'select' }))
    expect(screen.getByRole('textbox', { name: COMPOSER })).toBeTruthy()
  })

  it('finds chats, assistants and people in the palette alongside what you can do', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat(
      {
        ...ready,
        rooms: [
          ...ready.rooms,
          {
            id: '!linh:test',
            name: 'Linh',
            membership: 'join',
            encrypted: true,
            direct: true,
            participants: [
              { userId: owner.userId, membership: 'join' },
              { userId: '@linh:test', membership: 'join' }
            ]
          }
        ]
      },
      command
    )
    fireEvent.keyDown(screen.getByRole('textbox', { name: COMPOSER }), {
      key: 'k',
      code: 'KeyK',
      metaKey: true
    })
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    expect(within(palette).getByPlaceholderText('Search chats and actions')).toBeTruthy()
    expect(within(palette).getByRole('option', { name: /Hide sidebar/ })).toBeTruthy()
    expect(within(palette).getByRole('option', { name: 'Design team' })).toBeTruthy()
    fireEvent.change(within(palette).getByRole('combobox'), { target: { value: 'linh' } })
    fireEvent.click(within(palette).getByRole('option', { name: 'Linh' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: '!linh:test' }))
  })

  it('opens the same start sheet from the palette’s New message, with New group in reach', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat(ready, command)
    fireEvent.keyDown(screen.getByRole('textbox', { name: COMPOSER }), {
      key: 'k',
      code: 'KeyK',
      metaKey: true
    })
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    fireEvent.click(within(palette).getByRole('option', { name: /New message/ }))
    const start = await screen.findByRole('dialog', { name: 'Start a chat' })
    fireEvent.click(within(start).getByRole('button', { name: 'New group' }))
    expect(await screen.findByRole('dialog', { name: 'New group' })).toBeTruthy()
    // Opening the sheet decides nothing: no chat is made or chosen until you pick.
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'create' }))
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'select' }))
  })

  it('never shows working steps, while it works or above its answer: it types, then answers', async () => {
    const turnId = '00000000-0000-4000-8000-31f949766961'

    const tools = [
      { name: 'Search web', state: 'complete' as const, detail: 'guesthouse Đà Lạt' },
      { name: 'Read web', state: 'running' as const, detail: 'listings' }
    ]

    const { emit, view } = await openChat({
      ...ready,
      messages: [message('$q', { body: 'Find a guesthouse', turn: turnId })],
      hermesActivity: { roomId: assistantRoom.id, turnId, invocationId: 'live', state: 'running', text: '', tools }
    })

    expect(screen.getByRole('status', { name: 'Atum is typing…' })).toBeTruthy()
    expect(screen.queryByText('guesthouse Đà Lạt')).toBeNull()
    emit({
      ...ready,
      messages: [
        message('$q', { body: 'Find a guesthouse', turn: turnId }),
        message('$a2', { own: false, sender: '@atum:test', body: 'Hillside pines.', turn: turnId })
      ],
      hermesActivity: {
        roomId: assistantRoom.id,
        turnId,
        invocationId: 'live',
        state: 'complete',
        text: 'Hillside pines.',
        tools: tools.map(tool => ({ ...tool, state: 'complete' as const }))
      }
    })

    await waitFor(() => expect(screen.queryByRole('status', { name: 'Atum is typing…' })).toBeNull())
    expect(screen.getByText('Hillside pines.')).toBeTruthy()
    expect(screen.queryByText('guesthouse Đà Lạt')).toBeNull()
    expect(view.container.querySelector('[data-matrix-steps-list]')).toBeNull()
  })

  it('renames a chat from the header menu for you only, and mutes it', async () => {
    const command = vi.fn<MatrixUiBridge['command']>(async () => null)
    await openChat({ ...ready, roomId: group.id, messages: [] }, command)
    expect(screen.getByRole('button', { name: 'Members (0)' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Conversation options' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const field = await screen.findByRole('textbox', { name: 'Name' })
    fireEvent.change(field, { target: { value: 'Menu team' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({ kind: 'chatTitle', roomId: group.id, title: 'Menu team' })
    )
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull())
    fireEvent.keyDown(screen.getByRole('button', { name: 'Conversation options' }), { key: 'Enter' })
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Notifications' }), { key: 'ArrowRight' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Off' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'roomNotificationMode', roomId: group.id, mode: 'nothing'
    }))
  })

  // Matrix's own chat features (launch night, ).
  describe("Matrix's own message features", () => {
    const linh = { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }
    const people = [{ userId: owner.userId, name: 'Owner', membership: 'join', canRemove: false }, linh]
    const root = (id: string) => window.document.querySelector<HTMLElement>(`[data-matrix-message-id="${id}"]`)!

    const groupChat = (messages: MatrixSnapshot['messages'], extra: Partial<MatrixSnapshot> = {}): MatrixSnapshot => ({
      ...ready,
      roomId: group.id,
      members: people,
      messages,
      ...extra
    })

    it('opens a human group thread from the message and lists it in chat details', async () => {
      const decision = message('$decision', { body: 'Keep the launch plan' })

      const reply = message('$response', {
        own: false, sender: linh.userId, body: 'One change to the plan', thread: true, threadRootId: '$decision'
      })

      const threads = [{
        root: decision, replies: [reply], participantIds: [decision.sender, reply.sender], replyCount: 1,
        lastActivityAt: reply.timestamp, unread: false, highlights: 0, followed: false
      }]

      await openChat(groupChat([decision], { threads }))

      expect(screen.queryByRole('button', { name: 'Open threads' })).toBeNull()
      // Reply in thread lives in the message's "…", not on a bar beside it.
      expect(within(root('$decision')).queryByRole('button', { name: 'Reply in thread' })).toBeNull()
      expect(root('$response')).toBeNull()
      chooseMessageOption(root('$decision'), 'Reply in thread')
      fireEvent.click(await screen.findByRole('button', { name: 'Close threads' }))

      fireEvent.click(within(root('$decision')).getByRole('button', { name: /^1 reply, Last reply / }))
      const panel = await screen.findByRole('complementary', { name: 'Threads' })
      expect(within(panel).getByText('One change to the plan')).toBeTruthy()
      fireEvent.click(within(panel).getByRole('button', { name: 'Close threads' }))

      fireEvent.click(screen.getByRole('button', { name: 'Show conversation info' }))
      const recent = await screen.findByRole('region', { name: 'Threads' })
      expect(within(recent).getByRole('button', { name: /Keep the launch plan.*1 reply/ })).toBeTruthy()
      fireEvent.click(within(recent).getByRole('button', { name: 'All threads' }))
      const list = await screen.findByRole('complementary', { name: 'Threads' })
      fireEvent.click(within(list).getByRole('button', { name: /Keep the launch plan/ }))
      expect(await within(list).findByText('One change to the plan')).toBeTruthy()
    })

    it('leaves the thread action out of an assistant DM', async () => {
      await openChat(ready)
      fireEvent.keyDown(root('$a').querySelector<HTMLElement>('[data-matrix-message-more] button')!, { key: 'Enter' })
      expect(await screen.findByRole('menuitem', { name: 'Reply' })).toBeTruthy()
      expect(screen.queryByRole('menuitem', { name: 'Reply in thread' })).toBeNull()
    })

    it('opens a human group pin in read-only mode after demotion', async () => {
      const decision = message('$decision', { body: 'The pinned group decision' })
      await openChat(groupChat([decision], {
        pinnedMessages: { canChange: false, entries: [{ eventId: decision.id, message: decision }] }
      }))

      fireEvent.keyDown(root(decision.id).querySelector<HTMLButtonElement>('[data-matrix-message-actions]')!, { key: 'Enter' })
      expect(screen.queryByRole('menuitem', { name: 'Unpin message' })).toBeNull()
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })

      fireEvent.click(screen.getByRole('button', { name: '1 pinned message' }))
      const panel = await screen.findByRole('complementary', { name: 'Pinned messages' })
      expect(within(panel).getByText(decision.body)).toBeTruthy()
    })

    it('reacts from a message, shows reactions as chips with yours highlighted, and a chip takes yours back', async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => null)
      await openChat(
        groupChat([
          message('$g1', {
            own: false,
            sender: linh.userId,
            body: 'Draft menu is in.',
            reactions: [
              { key: '👍', count: 2, own: true, senders: [owner.userId, linh.userId] },
              { key: '❤️', count: 1, own: false, senders: [linh.userId] }
            ]
          })
        ]),
        command
      )

      const mine = within(root('$g1')).getByRole('button', { name: '👍 2' })
      expect(mine.getAttribute('aria-pressed')).toBe('true')
      expect(within(root('$g1')).getByRole('button', { name: '❤️ 1' }).getAttribute('aria-pressed')).toBe('false')
      fireEvent.click(mine)
      await waitFor(() =>
        expect(command).toHaveBeenCalledWith({
          kind: 'react',
          roomId: group.id,
          eventId: '$g1',
          key: '👍',
          reacted: false
        })
      )
      fireEvent.click(within(root('$g1')).getByRole('button', { name: '❤️ 1' }))
      await waitFor(() =>
        expect(command).toHaveBeenCalledWith({
          kind: 'react',
          roomId: group.id,
          eventId: '$g1',
          key: '❤️',
          reacted: true
        })
      )

      // The quick reactions, from the message's "…" (no React button beside the bubble).
      expect(within(root('$g1')).queryByRole('button', { name: 'React' })).toBeNull()
      fireEvent.keyDown(root('$g1').querySelector<HTMLElement>('[data-matrix-message-more] button')!, { key: 'Enter' })
      const picker = await screen.findByRole('group', { name: 'React' })
      expect(within(picker).getByRole('menuitemcheckbox', { name: 'React with 👍' }).getAttribute('aria-checked')).toBe('true')
      fireEvent.click(within(picker).getByRole('menuitemcheckbox', { name: 'React with 😂' }))
      await waitFor(() =>
        expect(command).toHaveBeenCalledWith({
          kind: 'react',
          roomId: group.id,
          eventId: '$g1',
          key: '😂',
          reacted: true
        })
      )
      await waitFor(() => expect(screen.queryByRole('group', { name: 'React' })).toBeNull())
    })

    it("replies to someone's message: the bar names them, Esc ends it, and the reply goes with the words", async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => null)
      await openChat(
        groupChat([message('$g1', { own: false, sender: linh.userId, body: 'Thoughts by Friday?' })]),
        command
      )
      const box = () => screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement

      chooseMessageOption(root('$g1'), 'Reply')
      const bar = () => window.document.querySelector<HTMLElement>('[data-matrix-composer-context="reply"]')
      expect(within(bar()!).getByText('Replying to Linh')).toBeTruthy()
      expect(within(bar()!).getByText('Thoughts by Friday?')).toBeTruthy()
      fireEvent.keyDown(box(), { key: 'Escape' })
      expect(bar()).toBeNull()

      chooseMessageOption(root('$g1'), 'Reply')
      fireEvent.change(box(), { target: { value: 'Love it' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() =>
        expect(command).toHaveBeenCalledWith({ kind: 'send', roomId: group.id, body: 'Love it', replyTo: '$g1', transactionId: TXN })
      )
      await waitFor(() => expect(bar()).toBeNull())

      // × ends a reply too.
      chooseMessageOption(root('$g1'), 'Reply')
      fireEvent.click(within(bar()!).getByRole('button', { name: 'Cancel reply' }))
      expect(bar()).toBeNull()
    })

    it("replies to your assistant's answer with the answer's words as context", async () => {
      const { bridge } = await openChat()

      chooseMessageOption(root('$a'), 'Reply')
      expect(screen.getByText('Replying to Atum')).toBeTruthy()
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), {
        target: { value: 'Make it two days' }
      })
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() =>
        expect(bridge.sendTurn).toHaveBeenCalledExactlyOnceWith('!assistant:test', 'Make it two days', {
          eventId: '$a',
          quote: 'Here is a **plan**.'
        })
      )
    })

    it('changes an older question only for what is shown: your assistant does not answer it again', async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => '$edit')

      const { bridge } = await openChat(
        {
          ...ready,
          messages: [
            message('$q1', { body: 'Plan a trip to Đà Lạt' }),
            message('$a1', { own: false, sender: '@atum:test', body: 'Here is a plan.', replyTo: '$q1' }),
            message('$q2', { body: 'Thanks!' })
          ]
        },
        command
      )

      fireEvent.keyDown(root('$q1').querySelector<HTMLButtonElement>('[data-matrix-message-actions]')!, {
        key: 'Enter'
      })
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
      expect(screen.getByText('Editing · only what’s shown changes')).toBeTruthy()
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), {
        target: { value: 'Plan a trip to Đà Lạt in May' }
      })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() =>
        expect(command).toHaveBeenCalledWith({
          kind: 'edit',
          roomId: '!assistant:test',
          eventId: '$q1',
          body: 'Plan a trip to Đà Lạt in May'
        })
      )
      await waitFor(() => expect(screen.queryByText('Editing · only what’s shown changes')).toBeNull())
      expect(bridge.sendTurn).not.toHaveBeenCalled()
    })

    it('edits your last message with Up in an empty box, Esc gives the box back, and unchanged words send nothing', async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => '$edit')
      await openChat(
        groupChat([
          message('$g1', { own: false, sender: linh.userId, body: 'Menu?' }),
          message('$g5', { body: 'Looks good to me.' }),
          // A file is never edited: Up skips it for your last words.
          message('$file', { body: 'menu.pdf', attachment: true })
        ]),
        command
      )
      const box = () => screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement

      fireEvent.keyDown(box(), { key: 'ArrowUp' })
      await waitFor(() => expect(box().value).toBe('Looks good to me.'))
      expect(screen.getByText('Editing message')).toBeTruthy()
      fireEvent.keyDown(box(), { key: 'Escape' })
      await waitFor(() => expect(box().value).toBe(''))
      expect(screen.queryByText('Editing message')).toBeNull()

      fireEvent.keyDown(box(), { key: 'ArrowUp' })
      await waitFor(() => expect(box().value).toBe('Looks good to me.'))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(screen.queryByText('Editing message')).toBeNull())
      expect(command).not.toHaveBeenCalled()

      fireEvent.keyDown(box(), { key: 'ArrowUp' })
      await waitFor(() => expect(box().value).toBe('Looks good to me.'))
      fireEvent.change(box(), { target: { value: 'Looks great to me.' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() =>
        expect(command).toHaveBeenCalledExactlyOnceWith({
          kind: 'edit',
          roomId: group.id,
          eventId: '$g5',
          body: 'Looks great to me.'
        })
      )
      // Typed words stay typed: Up only edits from an empty box.
      fireEvent.change(box(), { target: { value: 'half a thought' } })
      fireEvent.keyDown(box(), { key: 'ArrowUp' })
      expect(box().value).toBe('half a thought')
    })

    it('deletes your own message for everyone after asking, and says in your assistant chat that it may remember', async () => {
      const command = vi.fn<MatrixUiBridge['command']>(async () => null)
      await openChat(ready, command)

      fireEvent.keyDown(root('$q').querySelector<HTMLButtonElement>('[data-matrix-message-actions]')!, { key: 'Enter' })
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
      const confirm = screen.getByRole('dialog', { name: 'Delete for everyone?' })
      expect(
        within(confirm).getByText('It disappears for everyone in this chat. Atum may still remember what it saw.')
      ).toBeTruthy()
      expect(command).not.toHaveBeenCalled()
      fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
      await waitFor(() =>
        expect(command).toHaveBeenCalledExactlyOnceWith({ kind: 'redact', roomId: '!assistant:test', eventId: '$q' })
      )
      // Nobody else's message can be deleted from here.
      expect(root('$a').querySelector('[data-matrix-message-actions]')).toBeNull()
    })

    it('asks plainly before deleting your message in a chat with people, and offers Report, not Delete, on theirs', async () => {
      await openChat(
        groupChat([message('$g1', { own: false, sender: linh.userId, body: 'Menu?' }), message('$g5', { body: 'Yes' })])
      )

      fireEvent.keyDown(root('$g5').querySelector<HTMLButtonElement>('[data-matrix-message-actions]')!, {
        key: 'Enter'
      })
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
      const confirm = screen.getByRole('dialog', { name: 'Delete for everyone?' })
      expect(within(confirm).getByText('It disappears for everyone in this chat.')).toBeTruthy()
      fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

      fireEvent.keyDown(root('$g1').querySelector<HTMLButtonElement>('[data-matrix-report-message]')!, { key: 'Enter' })
      expect(screen.getByRole('menuitem', { name: 'Report' })).toBeTruthy()
      expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull()
      expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull()
    })

    // 0.20: new groups are plain. Their messages get the same actions; a plaintext message in an
    // encrypted chat gets none (no downgrade).
    const plainGroup = (encryptedRoom: boolean): MatrixSnapshot =>
      groupChat(
        [
          message('$g1', { own: false, sender: linh.userId, body: 'Menu?', encrypted: false }),
          message('$g5', { body: 'Yes', encrypted: false })
        ],
        { rooms: [assistantRoom, { ...group, encrypted: encryptedRoom }] }
      )

    it('offers react, report, edit and delete on plain messages in a plain group', async () => {
      await openChat(plainGroup(false))
      // Someone else's bubble: one bare "…" beside it, in the bubble's own row.
      const more = root('$g1').querySelector<HTMLElement>('[data-matrix-message-more]')!
      expect(more.dataset.matrixMessageMore).toBe('center')
      expect(more.previousElementSibling!.hasAttribute('data-matrix-bubble-column')).toBe(true)
      fireEvent.keyDown(root('$g1').querySelector<HTMLButtonElement>('[data-matrix-report-message]')!, { key: 'Enter' })
      expect(screen.getByRole('group', { name: 'React' })).toBeTruthy()
      expect(screen.getByRole('menuitem', { name: 'Reply' })).toBeTruthy()
      expect(screen.getByRole('menuitem', { name: 'Report' })).toBeTruthy()
      fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Report' }), { key: 'Escape' })
      fireEvent.keyDown(root('$g5').querySelector<HTMLButtonElement>('[data-matrix-message-actions]')!, {
        key: 'Enter'
      })
      expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeTruthy()
      expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy()
    })

    it('offers no react, report or edit on a plaintext message in an encrypted group', async () => {
      await openChat(plainGroup(true))
      expect(root('$g1').querySelector('[data-matrix-message-more]')).toBeNull()
      expect(root('$g1').querySelector('[data-matrix-report-message]')).toBeNull()
      // The own message keeps only Copy: no reactions, no Reply, no Edit, no Delete.
      fireEvent.keyDown(root('$g5').querySelector<HTMLButtonElement>('[data-matrix-message-actions]')!, {
        key: 'Enter'
      })
      expect(screen.queryByRole('group', { name: 'React' })).toBeNull()
      expect(screen.queryByRole('menuitem', { name: 'Reply' })).toBeNull()
      expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull()
      expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull()
    })

    it("shows a deleted message as one line, an edited one as edited, and a thread message under its thread's first", async () => {
      await openChat(
        groupChat([
          message('$g1', { own: false, sender: linh.userId, body: 'Thread root' }),
          message('$d', { own: false, sender: linh.userId, body: '', redacted: true }),
          message('$e', { body: 'Fixed typo', edited: true }),
          message('$t', { own: false, sender: '@quan:test', body: 'Agreed', thread: true, replyTo: '$g1' })
        ])
      )

      expect(within(root('$d')).getByText('Message deleted')).toBeTruthy()
      expect(root('$d').querySelector('[data-matrix-message-more]')).toBeNull()
      expect(within(root('$e')).getByText('edited')).toBeTruthy()
      const quote = root('$t').querySelector<HTMLElement>('[data-matrix-reply-quote]')!
      expect(within(quote).getByText(/In a thread/)).toBeTruthy()
      expect(within(quote).getByText('Thread root')).toBeTruthy()
    })

    it('shows the message a reply quotes when the quote is clicked', async () => {
      await openChat(
        groupChat([
          message('$g1', { own: false, sender: linh.userId, body: 'Thoughts by Friday?' }),
          message('$r', { body: 'Love it', replyTo: '$g1' })
        ])
      )

      fireEvent.click(within(root('$r')).getByRole('button', { name: 'Show the original message: Linh' }))
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
      expect(root('$g1').hasAttribute('data-matrix-highlight')).toBe(true)
    })

    /** The transcript's rows holding these words (never the message box). */
    const rows = (words: string) =>
      [...window.document.querySelectorAll<HTMLElement>('[data-matrix-message-id]')].filter(found =>
        found.textContent?.includes(words)
      )

    const ids = (words: string) => rows(words).map(found => found.dataset.matrixMessageId)

    const sends = (command: ReturnType<typeof vi.fn<MatrixUiBridge['command']>>) =>
      command.mock.calls.map(([input]) => input).filter(input => input.kind === 'send') as Extract<
        Parameters<MatrixUiBridge['command']>[0],
        { kind: 'send' }
      >[]

    const hi = message('$g1', { own: false, sender: linh.userId, body: 'Hi' })

    const typeAndSend = (words: string, name: string | RegExp = COMPOSER, scope: HTMLElement = window.document.body) => {
      fireEvent.change(within(scope).getByRole('textbox', { name }), { target: { value: words } })
      fireEvent.click(within(scope).getByRole('button', { name: 'Send' }))
    }

    it('shows your message to people the moment you press Send, then the Matrix copy with its transaction in its place', async () => {
      let sent!: (eventId: string) => void

      const command = vi.fn<MatrixUiBridge['command']>(async input =>
        input.kind === 'send' ? new Promise(resolve => (sent = resolve)) : null
      )

      const { emit } = await openChat(groupChat([hi]), command)

      typeAndSend('See you at 8')
      await waitFor(() => expect(rows('See you at 8')).toHaveLength(1))
      expect(rows('See you at 8')[0]!.dataset.matrixMessageId).toMatch(/^echo-/)
      expect(within(rows('See you at 8')[0]!).getByRole('status', { name: 'Sending' })).toBeTruthy()
      const [request] = sends(command)
      expect(request).toEqual({
        kind: 'send', roomId: group.id, body: 'See you at 8', transactionId: expect.stringMatching(/^atum-m-[A-Za-z0-9-]{8,57}$/)
      })

      emit(groupChat([hi, message('$mine', { body: 'See you at 8', timestamp: Date.now(), sent: true, transactionId: request!.transactionId })]))
      await waitFor(() => expect(ids('See you at 8')).toEqual(['$mine']))
      await act(async () => sent('$mine'))
      expect(ids('See you at 8')).toEqual(['$mine'])
    })

    it('keeps one row and one Seen slot from Send through the pending and synced events: no remount, no height jump', async () => {
      let sent!: (eventId: string) => void

      const command = vi.fn<MatrixUiBridge['command']>(async input =>
        input.kind === 'send' ? new Promise(resolve => (sent = resolve)) : null
      )

      const { emit } = await openChat(groupChat([hi]), command)
      const words = 'Lunch at noon?'

      typeAndSend(words)
      await waitFor(() => expect(rows(words)).toHaveLength(1))
      const before = rows(words)[0]!
      const turn = before.closest('[data-transcript-row]')!
      expect(before.dataset.matrixMessageId).toMatch(/^echo-/)
      // Your newest message holds the Seen line's place from Send, empty and hidden from screen readers.
      const slot = before.querySelector<HTMLElement>('[data-matrix-seen-slot]')!
      expect(slot.getAttribute('aria-hidden')).toBe('true')
      expect(slot.className).toContain('h-4')
      expect(before.querySelector('[data-matrix-seen]')).toBeNull()
      const [request] = sends(command)
      const transactionId = request!.transactionId!

      // The SDK's own pending event takes over: the same node, now naming the pending event.
      const pendingId = '~!group:test:m1'
      emit(groupChat([hi, message(pendingId, { body: words, timestamp: Date.now(), pending: true, transactionId })]))
      await waitFor(() => expect(ids(words)).toEqual([pendingId]))
      expect(rows(words)[0]).toBe(before)
      expect(before.querySelector('[data-matrix-seen-slot]')).toBe(slot)

      // The server's event takes over: still the same node and slot, named by the real event ID.
      emit(groupChat([hi, message('$lunch', { body: words, timestamp: Date.now(), sent: true, transactionId })]))
      await waitFor(() => expect(ids(words)).toEqual(['$lunch']))
      await act(async () => sent('$lunch'))
      expect(rows(words)[0]).toBe(before)
      expect(before.closest('[data-transcript-row]')).toBe(turn)
      expect(before.querySelector('[data-matrix-seen-slot]')).toBe(slot)
      expect(before.querySelector('[data-matrix-seen]')).toBeNull()

      // A reader's receipt fills the reserved slot in place: the faces appear, nothing below moves.
      emit(groupChat([hi, message('$lunch', { body: words, timestamp: Date.now(), sent: true, transactionId, readBy: [linh.userId] })]))
      await waitFor(() => expect(before.querySelector('[data-matrix-seen]')).toBeTruthy())
      expect(rows(words)[0]).toBe(before)
      expect(before.querySelector('[data-matrix-seen-slot]')).toBe(slot)
      expect(slot.hasAttribute('aria-hidden')).toBe(false)
      expect(slot.className).toContain('h-4')
      expect(slot.querySelector('[data-matrix-seen]')?.getAttribute('aria-label')).toBe('Seen by 1')

      // A reaction can also push an older event out of the SDK's bounded room window.
      emit(groupChat([message('$lunch', {
        body: words, timestamp: Date.now(), sent: true, transactionId, readBy: [linh.userId],
        reactions: [{ key: '👍', count: 1, own: false, senders: [linh.userId] }]
      })]))
      await screen.findByRole('button', { name: '👍 1' })
      expect(rows(words)[0]).toBe(before)
      expect(before.querySelector('[data-matrix-seen-slot]')).toBe(slot)
    })

    it('never pairs two identical messages by their words: each waits for its own transaction, with no ghost', async () => {
      let count = 0
      const command = vi.fn<MatrixUiBridge['command']>(async input => (input.kind === 'send' ? `$sent-${++count}` : null))
      const { emit } = await openChat(groupChat([hi]), command)

      typeAndSend('ok')
      await waitFor(() => expect(sends(command)).toHaveLength(1))
      await waitFor(() => expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: COMPOSER }).value).toBe(''))
      typeAndSend('ok')
      await waitFor(() => expect(sends(command)).toHaveLength(2))
      const [first, second] = sends(command).map(input => input.transactionId!)
      expect(first).not.toBe(second)
      await waitFor(() => expect(ids('ok')).toEqual([expect.stringMatching(/^echo-/), expect.stringMatching(/^echo-/)]))

      // An older "ok" and the first send's own row: only the first echo gives way.
      const older = message('$older', { body: 'ok', timestamp: 1, sent: true })
      emit(groupChat([hi, older, message('~one', { body: 'ok', timestamp: Date.now() + 20, pending: true, transactionId: first })]))
      // (Rows sort by time: the older "ok", the waiting second echo, then the first send's row.)
      await waitFor(() => expect(ids('ok')).toEqual(['$older', expect.stringMatching(/^echo-/), '~one']))

      emit(groupChat([
        hi, older,
        message('$one', { body: 'ok', timestamp: Date.now() + 20, sent: true, transactionId: first }),
        message('$two', { body: 'ok', timestamp: Date.now() + 30, sent: true, transactionId: second })
      ]))
      await waitFor(() => expect(ids('ok')).toEqual(['$older', '$one', '$two']))
    })

    it('lets a slow send the host stopped waiting for follow the SDK pending event: no second copy, one Try now that resends it', async () => {
      const pendingId = '~!group:test:slow'
      let emit!: (snapshot: MatrixSnapshot) => void
      let transactionId = ''

      const command = vi.fn<MatrixUiBridge['command']>(async input => {
        if (input.kind === 'send') {
          transactionId = input.transactionId!
          // The SDK made its pending event and is still sending it when the host gives up waiting.
          emit(groupChat([hi, message(pendingId, { body: 'Slow one', timestamp: Date.now(), pending: true, transactionId })]))
          await new Promise(resolve => setTimeout(resolve, 0))
          throw new Error("Error invoking remote method 'matrix:ui': Error: matrix_operation_timeout")
        }

        if (input.kind === 'resend') {
          emit(groupChat([hi, message('$slow', { body: 'Slow one', sent: true, transactionId })]))

          return '$slow'
        }

        return null
      })

      const chat = await openChat(groupChat([hi]), command)
      emit = chat.emit
      const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: COMPOSER })

      typeAndSend('Slow one')
      await waitFor(() => expect(sends(command)).toHaveLength(1))
      await waitFor(() => expect(ids('Slow one')).toEqual([pendingId]))
      // Not a failure verdict: the words stay out of the box, and no failed copy of ours appears.
      expect(box.value).toBe('')
      expect(window.document.querySelector('[data-matrix-failure]')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull()

      // The SDK later gives up on it: its own NOT_SENT row is the one failed message, with the one Try now.
      emit(groupChat([hi, message(pendingId, { body: 'Slow one', timestamp: Date.now(), failed: true, transactionId })]))
      fireEvent.click(await screen.findByRole('button', { name: 'Try now' }))
      await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'resend', roomId: group.id, eventId: pendingId }))
      await waitFor(() => expect(ids('Slow one')).toEqual(['$slow']))
      expect(sends(command)).toHaveLength(1)
      expect(box.value).toBe('')
    })

    it.each(['matrix_operation_failed', 'matrix_operation_timeout'])(
      'drops the echo and gives the words back when %s comes before any SDK pending event',
      async code => {
        const command = vi.fn<MatrixUiBridge['command']>(async input => {
          if (input.kind === 'send') {
            throw new Error(`Error invoking remote method 'matrix:ui': Error: ${code}`)
          }

          return null
        })

        await openChat(groupChat([hi]), command)
        const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: COMPOSER })

        typeAndSend('Keep my words')
        await waitFor(() => expect(window.document.querySelector('[data-matrix-failure]')).not.toBeNull())
        await waitFor(() => expect(box.value).toBe('Keep my words'))
        expect(rows('Keep my words')).toHaveLength(0)
        expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull()
      }
    )

    it('reuses the original transactionId when retrying a timed-out send whose snapshot arrived late', async () => {
      const command = vi.fn<MatrixUiBridge['command']>()
      let emit!: (snapshot: MatrixSnapshot) => void
      let rejectFirst!: (error: Error) => void
      const words = 'Late but delivered'
      const delivered: MatrixSnapshot['messages'] = [hi]

      command.mockImplementation(async input => {
        if (input.kind !== 'send') {
          return null
        }

        if (sends(command).length === 1) {
          await new Promise<void>((_resolve, reject) => {
            rejectFirst = reject
          })
        }

        // Deduplicate by transactionId the way Matrix SDK does on retry.
        const existing = delivered.find(item => item.own && item.transactionId === input.transactionId)

        if (existing) {
          return existing.id
        }

        const id = `$late-${sends(command).length}`
        delivered.push(message(id, { body: words, sent: true, transactionId: input.transactionId }))
        emit(groupChat([...delivered]))

        return id
      })

      const chat = await openChat(groupChat([hi]), command)
      emit = chat.emit
      const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: COMPOSER })

      typeAndSend(words)
      await waitFor(() => expect(sends(command)).toHaveLength(1))
      const first = sends(command)[0]!

      // Host timeout rejects before any SDK snapshot arrives: draft restores with Retry, keeping first.transactionId.
      await act(async () => rejectFirst(new Error("Error invoking remote method 'matrix:ui': Error: matrix_operation_timeout")))
      await waitFor(() => expect(box.value).toBe(words))

      // The original send delivers after the host timeout.
      delivered.push(message('$late-1', { body: words, sent: true, transactionId: first.transactionId }))
      emit(groupChat([...delivered]))
      await waitFor(() => expect(ids(words)).toEqual(['$late-1']))

      // Clicking Retry must reuse first.transactionId so the SDK deduplicates instead of sending a second copy.
      const failure = window.document.querySelector<HTMLElement>('[data-matrix-failure]')!
      fireEvent.click(within(failure).getByRole('button', { name: 'Retry' }))
      await waitFor(() => expect(sends(command)).toHaveLength(2))
      expect(sends(command)[1]!.transactionId).toBe(first.transactionId)
      expect(ids(words)).toEqual(['$late-1'])
    })

    it('keeps a staged-file send in SDK hands on host timeout when the snapshot already holds its transaction, and reuses the transactionId if late', async () => {
      const command = vi.fn<MatrixUiBridge['command']>()
      let emit!: (snapshot: MatrixSnapshot) => void
      let rejectSend!: (error: Error) => void
      const words = 'Notes with attachment'

      command.mockImplementation(async input => {
        if (input.kind === 'attach') {
          return '$file'
        }

        if (input.kind !== 'send') {
          return null
        }

        if (sends(command).length === 1) {
          await new Promise<void>((_resolve, reject) => {
            rejectSend = reject
          })
        }

        return '$sent-after-file'
      })

      const chat = await openChat(groupChat([hi]), command)
      emit = chat.emit
      const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: COMPOSER })

      const attach = () => {
        const file = new File(['notes'], 'notes.txt')
        Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('notes').buffer })
        fireEvent.change(screen.getByLabelText('Attach file (up to 20 MB)'), { target: { files: [file] } })
      }

      // Case 1: SDK pending row is already in snapshot when host timeout fires -> no draft restore, no Retry banner.
      attach()
      typeAndSend(words)
      await waitFor(() => expect(sends(command)).toHaveLength(1))
      const first = sends(command)[0]!
      emit(groupChat([hi, message('~sdk-owned', { body: words, pending: true, transactionId: first.transactionId })]))
      await waitFor(() => expect(ids(words)).toEqual(['~sdk-owned']))

      await act(async () => rejectSend(new Error("Error invoking remote method 'matrix:ui': Error: matrix_operation_timeout")))
      expect(box.value).toBe('')
      expect(window.document.querySelector('[data-matrix-failure]')).toBeNull()

      // Case 2: staged-file send times out before snapshot arrives -> Retry reuses the exact transactionId.
      command.mockClear()
      let rejectLate!: (error: Error) => void
      command.mockImplementation(async input => {
        if (input.kind === 'attach') {
          return '$file-2'
        }

        if (input.kind !== 'send') {
          return null
        }

        if (sends(command).length === 1) {
          await new Promise<void>((_resolve, reject) => {
            rejectLate = reject
          })
        }

        return '$sent-late-2'
      })

      attach()
      typeAndSend('Second file caption')
      await waitFor(() => expect(sends(command)).toHaveLength(1))
      const second = sends(command)[0]!
      await act(async () => rejectLate(new Error("Error invoking remote method 'matrix:ui': Error: matrix_operation_timeout")))
      await waitFor(() => expect(box.value).toBe('Second file caption'))

      const failure = window.document.querySelector<HTMLElement>('[data-matrix-failure]')!
      fireEvent.click(within(failure).getByRole('button', { name: 'Retry' }))
      await waitFor(() => expect(sends(command)).toHaveLength(2))
      expect(sends(command)[1]!.transactionId).toBe(second.transactionId)
    })

    it('shows a thread reply at once and lets its own transaction row take its place', async () => {
      const decision = message('$decision', { body: 'Keep the launch plan' })

      const reply = message('$response', {
        own: false, sender: linh.userId, body: 'One change to the plan', thread: true, threadRootId: '$decision'
      })

      const thread = (replies: MatrixSnapshot['messages']) => [{
        root: decision, replies, participantIds: [decision.sender, linh.userId], replyCount: replies.length,
        lastActivityAt: Date.now(), unread: false, highlights: 0, followed: false
      }]

      const command = vi.fn<MatrixUiBridge['command']>(async input => (input.kind === 'send' ? new Promise(() => {}) : null))
      const { emit } = await openChat(groupChat([decision], { threads: thread([reply]) }), command)

      fireEvent.click(within(root('$decision')).getByRole('button', { name: /^1 reply, Last reply / }))
      const panel = await screen.findByRole('complementary', { name: 'Threads' })
      typeAndSend('Agreed', THREAD_COMPOSER, panel)

      await waitFor(() => expect(sends(command)).toHaveLength(1))
      const [request] = sends(command)
      expect(request).toMatchObject({ roomId: group.id, body: 'Agreed', threadRootId: '$decision' })
      const transcript = () => panel.querySelector<HTMLElement>('[data-matrix-thread-transcript]')!
      await waitFor(() => expect(within(transcript()).getByText('Agreed').closest<HTMLElement>('[data-matrix-message-id]')!
        .dataset.matrixMessageId).toMatch(/^echo-/))

      const bubble = rows('Agreed')[0]!
      const slot = bubble.querySelector('[data-matrix-seen-slot]')

      expect(slot).toBeTruthy()
      // Never in the channel's own transcript.
      expect(rows('Agreed').filter(found => !found.closest('[data-matrix-thread-transcript]'))).toHaveLength(0)

      const mine = message('~reply', {
        body: 'Agreed', thread: true, threadRootId: '$decision', pending: true, timestamp: Date.now(), transactionId: request!.transactionId
      })

      emit(groupChat([decision], { threads: thread([reply, mine]) }))
      await waitFor(() => expect(ids('Agreed')).toEqual(['~reply']))
      expect(rows('Agreed')[0]).toBe(bubble)

      // The thread window loses its oldest reply as the pending event joins the synced tail.
      const synced = { ...mine, id: '$reply', pending: false, sent: true as const }

      emit(groupChat([decision], { threads: thread([synced]) }))
      await waitFor(() => expect(ids('Agreed')).toEqual(['$reply']))
      expect(rows('Agreed')[0]).toBe(bubble)
      expect(bubble.querySelector('[data-matrix-seen-slot]')).toBe(slot)
    })

    it('hands off a cloud-assistant send to the SDK pending row via transactionId with zero double-message blip (REQ-CHAT-DOUBLE-ECHO-BLIP-01)', async () => {
      let resolveSend!: (value: { eventId: string; result: { state: 'published' } }) => void
      const cloudRoom: MatrixRoom = {
        ...assistantFields,
        id: '!cloud-assistant:test',
        name: 'Luna',
        membership: 'join',
        encrypted: false,
        plainAgent: true,
        direct: true,
        assistant: true,
        agentPrincipal: 'cloud-t'
      }
      const cloudSnapshot = (messages: MatrixSnapshot['messages']): MatrixSnapshot => ({
        state: 'ready',
        identity: { userId: '@owner:test', deviceId: 'DEVICE' },
        assistant: { userId: '@atum:test', deviceId: 'ATUM' },
        rooms: [cloudRoom],
        roomId: cloudRoom.id,
        members: [],
        messages,
        error: null,
        agents: [
          {
            principal: 'cloud-t',
            userId: '@atum:test',
            ready: false,
            isDefault: true,
            atumModel: true,
            hermes: 'unavailable',
            answering: 'cloud',
            macRole: 'standby'
          }
        ]
      })

      const { emit, bridge } = fixture(async () => cloudSnapshot([]))
      bridge.sendAssistant = vi.fn(
        () => new Promise<{ eventId: string; result: { state: 'published' } }>(resolve => (resolveSend = resolve))
      )

      await waitFor(() => expect(window.document.querySelector('[data-slot="matrix-startup"]')).toBeNull(), LAUNCH_OPENS)
      typeAndSend('Hello Luna')

      await waitFor(() => expect(bridge.sendAssistant).toHaveBeenCalledOnce())
      await waitFor(() => expect(rows('Hello Luna')).toHaveLength(1))
      expect(rows('Hello Luna')[0]!.dataset.matrixMessageId).toMatch(/^echo-/)

      const [, , , sentTxnId] = vi.mocked(bridge.sendAssistant).mock.calls[0]! as [string, string, string?, string?]
      // SDK creates its detached local echo ~40ms after send while HTTP PUT is still in flight (~500ms).
      // Without a shared transactionId, the SDK mints its own txnId and both bubbles render at once.
      const sdkTxnId = sentTxnId ?? 'm-sdk-generated-1'
      const pendingId = `~!cloud-assistant:test:${sdkTxnId}`
      emit(cloudSnapshot([message(pendingId, { body: 'Hello Luna', timestamp: Date.now(), pending: true, transactionId: sdkTxnId })]))

      await waitFor(() => expect(ids('Hello Luna')).toEqual([pendingId]))
      expect(sentTxnId).toMatch(/^atum-m-[A-Za-z0-9-]{8,57}$/)
      expect(rows('Hello Luna')).toHaveLength(1)

      // Once Synapse replies and the confirmed event arrives, it still stays a single bubble.
      await act(async () => resolveSend({ eventId: '$cloud-sent-1', result: { state: 'published' } }))
      emit(cloudSnapshot([message('$cloud-sent-1', { body: 'Hello Luna', timestamp: Date.now(), sent: true, transactionId: sdkTxnId })]))
      await waitFor(() => expect(ids('Hello Luna')).toEqual(['$cloud-sent-1']))
      expect(rows('Hello Luna')).toHaveLength(1)
    })

    it("says who is typing in a chat with people and tells them while you type, never in your assistant's chat", async () => {
      const { emit } = await openChat(
        groupChat([message('$g1', { own: false, sender: linh.userId, body: 'Hi' })], { typing: [linh.userId] })
      )

      const typing = vi.fn(async () => null)
      window.atumMatrix.typing = typing
      // Group chat: unified transcript three-dot typing bubble with sender avatar + name (no composer text line).
      const groupTyping = screen.getByRole('status', { name: 'Linh is typing…' })
      expect(groupTyping.querySelector('[data-matrix-typing-bubble]')).toBeTruthy()
      expect(groupTyping.querySelector('[data-matrix-typing-names]')?.textContent).toBe('Linh')
      expect(groupTyping.querySelector('[data-matrix-typing-avatar]')).toBeTruthy()
      expect(window.document.querySelector('[data-matrix-typing]')).toBeNull()
      // Roster row also replaces the preview with compact three-dot typing.
      const groupRosterRow = window.document.querySelector<HTMLElement>(`[data-matrix-room="${group.id}"]`)!
      expect(groupRosterRow.querySelector('[data-roster-typing]')).toBeTruthy()
      expect(groupRosterRow.querySelector('[data-roster-typing-names]')?.textContent).toBe('Linh')

      // Multiple typers in group chat show compact multi-typer names and stacked avatars.
      emit(groupChat([message('$g1', { own: false, sender: linh.userId, body: 'Hi' })], { typing: [linh.userId, '@minh:test'] }))
      await waitFor(() => {
        const multiTyping = screen.getByRole('status', { name: /typing…/ })
        expect(multiTyping.querySelector('[data-matrix-typing-bubble]')).toBeTruthy()
        expect(multiTyping.querySelectorAll('[data-matrix-typing-avatar]')).toHaveLength(2)
      })

      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Hel' } })
      await waitFor(() => expect(typing).toHaveBeenCalledWith(group.id, true))
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: '' } })
      await waitFor(() => expect(typing).toHaveBeenLastCalledWith(group.id, false))

      // 1:1 human DM shows the clean incoming three-dot bubble without sender avatar/name.
      const dmRoom: MatrixRoom = {
        id: '!dm-linh:test',
        name: 'Linh',
        membership: 'join',
        encrypted: true,
        direct: true,
        participants: [
          { userId: '@owner:test', membership: 'join' },
          { userId: linh.userId, membership: 'join' }
        ]
      }
      emit({
        ...ready,
        rooms: [assistantRoom, dmRoom],
        roomId: dmRoom.id,
        members: [
          { userId: '@owner:test', name: 'You', membership: 'join', canRemove: false },
          { userId: linh.userId, name: 'Linh', membership: 'join', canRemove: false }
        ],
        messages: [message('$d1', { own: false, sender: linh.userId, body: 'Hey' })],
        typing: [linh.userId]
      })
      await waitFor(() => {
        const dmTyping = screen.getByRole('status', { name: 'Linh is typing…' })
        expect(dmTyping.querySelector('[data-matrix-typing-bubble]')).toBeTruthy()
        expect(dmTyping.querySelector('[data-matrix-typing-names]')).toBeNull()
        expect(dmTyping.querySelector('[data-matrix-typing-avatars]')).toBeNull()
      })

      typing.mockClear()
      // Your assistant's chat: it shows the unified three-dot typing bubble in the transcript,
      // and your own typing is told to nobody there.
      const agentTyping = () => screen.queryAllByRole('status', { name: 'Atum is typing…' })
      emit({ ...ready, typing: ['@atum:test'] })
      await waitFor(() => expect(agentTyping()).toHaveLength(1))
      expect(agentTyping()[0]!.querySelector('[data-matrix-typing-bubble]')).toBeTruthy()
      expect(agentTyping()[0]!.querySelector('[data-atum-atom]')).toBeNull()
      expect(window.document.querySelector('[data-matrix-typing]')).toBeNull()
      fireEvent.change(screen.getByRole('textbox', { name: COMPOSER }), { target: { value: 'Plan a trip' } })
      expect(typing).not.toHaveBeenCalledWith(assistantRoom.id, true)

      // A run on this Mac, with or without its typing notification: one sign, never two.
      emit({ ...ready, typing: ['@atum:test'], hermes: 'running' })
      await waitFor(() => expect(agentTyping()).toHaveLength(1))
      emit({
        ...ready,
        localTurns: [
          {
            turnId: '00000000-0000-4000-8000-31f949766961',
            roomId: assistantRoom.id,
            text: 'Plan a trip',
            createdAt: 1,
            state: 'running',
            synced: { question: false, answer: false }
          }
        ]
      })
      await waitFor(() => expect(agentTyping()).toHaveLength(1))
      emit({ ...ready })
      await waitFor(() => expect(agentTyping()).toHaveLength(0))
    })

    it('shows native m.typing as a three-dot bubble inside thread detail without a progress line', async () => {
      const rootMsg = message('$thread-root', { own: false, sender: linh.userId, body: 'Thread starter' })
      const reply = message('$thread-reply', {
        own: false,
        sender: linh.userId,
        body: 'First reply',
        thread: true,
        threadRootId: '$thread-root'
      })

      await openChat(
        groupChat([rootMsg], {
          typing: [linh.userId],
          threads: [{
            root: rootMsg,
            replies: [reply],
            participantIds: [linh.userId],
            replyCount: 1,
            lastActivityAt: reply.timestamp,
            unread: false,
            highlights: 0,
            followed: false
          }]
        })
      )

      fireEvent.click(within(root('$thread-root')).getByRole('button', { name: /^1 reply, Last reply / }))
      const panel = await screen.findByRole('complementary', { name: 'Threads' })
      const threadTranscript = panel.querySelector<HTMLElement>('[data-matrix-thread-transcript]')!
      const status = within(threadTranscript).getByRole('status', { name: 'Linh is typing…' })
      expect(status.querySelector('[data-matrix-typing-bubble]')).toBeTruthy()
      expect(status.querySelector('[data-matrix-typing-names]')?.textContent).toBe('Linh')
    })

    it('never exposes raw federated Matrix IDs in typing bubbles or accessible labels', async () => {
      const namedRemote = '@u_91ab3c2d:remote.example'
      const unnamedRemote = '@u_77cc88dd:remote.example'

      await openChat(
        groupChat([message('$g1', { own: false, sender: namedRemote, body: 'Hello' })], {
          members: [
            { userId: '@owner:test', name: 'Owner', membership: 'join', canRemove: false },
            { userId: namedRemote, name: 'Alex', membership: 'join', canRemove: false },
            { userId: unnamedRemote, name: '', membership: 'join', canRemove: false }
          ],
          typing: [namedRemote, unnamedRemote]
        })
      )

      const indicator = window.document.querySelector<HTMLElement>('[data-matrix-typing-indicator]')!
      expect(indicator).toBeTruthy()
      const label = indicator.getAttribute('aria-label') ?? ''
      const names = indicator.querySelector('[data-matrix-typing-names]')?.textContent ?? ''

      expect(names).toContain('Alex')
      expect(label).toContain('Alex')
      expect(label).not.toContain('@')
      expect(label).not.toContain('remote.example')
      expect(names).not.toContain('@')
      expect(names).not.toContain('remote.example')
    })

    it("carries one read signal: the reader's face under your message, never a tick beside its time (owner 11-19)", async () => {
      const { emit } = await openChat({
        ...ready,
        messages: [message('$old', { sent: true }), message('$new', { pending: true })]
      })

      const corner = (id: string) => root(id).querySelector<HTMLElement>('[data-matrix-bubble-meta]')!

      // The corner holds the time, and the clock while a message is still going: nothing else.
      const cornerExtras = (id: string) =>
        [...corner(id).children].filter(node => !node.matches('time, [data-matrix-edited], [data-matrix-sending]'))

      // Still sending: a small clock (named for screen readers), nothing else in the corner.
      expect(within(root('$new')).getByRole('status', { name: 'Sending' })).toBeTruthy()
      expect(within(root('$new')).queryByText('Sending')).toBeNull()
      expect(root('$new').querySelector('[data-matrix-seen]')).toBeNull()

      // The server has it: the clock goes and the time is all the corner says.
      emit({ ...ready, messages: [message('$old', { sent: true }), message('$new', { sent: true })] })
      await waitFor(() => expect(corner('$new').querySelector('[data-matrix-sending]')).toBeNull())
      expect(cornerExtras('$new')).toHaveLength(0)
      expect(corner('$new').querySelector('svg')).toBeNull()

      // The assistant's receipt: one Seen, no count, and still nothing after the time.
      emit({
        ...ready,
        messages: [message('$old', { sent: true }), message('$new', { sent: true, readBy: ['@atum:test'] })]
      })
      await waitFor(() => expect(root('$new').querySelector('[data-matrix-seen]')).toBeTruthy())
      expect(cornerExtras('$new')).toHaveLength(0)
      expect(corner('$new').querySelector('svg')).toBeNull()
      expect(root('$old').querySelector('[data-matrix-seen]')).toBeNull()
      expect(screen.queryByText(/Seen by/)).toBeNull()
      // One reader: their face, never a count.
      expect(root('$new').querySelector('[data-matrix-reader-avatar]')).toBeTruthy()
      expect(root('$new').querySelector('[data-matrix-seen-more]')).toBeNull()
      expect(root('$new').querySelector('[data-matrix-seen]')?.getAttribute('aria-label')).toBe('Seen')
    })

    it.each([
      ['en', 'Seen'],
      ['vi', 'Đã xem'],
      ['ja', '既読'],
      ['zh', '已读'],
      ['zh-hant', '已讀']
    ] as const)("exposes the read state only through the reader's face, in the person's language (%s)", async (locale, seen) => {
      const { emit } = fixture(async () => ({ ...ready, messages: [message('$q', { sent: true })] }), locale)
      await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
      // Delivered, nobody has read it: the time, with nothing claiming a delivery.
      expect(root('$q').querySelector('[data-matrix-seen]')).toBeNull()
      expect(root('$q').querySelector('[data-matrix-bubble-meta] svg')).toBeNull()

      // The agent's public receipt arrives (projected as readBy): its face says Seen, nothing else does.
      emit({ ...ready, messages: [message('$q', { sent: true, readBy: ['@atum:test'] })] })
      await waitFor(() => expect(root('$q').querySelector('[data-matrix-seen]')).toBeTruthy())
      expect(root('$q').querySelector('[data-matrix-seen]')?.getAttribute('aria-label')).toBe(seen)
      expect(root('$q').querySelector('[data-matrix-bubble-meta] svg')).toBeNull()
    })

    it('shows the readers who read a message as faces in a chat with people, and only the time on your newest unread one', async () => {
      await openChat(groupChat([message('$g1', { sent: true, readBy: [linh.userId] }), message('$g2', { sent: true })]))

      expect(root('$g1').querySelector('[data-matrix-seen]')?.getAttribute('aria-label')).toBe('Seen by 1')
      expect(root('$g1').querySelectorAll('[data-matrix-reader-avatar]')).toHaveLength(1)
      expect(root('$g1').querySelector('[data-matrix-bubble-meta] svg')).toBeNull()
      expect(root('$g2').querySelector('[data-matrix-seen]')).toBeNull()
      expect(root('$g2').querySelector('[data-matrix-bubble-meta] svg')).toBeNull()
    })

    it('reserves the Seen line only under your newest message: older ones stay compact', async () => {
      await openChat(groupChat([message('$g1', { sent: true, readBy: [linh.userId] }), message('$g2', { sent: true }), message('$g3', { sent: true })]))

      // An older read message keeps its faces, without a reserved slot; an older unread one has nothing.
      expect(root('$g1').querySelector('[data-matrix-seen]')).toBeTruthy()
      expect(root('$g1').querySelector('[data-matrix-seen-slot]')).toBeNull()
      expect(root('$g2').querySelector('[data-matrix-seen-slot], [data-matrix-seen]')).toBeNull()
      // The newest: an empty reserved line, invisible to screen readers.
      const slot = root('$g3').querySelector('[data-matrix-seen-slot]')!
      expect(slot.getAttribute('aria-hidden')).toBe('true')
      expect(slot.textContent).toBe('')
      expect(root('$g3').querySelector('[data-matrix-seen]')).toBeNull()
    })

    // Preserve user-visible identity, state and recovery behavior across connection changes.
    // beside the run's last bubble; the run's other bubbles keep an empty gutter of the same width.
    it("draws everyone's words as bubbles, a name over a run's first and a face beside its last", async () => {
      const sender = (id: string, from: string, body: string, at: number) =>
        message(id, { own: false, sender: from, body, timestamp: at })

      await openChat(
        groupChat(
          [
            sender('$r1', linh.userId, 'First line of the menu.', 1_000),
            sender('$r2', linh.userId, 'And the second.', 2_000),
            sender('$r2b', linh.userId, 'And the third.', 3_000),
            sender('$r3', '@quan:test', 'Thursday works.', 4_000),
            message('$r4', { body: 'Then Thursday it is.', sent: true, timestamp: 5_000 })
          ],
          {
            members: [...people, { userId: '@quan:test', name: 'Quân', membership: 'join', canRemove: false }]
          }
        )
      )

      // Everyone writes in the same left bubble; yours keeps its right one.
      expect(root('$r1').querySelector('.matrix-chat-bubble')).toBeTruthy()
      expect(root('$r2').querySelector('.matrix-chat-bubble')).toBeTruthy()
      expect(root('$r3').querySelector('.matrix-chat-bubble')).toBeTruthy()
      expect(root('$r4').querySelector('.composer-human-message')).toBeTruthy()

      // A run of three: the name on the first only, the face on the last only.
      expect(root('$r1').querySelector('[data-matrix-sender]')?.textContent).toBe('Linh')
      expect(root('$r2').querySelector('[data-matrix-sender]')).toBeNull()
      expect(root('$r2b').querySelector('[data-matrix-sender]')).toBeNull()
      expect(root('$r1').querySelector('[data-matrix-avatar]')).toBeNull()
      expect(root('$r2').querySelector('[data-matrix-avatar]')).toBeNull()
      expect(root('$r2b').querySelector('[data-matrix-avatar]')?.getAttribute('data-matrix-avatar')).toBe(linh.userId)
      // One message is a run of its own: name and face both.
      expect(root('$r3').querySelector('[data-matrix-sender]')?.textContent).toBe('Quân')
      expect(root('$r3').querySelector('[data-matrix-avatar]')?.getAttribute('data-matrix-avatar')).toBe('@quan:test')
      expect(root('$r4').querySelector('[data-matrix-avatar]')).toBeNull()

      // The run lines up: every bubble of it keeps the same 28 px gutter, the face at its bottom.
      for (const id of ['$r1', '$r2', '$r2b']) {
        const gutter = root(id).querySelector<HTMLElement>('[data-matrix-face-gutter]')!
        expect(gutter.classList.contains('w-7')).toBe(true)
        expect(gutter.classList.contains('self-end')).toBe(true)
      }

      // Everyone's face is the one shared round face, at 28 px.
      const face = root('$r2b').querySelector<HTMLElement>('[data-matrix-avatar] > *')!
      expect(face.classList.contains('atum-avatar')).toBe(true)
      expect(face.classList.contains('size-7')).toBe(true)
    })

    it('starts a new run after a pause over five minutes, a new day, or the unread line', async () => {
      const day = new Date(2026, 10, 5, 23, 50).getTime()
      const sender = (id: string, at: number) => message(id, { own: false, sender: linh.userId, body: id, timestamp: at })

      await openChat(
        groupChat(
          [
            sender('$b1', day),
            // Six minutes later: a pause.
            sender('$b2', day + 6 * 60_000),
            // Two minutes later, but after midnight: a new day.
            sender('$b3', day + 11 * 60_000),
            // A minute later, but the first unread message.
            sender('$b4', day + 12 * 60_000),
            sender('$b5', day + 13 * 60_000)
          ],
          { readMarkerEventId: '$b3' }
        )
      )

      // Each break ends the run before it (a face) and opens a new one (a name).
      for (const id of ['$b1', '$b2', '$b3']) {
        expect(root(id).querySelector('[data-matrix-sender]')?.textContent, id).toBe('Linh')
        expect(root(id).querySelector('[data-matrix-avatar]')?.getAttribute('data-matrix-avatar'), id).toBe(linh.userId)
      }

      expect(root('$b4').querySelector('[data-team-space-new-messages]')).toBeTruthy()
      expect(root('$b4').querySelector('[data-matrix-sender]')?.textContent).toBe('Linh')
      expect(root('$b4').querySelector('[data-matrix-avatar]')).toBeNull()
      expect(root('$b5').querySelector('[data-matrix-sender]')).toBeNull()
      expect(root('$b5').querySelector('[data-matrix-avatar]')?.getAttribute('data-matrix-avatar')).toBe(linh.userId)
    })

    it('draws an app in a group with its squircle face from the catalog', async () => {
      const moon = {
        app: 'moon',
        app_id: '00000000-0000-4000-8000-11e594f48195',
        app_version_id: '00000000-0000-4000-8000-e79acd97ac88',
        name: { en: 'Moon' },
        subtitle: null,
        description: null,
        icon: null,
        accent: '#E8743B',
        affiliation: 'first_party',
        verified: true,
        verification: 'official',
        availability: 'available',
        roster_default: true,
        roster_order: 0,
        supported_modes: [],
        matrix_room_context: 'addressed_only',
        has_surface: true,
        link: { mode: 'external_account', state: 'linked' },
        bot: {
          v: 1,
          user_id: '@app-moon:test',
          handle: 'moon_bot',
          display_name: 'Moon',
          avatar: { url: '', sha256: 'a'.repeat(64) },
          device_generation: 1,
          device: { device_id: 'MOON_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
          state: 'active',
          groups: true,
          consent: 'accepted',
          disclosure_version: 1,
          open_route_id: 'chat',
          open_shared_memory: true,
          purchase_route_id: 'chat'
        }
      } satisfies AppDescriptor

      await openChat(
        groupChat([message('$m1', { own: false, sender: moon.bot.user_id, body: 'A good day for it.', timestamp: 1_000 })], {
          apps: { state: 'ready', apps: [moon], connections: {} },
          members: [...people, { userId: moon.bot.user_id, name: 'Moon', membership: 'join', canRemove: false }]
        })
      )

      const face = root('$m1').querySelector<HTMLElement>('[data-matrix-avatar] > *')!
      expect(face.getAttribute('data-face')).toBe('app')
      expect(face.classList.contains('atum-avatar')).toBe(true)
    })

    // One-to-one chats look and behave the same whoever is on the other side: no face, no face
    // Preserve user-visible identity, state and recovery behavior across connection changes.
    it.each([
      ['a person', { direct: true }],
      ['an app', { appBot: { appId: '00000000-0000-4000-8000-11e594f48195', botUserId: linh.userId } }]
    ] as const)('shows no face, gutter or name in a one-to-one chat with %s', async (_kind, kind) => {
      const room = {
        id: '!one:test',
        name: 'Linh',
        membership: 'join',
        encrypted: true,
        ...kind,
        participants: [
          { userId: owner.userId, membership: 'join' },
          { userId: linh.userId, membership: 'join' }
        ]
      }

      await openChat({
        ...ready,
        rooms: [...ready.rooms, room],
        roomId: room.id,
        members: people,
        messages: [
          message('$d1', { own: false, sender: linh.userId, body: 'Dinner Saturday?', timestamp: 1_000 }),
          message('$d2', { own: false, sender: linh.userId, body: '7pm?', timestamp: 2_000 })
        ]
      })

      for (const id of ['$d1', '$d2']) {
        expect(root(id).querySelector('.matrix-chat-bubble'), id).toBeTruthy()
        expect(root(id).querySelector('[data-matrix-face-gutter]'), id).toBeNull()
        expect(root(id).querySelector('[data-matrix-sender]'), id).toBeNull()
      }
    })

    it('draws your assistant answers as left bubbles too, with no face or name in its own chat', async () => {
      const { view } = await openChat()
      const answer = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$a"]')!

      expect(answer.querySelector('.matrix-chat-bubble')).toBeTruthy()
      expect(answer.querySelector('[data-matrix-face-gutter]')).toBeNull()
      expect(answer.querySelector('[data-matrix-sender]')).toBeNull()
    })

    it('stacks at most three reader faces and folds the rest into a count', async () => {
      const readers = ['@linh:test', '@quan:test', '@lan:test', '@my:test']
      await openChat(
        groupChat([message('$g1', { sent: true, readBy: readers })], {
          members: [
            { userId: owner.userId, name: 'Owner', membership: 'join', canRemove: false },
            { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false },
            { userId: '@quan:test', name: 'Quân', membership: 'join', canRemove: false },
            { userId: '@lan:test', name: 'Lan', membership: 'join', canRemove: false },
            { userId: '@my:test', name: 'My', membership: 'join', canRemove: false }
          ]
        })
      )

      expect(root('$g1').querySelectorAll('[data-matrix-reader-avatar]')).toHaveLength(3)

      for (const reader of root('$g1').querySelectorAll('[data-matrix-reader-avatar] > *')) {
        expect(reader.classList.contains('atum-avatar')).toBe(true)
        expect([...reader.classList].some(name => name.startsWith('ring'))).toBe(false)
      }

      expect(root('$g1').querySelector('[data-matrix-seen-more]')?.textContent).toBe('+1')
      expect(root('$g1').querySelector('[data-matrix-seen]')?.getAttribute('aria-label')).toBe('Seen by 4')
    })
  })
})

// Owner report on 0.19.1 (2026-10-08): the rail's Store took two clicks (the first jumped back to
// Home), and Drive jumped back to the page before it. Main is played as it runs: the launch
// restores the last chat, and every accepted navigation and every sync is a fresh snapshot.
describe('the rail goes where it is clicked, the first time', () => {
  const owner = { userId: '@owner:test', deviceId: 'DEVICE' }
  const plate = () => window.document.querySelector('[data-slot="matrix-startup"]')
  const rail = () => screen.getByRole('navigation', { name: 'Main navigation' })
  const place = (name: string) => within(rail()).getByRole('button', { name }).getAttribute('aria-current')

  const assistantRoom = {
    ...assistantFields,
    id: '!assistant:test',
    name: 'Atum',
    membership: 'join' as const,
    encrypted: true,
    direct: true,
    assistant: true,
    agentPrincipal: 'agent-atum'
  }

  // The window as main restores it at launch: the last chat already open, the Store's catalog in.
  const restored: MatrixSnapshot = {
    ...signedOut,
    state: 'ready',
    identity: owner,
    assistant: { userId: '@atum:test', deviceId: 'ATUM' },
    domainEnabled: true,
    hermes: 'ready',
    assistantPath: 'local',
    readiness: { phase: 'ready', since: 1 },
    roomId: assistantRoom.id,
    destination: { kind: 'room', roomId: assistantRoom.id },
    rooms: [assistantRoom],
    apps: { state: 'ready', apps: [], connections: {} },
    agents: [
      {
        principal: 'agent-atum',
        userId: '@atum:test',
        name: 'Atum',
        isDefault: true,
        ready: true,
        hermes: 'ready',
        atumModel: true
      }
    ]
  }

  function readyDrive(): MatrixDriveBridge {
    const view: MatrixDriveView = { state: 'ready', revision: 3, rows: [], canGoBack: false, truncated: false }

    return {
      read: vi.fn(async () => view),
      subscribe: vi.fn(() => vi.fn()),
      taskStatus: vi.fn(async () => ({ state: 'ready' as const }))
    } as unknown as MatrixDriveBridge
  }

  /** A launch the startup screen covered, ending in the restored chat; main answers navigation. */
  async function launch(
    options: {
      drive?: MatrixDriveBridge
      pages?: MatrixPagesBridge
      companies?: MatrixCompanyBridge
      snapshot?: Partial<MatrixSnapshot>
      /** Main is busy: it takes the Store only once this settles. */
      busy?: Promise<void>
      retainRoom?: boolean
    } = {}
  ) {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const launched: MatrixSnapshot = { ...restored, ...options.snapshot }
    let current = launched

    let emit: (state: MatrixSnapshot) => unknown = () => {}

    // sdk.ts: `discoverApps` leaves the chat for the Store; `select` opens the chat.
    // Every command main received, launch included (`command` itself is cleared once launched).
    const issued: Parameters<MatrixUiBridge['command']>[0][] = []

    const command = vi.fn(async (input: Parameters<MatrixUiBridge['command']>[0]) => {
      issued.push(input)
      await Promise.resolve()

      if (input.kind === 'discoverApps') {
        await options.busy
        current = { ...current, roomId: options.retainRoom ? current.roomId : null, destination: { kind: 'discover' } }
        emit(current)
      } else if (input.kind === 'select') {
        current = { ...current, roomId: input.roomId, destination: { kind: 'room', roomId: input.roomId } }
        emit(current)
      }

      return null
    })

    const harness = fixture(
      async () => ({ ...launched, readiness: { phase: 'starting', step: 'signed_in', since: Date.now() } }),
      'en',
      options.pages,
      command,
      options.drive,
      options.companies
    )

    await waitFor(() => expect(plate()?.textContent).toContain('Signing you in…'))
    emit = harness.emit
    emit(launched)
    await passLaunch()
    await waitFor(() => expect(plate()).toBeNull(), LAUNCH_OPENS)
    await screen.findByRole('textbox', { name: COMPOSER })
    command.mockClear()

    return {
      ...harness,
      command,
      issued,
      // Any sync, receipt or wallet change: the same place, as a new snapshot object.
      sync: () => emit({ ...current, destination: current.destination ? { ...current.destination } : null })
    }
  }

  /** Lets main's answers and the effects they start run out. */
  const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(50)))

  it('opens the Store on the first click after a launch that restored a chat', async () => {
    const { command } = await launch()

    fireEvent.click(within(rail()).getByRole('button', { name: 'Discover' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'discoverApps' }))
    await settle()

    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'select' }))
    expect(place('Discover')).toBe('page')
    expect(place('Chats')).toBeNull()
    expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()

    // Home is still one click back to the chat.
    fireEvent.click(within(rail()).getByRole('button', { name: 'Chats' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: assistantRoom.id }))
    await settle()
    expect(place('Chats')).toBe('page')
  })

  // REQ-CHATS-DISCOVER-FOOTER-01 (owner 2026-12-14): the chats end in Discover, as the Assistants end in New assistant,
  // and it goes where the rail's Discover goes.
  it('opens Discover from the last row of the chats, as the rail does', async () => {
    const { command } = await launch()

    const roster = window.document.querySelector<HTMLElement>('[data-matrix-roster-conversations]')!
    const discover = within(roster).getByRole('button', { name: 'Discover' })
    const rows = [...roster.querySelectorAll('[data-roster-row], [data-matrix-room]')]
    expect(rows.at(-1)).toBe(discover)
    expect(discover.closest('[data-atum-chats-foot]')).toBeTruthy()

    fireEvent.click(discover)
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'discoverApps' }))
    await settle()

    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'select' }))
    expect(place('Discover')).toBe('page')
    expect(place('Chats')).toBeNull()
  })

  it('hides the Discover row when the workspace is gone even if the rail retains its last good state', async () => {
    const drive = readyDrive()
    const { emit, view } = await launch({ drive })
    const row = () => view.container.querySelector('[data-atum-roster-discover]')
    expect(row()).toBeTruthy()

    // A failed Drive read leaves the previous surface projection in place. Navigation still needs live apps.
    vi.mocked(drive.read).mockRejectedValue(new Error('offline'))
    emit({ ...restored, apps: undefined })
    await settle()
    expect(view.container.querySelector('[data-atum-nav-discover]')?.getAttribute('data-surface-state')).toBe('on')
    expect(row()).toBeNull()
  })

  // Owner 2026-12-14: every screen's search row holds only Search (its filter inside) and the plus; each screen's own
  // preferences wear sliders, anchored bottom-right in the left panel's foot after its secondary actions. The gear is
  // the account's global Settings alone, and no screen keeps a second preferences button.
  it('keeps every search row to Search and +, and anchors each screen’s sliders bottom-right in its foot', async () => {
    const friend = { id: '!friend:test', name: 'Friend', membership: 'join' as const, direct: true, encrypted: true,
      favourite: true, unreadNotifications: 2 }
    // A Drive this Mac can browse and write to, so its plus has New and Upload.
    const drive = {
      ...readyDrive(),
      read: vi.fn(async () => ({ state: 'ready', revision: 3, rows: [], canGoBack: false, truncated: false, canBrowseLocally: true,
        folderId: 'root-folder' })),
      create: vi.fn(),
      upload: vi.fn()
    } as unknown as MatrixDriveBridge
    const { sync } = await launch({
      drive, pages: workplacePages(), companies: companyWorkspaceWithChannel('!channel:test'),
      snapshot: { companyWorkspaceEnabled: true, rooms: [assistantRoom, friend] }
    })
    const sheet = () => window.document.querySelector<HTMLElement>('[data-matrix-settings]')!
    const close = () => {
      fireEvent.keyDown(window.document, { key: 'Escape' })
      expect(sheet().hidden).toBe(true)
    }
    const icon = (control: Element) => [...control.querySelector('svg')!.classList].find(name => name.startsWith('atum-icon-') && name !== 'atum-icon-fill')
    const go = async (name: string) => {
      fireEvent.click(within(rail()).getByRole('button', { name }))
      await settle()
      sync()
      await settle()
    }
    /**
     * The screen's search row and foot, its one preferences button (last in the foot, pushed to its right edge), and
     * that nothing else on its panel opens preferences.
     */
    const preferences = (panel: HTMLElement, label: string) => {
      const row = panel.querySelector<HTMLElement>('[data-atum-panel-search-row], [data-matrix-company-sidebar-search] > div')!
      const foot = panel.querySelector<HTMLElement>('.atum-panel-foot')!
      expect(row.querySelector('[data-atum-screen-preferences]')).toBeNull()
      expect(row.querySelector('[data-atum-personal-contacts]')).toBeNull()
      const button = within(foot).getByRole('button', { name: label })
      expect(icon(button)).toBe('atum-icon-sliders-horizontal')
      // Kit's unlayered .ak-iconbtn resets margin to zero, so a plain utility loses the cascade.
      expect(button.classList.contains('ms-auto!')).toBe(true)
      expect(panel.querySelectorAll('[data-atum-screen-preferences]')).toHaveLength(1)
      expect(panel.querySelector('.atum-icon-gear')).toBeNull()

      return { row, foot, button }
    }
    const order = (row: HTMLElement) => [...row.querySelectorAll('input, button')]
      .filter(control => !control.closest('[data-atum-panel-search]') || control.tagName === 'INPUT')
      .map(control => control.tagName === 'INPUT' ? 'search' : control.hasAttribute('data-atum-screen-preferences') ? 'sliders'
        : control.hasAttribute('data-atum-create-menu') ? 'plus' : control.hasAttribute('data-atum-roster-filter') ? 'filter' : '?')
    const footOrder = (foot: HTMLElement) => [...foot.querySelectorAll('button')]
      .map(control => control.hasAttribute('data-atum-screen-preferences') ? 'sliders'
        : control.hasAttribute('data-atum-personal-contacts') ? 'contacts'
          : control.hasAttribute('data-atum-roster-add-contacts') ? 'add contacts'
            : control.hasAttribute('data-matrix-store-topup') ? 'top up'
              : control.hasAttribute('data-matrix-company-menu-trigger') ? 'company'
                : control.hasAttribute('data-team-space-invite-teammates') ? 'add people' : '?')

    // Chats: Search (with Filter) → +; the foot's secondary actions (Contacts, Add contacts; neither reachable in this
    // fixture) on the left and the sliders bottom-right. The filter stays its own menu with Unread and Favourites.
    const chats = window.document.querySelector<HTMLElement>('[data-atum-roster]:not([data-matrix-drive-sidebar]):not([data-matrix-store-sidebar])')!
    const chat = preferences(chats, 'Settings')
    expect(order(chat.row)).toEqual(['search', 'plus'])
    expect(chat.foot.hasAttribute('data-atum-roster-foot')).toBe(true)
    expect(chat.button.hasAttribute('data-atum-roster-settings')).toBe(true)
    expect(footOrder(chat.foot)).toEqual(['sliders'])
    const filter = within(chat.row.querySelector<HTMLElement>('[data-atum-panel-search]')!).getByRole('button', { name: 'Filter' })
    expect(icon(filter)).toBe('atum-icon-funnel-simple')
    fireEvent.pointerDown(filter, { button: 0 })
    const filters = await screen.findByRole('menu')
    expect(within(filters).getByRole('menuitemradio', { name: /Unread/ })).toBeTruthy()
    expect(within(filters).getByRole('menuitemradio', { name: /Favourites/ })).toBeTruthy()
    expect(sheet().hidden).toBe(true)
    fireEvent.keyDown(filters, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    fireEvent.click(chat.button)
    expect(within(sheet()).getByRole('heading', { name: 'Chat', level: 2 })).toBeTruthy()
    close()

    // The avatar's Settings keeps the gear and opens General.
    fireEvent.pointerDown(screen.getByRole('button', { name: /^Account: / }), { button: 0 })
    const global = await screen.findByRole('menuitem', { name: /Settings/ })
    expect(icon(global)).toBe('atum-icon-gear')
    fireEvent.click(global)
    expect(within(sheet()).getByRole('heading', { name: 'General', level: 2 })).toBeTruthy()
    close()

    // Drive: Search → +; the foot has storage on the left and the sliders bottom-right.
    await go('Atum Drive')
    const drivePanel = window.document.querySelector<HTMLElement>('[data-matrix-drive-sidebar]')!
    const drivePrefs = await waitFor(() => {
      const found = preferences(drivePanel, 'Settings')
      expect(order(found.row)).toEqual(['search', 'plus'])

      return found
    })
    expect(drivePrefs.foot.hasAttribute('data-matrix-drive-foot')).toBe(true)
    expect(drivePrefs.button.hasAttribute('data-matrix-drive-settings')).toBe(true)
    expect(footOrder(drivePrefs.foot)).toEqual(['sliders'])
    fireEvent.click(drivePrefs.button)
    expect(within(sheet()).getByRole('heading', { name: 'Drive', level: 2 })).toBeTruthy()
    close()

    // Discover: Search alone (it has no plus); the foot has Top up on the left and the sliders bottom-right.
    await go('Discover')
    const storePanel = window.document.querySelector<HTMLElement>('[data-matrix-store-sidebar]')!
    const store = preferences(storePanel, 'Settings')
    expect(order(store.row)).toEqual(['search'])
    expect(store.foot.hasAttribute('data-matrix-store-foot')).toBe(true)
    expect(store.button.hasAttribute('data-matrix-store-settings')).toBe(true)
    expect(footOrder(store.foot).at(-1)).toBe('sliders')
    fireEvent.click(store.button)
    expect(within(sheet()).getByRole('heading', { name: 'Discover', level: 2 })).toBeTruthy()
    close()

    // Team Space: Search → +; the foot keeps the company switcher and Add people, then the sliders bottom-right.
    await go('Team space')
    const teamPanel = await waitFor(() => {
      const panel = window.document.querySelector<HTMLElement>('[data-matrix-company-sidebar]')
      expect(panel?.querySelector('[data-team-space-settings]')).toBeTruthy()

      return panel!
    })
    const team = preferences(teamPanel, 'Settings')
    expect(order(team.row)).toEqual(['search', 'plus'])
    expect(team.foot.hasAttribute('data-team-space-foot')).toBe(true)
    expect(team.button.hasAttribute('data-team-space-settings')).toBe(true)
    expect(footOrder(team.foot)[0]).toBe('company')
    expect(footOrder(team.foot).at(-1)).toBe('sliders')
    fireEvent.click(team.button)
    expect(within(sheet()).getByRole('heading', { name: 'Team Space', level: 2 })).toBeTruthy()
    close()
  })

  it.each([false, true])('returns to the last Chat from every rail screen (retained room: %s)', async retainRoom => {
    const personalRoom = { id: '!friend:test', name: 'Friend', membership: 'join' as const, direct: true, encrypted: true }

    const { command, sync } = await launch({
      drive: readyDrive(), pages: workplacePages(), companies: companyWorkspace(), retainRoom,
      snapshot: { companyWorkspaceEnabled: true, rooms: [assistantRoom, personalRoom], roomId: personalRoom.id,
        destination: { kind: 'room', roomId: personalRoom.id } }
    })

    act(() => $work.set({ view: 'off', protons: 'ok' }))

    const places = ['Chats', 'Atum Drive', 'Discover', 'Team space', 'Work']

    const click = async (name: string) => {
      fireEvent.click(within(rail()).getByRole('button', { name }))
      await settle()
    }

    try {
      for (const from of places) {
        for (const to of places) {
          await click('Discover')
          await click(from)
          command.mockClear()
          await click(to)
          sync()
          await settle()
          expect(place(to), `${from} → ${to}`).toBe('page')

          for (const other of places.filter(name => name !== to)) {
            expect(place(other), `${from} → ${to}: ${other}`).toBeNull()
          }

          if (to === 'Chats') {
            expect(screen.getByRole('textbox', { name: COMPOSER })).toBeTruthy()
            expect(command.mock.calls.filter(([input]) => input.kind === 'select')
              .every(([input]) => input.kind === 'select' && input.roomId === personalRoom.id)).toBe(true)
          }
        }
      }
    } finally {
      act(() => resetWorkStoreForTests())
    }
  })

  // Owner report (2026-11-24): "Chat screen should not have an empty state. Navigating back to it
  // should show last convo." The last Chat outlives the window; with none, the primary agent's.
  describe('Chat never opens empty', () => {
    const personalRoom = { id: '!friend:test', name: 'Friend', membership: 'join' as const, direct: true, encrypted: true }

    const selected = (issued: Parameters<MatrixUiBridge['command']>[0][]) =>
      // Both launch paths may ask for the same room; what matters is that no other room is asked for.
      [...new Set(issued.flatMap(input => (input.kind === 'select' ? [input.roomId] : [])))]

    it('reopens the last Chat after a relaunch, and Chats returns to it from the Store', async () => {
      // The previous run left Friend open; the relaunched window starts with nothing selected.
      $matrixLastChatByAccount.set({ [owner.userId]: personalRoom.id })

      const { command, issued } = await launch({
        snapshot: { rooms: [assistantRoom, personalRoom], roomId: null, destination: null }
      })

      expect(selected(issued)).toEqual([personalRoom.id])
      expect(screen.getByRole('textbox', { name: COMPOSER })).toBeTruthy()

      fireEvent.click(within(rail()).getByRole('button', { name: 'Discover' }))
      await settle()
      command.mockClear()
      fireEvent.click(within(rail()).getByRole('button', { name: 'Chats' }))
      await settle()

      expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: personalRoom.id })
      expect(place('Chats')).toBe('page')
    })

    it('remembers the Chat the person opens, per account, for the next launch', async () => {
      const { command } = await launch({ snapshot: { rooms: [assistantRoom, personalRoom] } })

      await act(async () => void (await command({ kind: 'select', roomId: personalRoom.id })))
      await settle()

      expect($matrixLastChatByAccount.get()).toEqual({ [owner.userId]: personalRoom.id })
      expect(JSON.parse(window.localStorage.getItem('atum.desktop.lastChatByAccount.v1') ?? '{}')).toEqual({
        [owner.userId]: personalRoom.id
      })
    })

    it('opens the primary agent on a first launch, even when it answers from the cloud', async () => {
      const cloudRoom = { ...assistantRoom, id: '!cloud-main:test', agentPrincipal: 'cloud-main' }

      // A newer personal chat sorts first; the first launch still lands on the primary agent.
      const { issued } = await launch({
        snapshot: {
          assistant: undefined,
          assistantPath: undefined,
          rooms: [{ ...personalRoom, favourite: true }, cloudRoom],
          roomId: null,
          destination: null,
          agents: [{ principal: 'cloud-main', userId: '@atum:test', name: 'Atum', isDefault: true, ready: true,
            hermes: 'unavailable', atumModel: true, answering: 'cloud' }]
        }
      })

      expect(selected(issued)).toEqual([cloudRoom.id])
      expect(screen.getByRole('textbox', { name: COMPOSER })).toBeTruthy()
    })
  })

  it('opens Drive on the first click from Home and keeps it there as snapshots arrive', async () => {
    const { sync } = await launch({ drive: readyDrive() })

    fireEvent.click(await within(rail()).findByRole('button', { name: 'Atum Drive' }))
    await settle()
    sync()
    await settle()

    expect(place('Atum Drive')).toBe('page')
    expect(window.document.querySelector('[data-matrix-drive]')).toBeTruthy()
  })

  it('opens Drive on the first click from the Store and keeps it there as snapshots arrive', async () => {
    const { command, sync } = await launch({ drive: readyDrive() })

    fireEvent.click(within(rail()).getByRole('button', { name: 'Discover' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'discoverApps' }))
    await settle()
    expect(place('Discover')).toBe('page')

    fireEvent.click(await within(rail()).findByRole('button', { name: 'Atum Drive' }))
    await settle()
    expect(place('Atum Drive')).toBe('page')
    // The next sync repeats "the Store" as a new snapshot; Drive stays in front of it.
    sync()
    await settle()

    expect(place('Atum Drive')).toBe('page')
    expect(place('Discover')).toBeNull()
    expect(window.document.querySelector('[data-matrix-drive]')).toBeTruthy()

    // The Store is one click back, and shows again.
    fireEvent.click(within(rail()).getByRole('button', { name: 'Discover' }))
    await settle()
    expect(place('Discover')).toBe('page')
    expect(window.document.querySelector('[data-matrix-drive]')).toBeNull()
  })

  it('opens Team Space on the first click from the Store and keeps it there as snapshots arrive', async () => {
    const { command, sync } = await launch({
      pages: workplacePages(),
      companies: companyWorkspace(),
      snapshot: { companyWorkspaceEnabled: true }
    })

    fireEvent.click(within(rail()).getByRole('button', { name: 'Discover' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'discoverApps' }))
    await settle()
    expect(place('Discover')).toBe('page')

    fireEvent.click(within(rail()).getByRole('button', { name: 'Team space' }))
    await settle()
    expect(place('Team space')).toBe('page')
    sync()
    await settle()

    expect(place('Team space')).toBe('page')
    expect(window.document.querySelector('[data-matrix-company-workspace]')).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-workplace]')).toBeNull()
  })

  it('keeps Drive when it is picked while main is still answering the Store', async () => {
    let answer!: () => void
    const { command } = await launch({ drive: readyDrive(), busy: new Promise(resolve => (answer = resolve)) })

    fireEvent.click(within(rail()).getByRole('button', { name: 'Discover' }))
    fireEvent.click(await within(rail()).findByRole('button', { name: 'Atum Drive' }))
    await act(async () => answer())
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'discoverApps' }))
    await settle()

    expect(place('Atum Drive')).toBe('page')
    expect(window.document.querySelector('[data-matrix-drive]')).toBeTruthy()
  })

  it("keeps a Store listing's Skills Hub open while snapshots arrive, and still comes back to the Store", async () => {
    const pages = workplacePages()
    const { command, sync } = await launch({ pages })

    fireEvent.click(within(rail()).getByRole('button', { name: 'Discover' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'discoverApps' }))
    await settle()

    act(() => $matrixStoreHubRequest.set(hubSkillRequest(HUB_INSTALL, 'agent-atum')))
    await waitFor(() => expect(pages.open).toHaveBeenCalledWith(expect.objectContaining({ page: 'skills' })))
    sync()
    await settle()

    expect(pages.close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the Store' }))
    await waitFor(() => expect(pages.close).toHaveBeenCalled())
    expect(place('Discover')).toBe('page')
    $matrixStoreShelfRequest.set(null)
  })

  it.each([
    ['the assistant card', () => $matrixStoreShelfRequest.set('pets')],
    ['a top-up', () => $matrixStoreShelfRequest.set('topups')]
  ])('still brings the Store to the front over Drive when %s asks for it', async (_, shelf) => {
    const { sync } = await launch({ drive: readyDrive() })

    fireEvent.click(within(rail()).getByRole('button', { name: 'Discover' }))
    await settle()
    fireEvent.click(await within(rail()).findByRole('button', { name: 'Atum Drive' }))
    await settle()
    expect(place('Atum Drive')).toBe('page')

    // Another surface asks main for the Store, which it already is underneath Drive.
    act(shelf)
    await act(async () => void (await runMatrixCommand({ kind: 'discoverApps' })))
    sync()
    await settle()

    expect(place('Discover')).toBe('page')
    expect(window.document.querySelector('[data-matrix-drive]')).toBeNull()
    $matrixStoreShelfRequest.set(null)
  })
})

describe('Company AI honesty and Turn into task in a company channel', () => {
  const COS = '@chief-of-staff:atum.example'
  const MANAGER = '@atum-team-space:atum.example'
  // A real company id: a message link (and so a task's source) is built only from one.
  const COMPANY = '00000000-0000-4000-8000-24ec437dbdf3'
  const PRIVATE_ROOM = '!private-cos:test'
  const MEMBER_PRINCIPAL = '00000000-0000-4000-8000-7acf30c68b5e'
  const INCARNATION = '00000000-0000-4000-8000-2003d0eebf32'
  const EXECUTOR = '00000000-0000-4000-8000-8d9d536cf024'

  const binding = {
    companyId: COMPANY,
    channelId: '00000000-0000-4000-8000-676a3a34ff0f',
    managerUserId: MANAGER
  }

  const aiView = (over: Partial<CompanyAIView> = {}): CompanyAIView => ({
    schemaVersion: 1,
    companyId: COMPANY,
    agent: { principal: '00000000-0000-4000-8000-9896148e0625', userId: COS, displayName: 'Chief of Staff' },
    enabled: true,
    revision: 1,
    state: 'ready',
    canManage: true,
    ...over
  })

  const message = (id: string, body: string, over: Partial<MatrixSnapshot['messages'][number]> = {}) => ({
    id, sender: '@linh:test', body, timestamp: 10, own: false, encrypted: false, decryptionFailed: false,
    pending: false, failed: false, attachment: false, ...over
  })

  const privateCapability: MatrixCompanyPrivateCosCapabilityV13 = {
    schemaVersion: 4,
    profile: 'atum.company-private-cos/1.3',
    capability: 'company.private-cos',
    supportedProfiles: [
      'atum.company-private-cos/1',
      'atum.company-private-cos/1.1',
      'atum.company-private-cos/1.2',
      'atum.company-private-cos/1.3'
    ],
    wire: { header: 'Atum-Company-Wire', value: '1.3' },
    displayName: 'Chief of Staff',
    teamDmPosition: 2,
    lazyCreation: true,
    fundingKind: 'company_wallet',
    separatePrice: false,
    purgeAfterDays: 30,
    userExport: false,
    roomType: MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE,
    roomName: 'Chief of Staff',
    roomEncrypted: false,
    greetingVersion: 2,
    ensureLocale: true
  }

  const privateView: MatrixCompanyPrivateCosView = {
    schemaVersion: 1,
    state: 'ready',
    pair: {
      companyPrincipal: COMPANY,
      memberPrincipal: MEMBER_PRINCIPAL,
      membershipIncarnation: INCARNATION
    },
    greetingState: 'published',
    binding: {
      scope: {
        pair: {
          companyPrincipal: COMPANY,
          memberPrincipal: MEMBER_PRINCIPAL,
          membershipIncarnation: INCARNATION
        },
        authorityEpoch: 1,
        contextEpoch: 1,
        homeGeneration: 1
      },
      agentPrincipal: '00000000-0000-4000-8000-c24048d7f808',
      agentUserId: COS,
      executorId: EXECUTOR,
      homeId: '00000000-0000-4000-8000-3d2ed3af722e',
      roomId: PRIVATE_ROOM,
      storeGeneration: 1,
      profileDigest: 'a'.repeat(64)
    }
  }

  const privateRoom: MatrixRoom = {
    id: PRIVATE_ROOM,
    name: 'Chief of Staff',
    membership: 'join',
    encrypted: false,
    roomType: MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE,
    roomVersion: '11',
    companyPrivateCos: {
      v: 1,
      classification: 'company_private_cos',
      companyId: COMPANY,
      membershipIncarnation: INCARNATION,
      executorId: EXECUTOR
    },
    joinRule: 'invite',
    historyVisibility: 'joined',
    participants: [
      { userId: '@owner:test', membership: 'join' },
      { userId: COS, membership: 'join' }
    ],
    powerLevels: {
      users: { '@manager:test': 100, '@owner:test': 0, [COS]: 0 },
      users_default: 0,
      events_default: 0,
      state_default: 100,
      invite: 100,
      kick: 100,
      ban: 100,
      redact: 100,
      events: {}
    }
  }

  beforeEach(() => {
    $companyAIStatuses.set({})
    $companySpacePreferences.set({})
    clearCompanyPrivateCos('@owner:test:OWNER')
    // The window's company turn memory lives for the session; each test starts a new one.
    companyTurnMemory('@owner:test:OWNER').ended.clear()
    companyTurnMemory('@owner:test:OWNER').lines.clear()
  })

  async function openChannel(view: CompanyAIView, extra: Partial<MatrixSnapshot> = {}, role: 'admin' | 'member' = 'admin') {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const adapter = playgroundCompanyDesktopAdapter()
    const companyDesktop = { ...adapter, readAI: vi.fn(async () => view), commandBoard: vi.fn(adapter.commandBoard) }
    const command = vi.fn(async () => null)

    const { emit, view: rendered } = fixture(undefined, 'en', undefined, command, undefined,
      companyWorkspaceWithChannel('!launch:test', undefined, COMPANY, role), undefined, { companyDesktop })

    await screen.findByRole('button', { name: 'Continue with Google' })

    const snapshot: MatrixSnapshot = {
      ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' },
      companyWorkspaceEnabled: true, roomId: '!launch:test',
      rooms: [{
        id: '!launch:test', name: 'launch', membership: 'join', encrypted: false, roomType: MATRIX_COMPANY_CHANNEL_TYPE,
        companyChannel: binding,
        participants: [
          { userId: '@owner:test', membership: 'join' },
          { userId: '@linh:test', membership: 'join' },
          { userId: COS, membership: 'join' }
        ]
      }],
      members: [
        { userId: '@owner:test', name: 'You', membership: 'join', canRemove: false },
        { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false },
        { userId: COS, name: 'Chief of Staff', membership: 'join', canRemove: false },
        { userId: MANAGER, name: 'Atum Team Space', membership: 'join', canRemove: false }
      ],
      messages: [message('$quote', 'Send the quote before Friday')],
      ...extra
    }

    emit(snapshot)

    const composer = await screen.findByRole('textbox', { name: COMPOSER })
    await waitFor(() => expect(companyDesktop.readAI).toHaveBeenCalledWith(COMPANY))

    return { command, companyDesktop, composer, emit, snapshot, view: rendered }
  }

  it('inserts and sends a ready Chief of Staff as a real Matrix mention pill', async () => {
    const { command, composer, view } = await openChannel(aiView())

    fireEvent.change(composer, { target: { value: 'Ask @Chi' } })
    fireEvent.click(await screen.findByRole('option', { name: /Chief of Staff/ }))
    await waitFor(() => expect((composer as HTMLTextAreaElement).value).toBe('Ask @Chief of Staff '))
    expect(window.document.querySelector('[data-company-ai-mention-state]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'send', roomId: '!launch:test', body: 'Ask @Chief of Staff ', mentions: [COS],
      transactionId: TXN
    }))
    await waitFor(() => expect(
      [...view.container.querySelectorAll<HTMLElement>('[data-matrix-mention-pill]')]
        .some(pill => pill.textContent === '@Chief of Staff')
    ).toBe(true))
  })

  it('never offers the create-event-declared room manager as a person mention', async () => {
    const { composer } = await openChannel(aiView())

    fireEvent.change(composer, { target: { value: 'Ask @Atum Team' } })
    expect(screen.queryByRole('option', { name: /Atum Team Space/ })).toBeNull()
  })

  it('shows a Chief of Staff that is being set up as one line, never a target', async () => {
    const { composer } = await openChannel(aiView({ state: 'preparing' }))

    fireEvent.change(composer, { target: { value: 'Ask @Chi' } })

    const notice = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-company-ai-mention-state="preparing"]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(within(notice).getByText('Not available yet')).toBeTruthy()
    expect(screen.queryByRole('option', { name: /Chief of Staff/ })).toBeNull()
  })

  async function statusThread(
    role: 'admin' | 'member',
    body: string,
    over: Partial<MatrixSnapshot['messages'][number]> = {}
  ) {
    const root = message('$ask', '@Chief of Staff summarise this', { sender: '@owner:test', own: true })

    const status = message('$status', body, {
      sender: COS, thread: true, threadRootId: '$ask', replyTo: '$ask', timestamp: 20, ...over
    })

    // The view says this account manages the Chief of Staff either way: only the workspace's wallet gate decides.
    const { view } = await openChannel(aiView({ canManage: true }), {
      messages: [root],
      threads: [{
        root, replies: [status], participantIds: ['@owner:test', COS], replyCount: 1, lastActivityAt: 20,
        unread: false, highlights: 0, followed: true
      }]
    }, role)

    const conversationOptions = await screen.findByRole('button', { name: 'Conversation options' })
    fireEvent.keyDown(conversationOptions, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open threads' }))
    const panel = view.container.querySelector<HTMLElement>('[data-matrix-thread-panel]')!
    fireEvent.click(within(panel).getByRole('button', { name: /summarise this/ }))

    return { panel, view }
  }

  async function unfundedThread(role: 'admin' | 'member') {
    const { view } = await statusThread(role, 'Company AI needs Protons.')

    const line = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-company-ai-status="unfunded"]')
      expect(found).toBeTruthy()

      return found!
    })

    return { line, view }
  }

  it('draws nothing for the uncertain “couldn’t confirm” reply, in the thread or anywhere else', async () => {
    const { view } = await statusThread('admin', "Company AI couldn't confirm this answer.")

    await waitFor(() =>
      expect(view.container.querySelector('[data-matrix-thread-panel] [data-matrix-message-id="$ask"]')).toBeTruthy()
    )
    expect(view.container.querySelector('[data-matrix-message-id="$status"]')).toBeNull()
    expect(view.container.querySelector('[data-company-ai-status]')).toBeNull()
    expect(view.container.textContent).not.toMatch(/couldn.t confirm/i)
  })

  it('keeps a Chief of Staff answer in the thread even when its text matches the frozen sentence', async () => {
    const answer = { ...COMPANY_AI_ANSWER_FIXTURE, companyId: COMPANY, channelId: binding.channelId, threadRootEventId: '$ask' }

    const { view } = await statusThread('admin', "Company AI couldn't confirm this answer.", {
      companyAIAnswer: answer
    } as Partial<MatrixSnapshot['messages'][number]>)

    const reply = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-matrix-thread-panel] [data-matrix-message-id="$status"]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(reply.querySelector('[data-company-ai-answer]')).toBeTruthy()
    expect(view.container.querySelector('[data-company-ai-status]')).toBeNull()
  })

  it('offers an empty channel a welcome draft the Chief of Staff can write, filling the box without sending', async () => {
    const { command, composer } = await openChannel(aiView(), { messages: [] })

    fireEvent.click(await screen.findByRole('button', { name: 'Ask Chief of Staff' }))
    await waitFor(() =>
      expect((composer as HTMLTextAreaElement).value).toBe('@Chief of Staff draft a short welcome message for this channel')
    )
    expect((composer as HTMLTextAreaElement).value).not.toMatch(/pin/i)
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
  })

  it('says “needs Protons” in a thread in the reader’s words, and Top up opens the company wallet', async () => {
    const { line, view } = await unfundedThread('admin')

    expect(line.textContent).toContain('Chief of Staff needs Protons to answer.')
    const topUp = await within(line).findByRole('button', { name: 'Top up' })
    fireEvent.click(topUp)
    await waitFor(() => expect(view.container.querySelector('[data-company-wallet]')).toBeTruthy())
  })

  it('offers no Top up the workspace would not honour; it says who can top up instead', async () => {
    const { line, view } = await unfundedThread('member')

    await waitFor(() => expect(line.textContent).toContain('Ask the company owner to top up.'))
    expect(within(line).queryByRole('button', { name: 'Top up' })).toBeNull()
    expect(view.container.querySelector('[data-company-wallet]')).toBeNull()
  })

  async function unfundedPrivateCos(
    role: 'admin' | 'member',
    locale: 'en' | 'vi' = 'en'
  ) {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const adapter = playgroundCompanyDesktopAdapter(role === 'member')

    const companyDesktop = {
      ...adapter,
      readPrivateCosCapability: vi.fn(async () => privateCapability),
      readPrivateCos: vi.fn(async () => privateView),
      ensurePrivateCos: vi.fn(async () => privateView),
      readPrivateCosReceipt: vi.fn(async () => {throw new Error('not used')}),
      stopPrivateCos: vi.fn(async () => {throw new Error('not used')})
    }

    const command = vi.fn(async () => null)

    const { emit, view } = fixture(
      undefined,
      locale,
      undefined,
      command,
      undefined,
      companyWorkspaceWithChannel('!launch:test', undefined, COMPANY, role),
      undefined,
      { companyDesktop }
    )

    await screen.findByRole('button', { name: /Google/ })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      companyWorkspaceEnabled: true,
      roomId: PRIVATE_ROOM,
      rooms: [privateRoom],
      members: [
        { userId: '@owner:test', name: 'You', membership: 'join', canRemove: false },
        { userId: COS, name: 'Chief of Staff', membership: 'join', canRemove: false }
      ],
      messages: [message('$private-status', 'Company AI needs Protons.', { sender: COS })]
    })

    const line = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-company-ai-status="unfunded"]')
      expect(found).toBeTruthy()

      return found!
    })

    return { line, view }
  }

  it('turns the bound private agent’s empty-wallet line into the owner’s translated Top up action', async () => {
    const { line, view } = await unfundedPrivateCos('admin')

    expect(line.textContent).toContain('Chief of Staff needs Protons to answer.')
    fireEvent.click(await within(line).findByRole('button', { name: 'Top up' }))
    await waitFor(() => expect(view.container.querySelector('[data-company-wallet]')).toBeTruthy())
  })

  it('turns the bound private agent’s empty-wallet line into translated owner guidance for a member', async () => {
    const { line, view } = await unfundedPrivateCos('member', 'vi')

    expect(line.textContent).toBe('Chief of Staff cần thêm Proton để trả lời. Nhờ chủ công ty nạp thêm Proton.')
    expect(line.textContent).not.toContain('Company AI needs Protons.')
    expect(within(line).queryByRole('button')).toBeNull()
    expect(view.container.querySelector('[data-company-wallet]')).toBeNull()
  })

  // REQ-TEAMSPACE-BOT-PROFILE-HEADER-CLICK-01: the company bot goes by the name its owner gave it, and a click on
  // its face or name opens its profile, as a person's does in Slack.
  const evelyn = (companyId = COMPANY) => ({
    schemaVersion: 1 as const,
    companyId,
    displayName: 'Evelyn',
    customDisplayName: 'Evelyn',
    isNamed: true,
    handle: 'evelyn_bot',
    handleState: 'assigned' as const,
    avatarMxc: null,
    modelAlias: 'binh-minh',
    profileRevision: 4,
    definitionRevision: 2,
    enabled: true,
    agentState: 'ready' as const,
    agentUserId: COS,
    canEdit: false as const
  })

  const botProfileBridge = () => ({
    readCompanyBotProfile: vi.fn(async (companyId: string) => ({ outcome: 'ok' as const, profile: evelyn(companyId) })),
    updateCompanyBotProfile: vi.fn(),
    checkCompanyBotHandle: vi.fn(),
    setCompanyBotHandle: vi.fn(),
    uploadCompanyBotPresetAvatar: vi.fn(),
    uploadCompanyBotAvatarFile: vi.fn()
  }) as unknown as NonNullable<MatrixUiBridge['companyBotProfile']>

  const profileSheet = () => window.document.querySelector<HTMLElement>('[data-company-bot-profile-sheet]')

  async function openNamedPrivateCos() {
    clearCompanyBots()
    $companyBotProfile.set(null)
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const adapter = playgroundCompanyDesktopAdapter(true)

    const companyDesktop = {
      ...adapter,
      readPrivateCosCapability: vi.fn(async () => privateCapability),
      readPrivateCos: vi.fn(async () => privateView),
      ensurePrivateCos: vi.fn(async () => privateView),
      readPrivateCosReceipt: vi.fn(async () => {throw new Error('not used')}),
      stopPrivateCos: vi.fn(async () => {throw new Error('not used')})
    }

    const companyBotProfile = botProfileBridge()

    const { emit, view } = fixture(undefined, 'en', undefined, vi.fn(async () => null), undefined,
      companyWorkspaceWithChannel('!launch:test', undefined, COMPANY, 'member'), undefined,
      { companyDesktop, companyBotProfile })

    await screen.findByRole('button', { name: /Google/ })

    const snapshot: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      companyWorkspaceEnabled: true,
      roomId: PRIVATE_ROOM,
      // The room still carries the name it was created with; the bot was named since.
      rooms: [
        { ...privateRoom, name: 'Trợ lý Alpha' },
        {
          id: '!launch:test', name: 'launch', membership: 'join', encrypted: false, roomType: MATRIX_COMPANY_CHANNEL_TYPE,
          companyChannel: binding,
          participants: [{ userId: '@owner:test', membership: 'join' }, { userId: COS, membership: 'join' }]
        }
      ],
      members: [
        { userId: '@owner:test', name: 'You', membership: 'join', canRemove: false },
        { userId: COS, name: 'Trợ lý Alpha', membership: 'join', canRemove: false }
      ],
      messages: [
        message('$mine', 'Plan my week, please', { sender: '@owner:test', own: true, timestamp: 10 }),
        message('$bot', 'Here is your week.', { sender: COS, timestamp: 20 })
      ]
    }

    emit(snapshot)
    await screen.findByText('Here is your week.')
    await waitFor(() => expect(companyBotProfile.readCompanyBotProfile).toHaveBeenCalledWith(COMPANY, { userId: '@owner:test', deviceId: 'OWNER' }))

    return { companyBotProfile, emit, snapshot, view }
  }

  it('names the private chat’s bot as its owner named it in the header, its messages and the sidebar, never the room’s old name', async () => {
    const { view } = await openNamedPrivateCos()

    const header = view.container.querySelector<HTMLElement>('[data-matrix-header-identity]')!
    await waitFor(() => expect(header.querySelector('[data-matrix-private-cos-title]')?.textContent).toBe('Evelyn'))
    expect(header.textContent).not.toContain('Trợ lý Alpha')

    const sender = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-matrix-message-id="$bot"] [data-matrix-company-bot-sender]')
      expect(found?.textContent).toBe('Evelyn')

      return found!
    })

    expect(sender.tagName).toBe('BUTTON')

    const row = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-company-private-cos-row]')
      expect(found?.textContent).toContain('Evelyn')

      return found!
    })

    expect(row.textContent).not.toContain('Trợ lý Alpha')
    clearCompanyBots()
  })

  it('opens the bot’s profile from the private chat’s header and from its messages, never from the person’s own', async () => {
    const { emit, snapshot, view } = await openNamedPrivateCos()

    const header = view.container.querySelector<HTMLElement>('[data-matrix-header-identity]')!
    const headerButton = await waitFor(() => {
      const found = header.querySelector<HTMLButtonElement>('button[data-matrix-private-cos-profile]')
      expect(found?.getAttribute('aria-label')).toBe('Evelyn info')

      return found!
    })

    // The person's own message is theirs: nothing on it opens the bot.
    expect(view.container.querySelector('[data-matrix-message-id="$mine"] [data-company-bot-profile-open]')).toBeNull()
    // The header's menu stays as it was.
    expect(view.container.querySelector('[data-matrix-private-cos-menu]')).toBeTruthy()

    fireEvent.click(headerButton)
    const dialog = await screen.findByRole('dialog', { name: 'Evelyn info' })
    expect(dialog.getAttribute('data-company-bot-profile-sheet')).toBe(COMPANY)
    await waitFor(() => expect(dialog.querySelector('[data-company-bot-settings]')?.getAttribute('data-company-bot-settings-state')).toBe('read-only'))
    expect(dialog.querySelector('[data-company-bot-name]')?.textContent).toBe('Evelyn')

    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(profileSheet()).toBeNull())

    fireEvent.click(view.container.querySelector<HTMLElement>('[data-matrix-message-id="$bot"] [data-matrix-company-bot-sender]')!)
    await waitFor(() => expect(profileSheet()).toBeTruthy())

    // Leaving the room takes the sheet with it.
    emit({ ...snapshot, roomId: '!launch:test', messages: [] })
    await waitFor(() => expect(profileSheet()).toBeNull())
    expect($companyBotProfile.get()).toBeNull()
    clearCompanyBots()
  })

  it('opens the profile from a plain channel message only for the company’s own bot', async () => {
    clearCompanyBots()
    $companyBotProfile.set(null)
    const { view } = await openChannel(aiView(), {
      assistant: { userId: '@personal:test', deviceId: 'PERSONAL' },
      messages: [
        message('$human', 'Evelyn'),
        message('$personal', 'Personal reply', { sender: '@personal:test', timestamp: 20 }),
        message('$other', 'Another bot', { sender: '@external:test', timestamp: 30 }),
        message('$plain', 'Here is the plan.', { sender: COS, timestamp: 40 })
      ]
    })
    window.atumMatrix.companyBotProfile = botProfileBridge()
    const row = (id: string) => view.container.querySelector<HTMLElement>(`[data-matrix-message-id="$${id}"]`)!
    const face = await waitFor(() => {
      const found = row('plain').querySelector<HTMLButtonElement>('[data-matrix-company-bot-face]')
      expect(found).toBeTruthy()

      return found!
    })

    for (const id of ['human', 'personal', 'other']) {
      expect(row(id).querySelector('[data-company-bot-profile-open]')).toBeNull()
    }
    expect(row('plain').querySelector('button button')).toBeNull()
    fireEvent.click(face)
    await screen.findByRole('dialog', { name: 'Evelyn info' })
    expect(row('plain').querySelector('[data-matrix-company-bot-sender]')?.textContent).toBe('Evelyn')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(profileSheet()).toBeNull())
    clearCompanyBots()
  })

  it.each([true, false])('opens the bot profile in a channel thread with answer projection %s', async projected => {
    clearCompanyBots()
    $companyBotProfile.set(null)
    const answer = { ...COMPANY_AI_ANSWER_FIXTURE, companyId: COMPANY, channelId: binding.channelId, threadRootEventId: '$ask' }

    const { panel } = await statusThread('member', 'Here is the summary.', projected ? {
      companyAIAnswer: answer
    } as Partial<MatrixSnapshot['messages'][number]> : {})

    const companyBotProfile = botProfileBridge()
    window.atumMatrix.companyBotProfile = companyBotProfile

    const sender = await waitFor(() => {
      const found = panel.querySelector<HTMLElement>('[data-matrix-message-id="$status"] [data-matrix-company-bot-sender]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(panel.querySelector('[data-matrix-message-id="$ask"] [data-company-bot-profile-open]')).toBeNull()

    fireEvent.click(sender)
    const dialog = await waitFor(() => {
      const found = profileSheet()
      expect(found?.getAttribute('data-company-bot-profile-sheet')).toBe(COMPANY)

      return found!
    })

    await waitFor(() => expect(dialog.querySelector('[data-company-bot-name]')?.textContent).toBe('Evelyn'))
    // Its profile answered: the reply now goes by the same name.
    await waitFor(() => expect(sender.textContent).toBe('Evelyn'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(profileSheet()).toBeNull())
    clearCompanyBots()
  })

  // agent-turns/1.6: the company agent's working line and interim remarks, drawn as a personal agent's.
  const TURN_TASK = 'c3d4e5f6-a7b8-4c9d-8e1f-2a3b4c5d6e7f'
  const TURN_INVOCATION = 'd4e5f6a7-b8c9-4d0e-9f2a-3b4c5d6e7f8a'

  const companyTurn = (audience: MatrixCompanyAudience, roomId: string, agentPrincipal: string, rootId: string): MatrixCompanyPresentation => ({
    companyId: COMPANY,
    agentPrincipal,
    audience,
    roomId,
    threadRootEventId: rootId,
    taskId: TURN_TASK,
    invocationId: TURN_INVOCATION,
    revision: 0,
    triggerEventId: rootId
  })

  const companyLine = (id: string, body: string, turn: ReturnType<typeof companyTurn>, over = {}) =>
    message(id, body, {
      sender: COS, notice: true, timestamp: 20,
      progress: { profile: 'atum.agent-turns/1.6', scope: 'company', phase: 'working', kind: 'todo', revision: 0 },
      company: turn,
      ...over
    })

  const companyRemark = (id: string, body: string, turn: ReturnType<typeof companyTurn>, over = {}) =>
    message(id, body, {
      sender: COS, interim: true, timestamp: 15, company: turn,
      ...over
    })

  async function companyProgressThread(replies: MatrixSnapshot['messages'], view = aiView()) {
    const root = message('$ask', '@Chief of Staff summarise this', { sender: '@owner:test', own: true })
    const threaded = replies.map(reply => ({ ...reply, thread: true as const, threadRootId: '$ask', replyTo: '$ask' }))

    const opened = await openChannel(view, {
      messages: [root],
      threads: [{
        root, replies: threaded, participantIds: ['@owner:test', COS], replyCount: threaded.length, lastActivityAt: 20,
        unread: false, highlights: 0, followed: true
      }]
    })

    const rendered = opened.view

    const conversationOptions = await screen.findByRole('button', { name: 'Conversation options' })
    fireEvent.keyDown(conversationOptions, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open threads' }))
    const panel = rendered.container.querySelector<HTMLElement>('[data-matrix-thread-panel]')!
    fireEvent.click(within(panel).getByRole('button', { name: /summarise this/ }))
    await waitFor(() => expect(panel.querySelector('[data-matrix-message-id="$ask"]')).toBeTruthy())

    return Object.assign(panel, { opened })
  }

  it('shows the Chief of Staff working in a channel thread with its interim remark, as a personal chat does', async () => {
    const turn = companyTurn({ kind: 'channel', channelId: binding.channelId }, '!launch:test', aiView().agent.principal, '$ask')

    const panel = await companyProgressThread([
      companyRemark('$remark', 'Let me check the board first.', turn),
      companyLine('$line', 'Reading the board.', turn)
    ])

    const working = await waitFor(() => {
      const found = panel.querySelector<HTMLElement>('[data-matrix-agent-working]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(working.getAttribute('aria-label')).toBe('Chief of Staff is typing…')
    expect(working.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading the board.')
    // The line is the transient row only; the remark is a real message of the thread.
    expect(panel.querySelector('[data-matrix-message-id="$line"]')).toBeNull()
    expect(panel.querySelector('[data-matrix-message-id="$remark"]')?.textContent).toContain('Let me check the board first.')
  })

  it('clears the channel line only when its own turn settles, and never draws one that is not the bound agent', async () => {
    const turn = companyTurn({ kind: 'channel', channelId: binding.channelId }, '!launch:test', aiView().agent.principal, '$ask')

    // An answer of the agent to another task in this thread (it names no trigger) leaves this line.
    const unrelated = await companyProgressThread([
      companyRemark('$remark', 'Let me check the board first.', turn),
      companyLine('$line', 'Reading the board.', turn, { timestamp: 18 }),
      message('$answer', 'Here is the other summary.', { sender: COS, timestamp: 30 })
    ])

    await waitFor(() => expect(unrelated.querySelector('[data-matrix-message-id="$answer"]')).toBeTruthy())
    expect(unrelated.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading the board.')
    cleanup()

    const settled = await companyProgressThread([
      companyRemark('$remark', 'Let me check the board first.', turn),
      companyLine('$line', 'Done.', turn, {
        timestamp: 18,
        progress: { profile: 'atum.agent-turns/1.6', scope: 'company', phase: 'settled', kind: 'settled', revision: 3 }
      }),
      message('$answer', 'Here is the summary.', { sender: COS, timestamp: 30 })
    ])

    await waitFor(() => expect(settled.querySelector('[data-matrix-message-id="$answer"]')).toBeTruthy())
    expect(settled.querySelector('[data-matrix-agent-working]')).toBeNull()
    expect(settled.querySelector('[data-matrix-message-id="$line"]')).toBeNull()
    expect(settled.querySelector('[data-matrix-message-id="$remark"]')).toBeTruthy()
    cleanup()

    // Another principal in the marker, or another sender: the standard notice, never a working line.
    const stranger = await companyProgressThread([
      companyLine('$forged', 'Reading the board.', { ...turn, agentPrincipal: MEMBER_PRINCIPAL }),
      companyLine('$member', 'Also reading.', turn, { sender: '@linh:test', timestamp: 21 })
    ])

    await waitFor(() => expect(stranger.querySelector('[data-matrix-message-id="$forged"]')).toBeTruthy())
    expect(stranger.querySelector('[data-matrix-message-id="$member"]')).toBeTruthy()
    expect(stranger.querySelector('[data-matrix-agent-working]')).toBeNull()
  })

  it('stops drawing the old agent’s line once the channel is reassigned, and draws none while the binding is changing', async () => {
    const NEXT = '@cos-next:test'
    const turn = companyTurn({ kind: 'channel', channelId: binding.channelId }, '!launch:test', aiView().agent.principal, '$ask')
    const reassigned = aiView({ revision: 2, agent: { principal: MEMBER_PRINCIPAL, userId: NEXT, displayName: 'Chief of Staff' } })
    let answer: (view: CompanyAIView) => void = () => undefined

    const panel = await companyProgressThread([companyLine('$line', 'Reading the board.', turn)])

    await waitFor(() => expect(panel.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading the board.'))

    // The platform now names another agent; the old one stays a member. The new one joining is the change.
    const { companyDesktop, emit, snapshot } = panel.opened

    companyDesktop.readAI.mockImplementation(() => new Promise<CompanyAIView>(resolve => {
      answer = resolve
    }))
    emit({
      ...snapshot,
      rooms: snapshot.rooms.map(room => ({
        ...room,
        participants: [...(room.participants ?? []), { userId: NEXT, membership: 'join' }]
      }))
    })

    // Until the fresh read answers, the old agent's line is the standard message, not a working line.
    await waitFor(() => expect(panel.querySelector('[data-matrix-agent-working]')).toBeNull())
    expect(panel.querySelector('[data-matrix-message-id="$line"]')?.textContent).toContain('Reading the board.')

    await act(async () => answer(reassigned))
    expect(panel.querySelector('[data-matrix-agent-working]')).toBeNull()
    expect(panel.querySelector('[data-matrix-message-id="$line"]')).toBeTruthy()
  })

  it('refreshes at once when a marker comes from an agent no view has bound, with both agents joined, and fails closed until it answers', async () => {
    const NEXT = '@cos-next:test'
    const turn = companyTurn({ kind: 'channel', channelId: binding.channelId }, '!launch:test', aiView().agent.principal, '$ask')
    const nextTurn = { ...turn, agentPrincipal: MEMBER_PRINCIPAL, invocationId: '00000000-0000-4000-8000-0e1f2a3b4c5d' }
    const reassigned = aiView({ revision: 2, agent: { principal: MEMBER_PRINCIPAL, userId: NEXT, displayName: 'Chief of Staff' } })
    let answer: (view: CompanyAIView) => void = () => undefined

    const panel = await companyProgressThread([companyLine('$line', 'Reading the board.', turn)])
    const { companyDesktop, emit, snapshot } = panel.opened

    // Both agents are already channel members: no membership change will follow the reassignment.
    const joined: MatrixSnapshot = {
      ...snapshot,
      rooms: snapshot.rooms.map(room => ({
        ...room,
        participants: [...(room.participants ?? []), { userId: NEXT, membership: 'join' }]
      }))
    }

    emit(joined)
    await waitFor(() => expect(panel.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading the board.'))
    const reads = companyDesktop.readAI.mock.calls.length

    companyDesktop.readAI.mockImplementation(() => new Promise<CompanyAIView>(resolve => {
      answer = resolve
    }))

    const thread = joined.threads![0]!

    const nextLine = {
      ...companyLine('$next', 'Planning the launch.', nextTurn, { sender: NEXT, timestamp: 30 }),
      thread: true as const, threadRootId: '$ask', replyTo: '$ask'
    }

    emit({ ...joined, threads: [{ ...thread, replies: [...thread.replies, nextLine], replyCount: 2, lastActivityAt: 30 }] })

    // The stranger's marker asks the platform again at once, and until it answers no line is drawn as one.
    await waitFor(() => expect(companyDesktop.readAI.mock.calls.length).toBeGreaterThan(reads))
    await waitFor(() => expect(panel.querySelector('[data-matrix-agent-working]')).toBeNull())
    expect(panel.querySelector('[data-matrix-message-id="$line"]')?.textContent).toContain('Reading the board.')

    // The platform names the new agent: its line is the working line; the old one's is a plain message.
    await act(async () => answer(reassigned))
    await waitFor(() => expect(panel.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Planning the launch.'))
    expect(panel.querySelector('[data-matrix-message-id="$line"]')?.textContent).toContain('Reading the board.')
    expect(panel.querySelector('[data-matrix-message-id="$next"]')).toBeNull()
  })

  it('re-reads the channel binding every half minute while markers show, and stops trusting an answer older than a minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })

    const turn = companyTurn({ kind: 'channel', channelId: binding.channelId }, '!launch:test', aiView().agent.principal, '$ask')
    const panel = await companyProgressThread([companyLine('$line', 'Reading the board.', turn)])
    const { companyDesktop } = panel.opened

    await waitFor(() => expect(panel.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading the board.'))
    const reads = companyDesktop.readAI.mock.calls.length

    // The quiet re-read answers as before: the line stays drawn throughout.
    await act(async () => void vi.advanceTimersByTime(30_000))
    await waitFor(() => expect(companyDesktop.readAI.mock.calls.length).toBeGreaterThan(reads))
    expect(panel.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading the board.')

    // The platform stops answering: the last answer ages out at a minute and the line is no longer drawn.
    companyDesktop.readAI.mockImplementation(() => new Promise<CompanyAIView>(() => undefined))
    await act(async () => void vi.advanceTimersByTime(30_000))
    expect(panel.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading the board.')
    await act(async () => void vi.advanceTimersByTime(31_000))
    await waitFor(() => expect(panel.querySelector('[data-matrix-agent-working]')).toBeNull())
    expect(panel.querySelector('[data-matrix-message-id="$line"]')?.textContent).toContain('Reading the board.')
  })

  it('hides a channel line three quiet heartbeats after its newest revision, by a timer, and expired is not done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })

    const start = Date.now()
    const turn = companyTurn({ kind: 'channel', channelId: binding.channelId }, '!launch:test', aiView().agent.principal, '$ask')

    const panel = await companyProgressThread([
      companyLine('$line', 'Reading the board.', { ...turn, revisedAt: start })
    ])

    const { emit, snapshot } = panel.opened

    await waitFor(() => expect(panel.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading the board.'))

    // Nothing arrives: once the newest revision is older than 540000 ms the line is gone, by its own timer. Time passes
    // a minute at a time, as in an open window, so the workspace's minute re-read keeps Team Space admission current
    // (one 9-minute jump is a sleeping Mac, which closes every transcript until the directory answers again).
    while (Date.now() < start + 540_001) {
      await act(async () => void vi.advanceTimersByTime(Math.min(60_000, start + 540_001 - Date.now())))
    }
    await waitFor(() => expect(panel.querySelector('[data-matrix-agent-working]')).toBeNull())
    // Hidden, not finished: no transcript row, and nothing the user could read as done.
    expect(panel.querySelector('[data-matrix-message-id="$line"]')).toBeNull()

    // Expiry never ends the turn: a newer revision of the same tuple shows it again.
    const thread = snapshot.threads![0]!

    const heartbeat = {
      ...companyLine('$line', 'Still reading the board.', { ...turn, revision: 1, revisedAt: Date.now() }, {
        progress: { profile: 'atum.agent-turns/1.6', scope: 'company', phase: 'working', kind: 'heartbeat', revision: 1 }
      }),
      thread: true as const, threadRootId: '$ask', replyTo: '$ask'
    }

    emit({ ...snapshot, threads: [{ ...thread, replies: [heartbeat] }] })
    await waitFor(() => expect(panel.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Still reading the board.'))
  })

  it('hides the private Chief of Staff’s line three quiet heartbeats after its newest revision, never as done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.spyOn(window.document, 'hasFocus').mockReturnValue(true)

    const adapter = playgroundCompanyDesktopAdapter()

    const companyDesktop = {
      ...adapter,
      readPrivateCosCapability: vi.fn(async () => privateCapability),
      readPrivateCos: vi.fn(async () => privateView),
      ensurePrivateCos: vi.fn(async () => privateView),
      readPrivateCosReceipt: vi.fn(async () => {throw new Error('not used')}),
      stopPrivateCos: vi.fn(async () => {throw new Error('not used')})
    }

    const { emit, view } = fixture(undefined, 'en', undefined, vi.fn(async () => null), undefined,
      companyWorkspaceWithChannel('!launch:test', undefined, COMPANY), undefined, { companyDesktop })

    await screen.findByRole('button', { name: /Google/ })

    const start = Date.now()

    const turn = {
      ...companyTurn(
        { kind: 'private', memberPrincipal: MEMBER_PRINCIPAL, membershipIncarnation: INCARNATION },
        PRIVATE_ROOM,
        privateView.state === 'ready' ? privateView.binding.agentPrincipal : '',
        '$question'
      ),
      revisedAt: start
    }

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      companyWorkspaceEnabled: true,
      roomId: PRIVATE_ROOM,
      rooms: [privateRoom],
      members: [
        { userId: '@owner:test', name: 'You', membership: 'join', canRemove: false },
        { userId: COS, name: 'Chief of Staff', membership: 'join', canRemove: false }
      ],
      messages: [
        message('$question', 'Plan the launch', { sender: '@owner:test', own: true, timestamp: 5 }),
        companyLine('$line', 'Reading the board.', turn)
      ]
    })

    await waitFor(() =>
      expect(view.container.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Reading the board.'))

    await act(async () => void vi.advanceTimersByTime(start + 540_001 - Date.now()))
    await waitFor(() => expect(view.container.querySelector('[data-matrix-agent-working]')).toBeNull())
    // Hidden only: no row for it, and no answer is implied (the question still waits for one).
    expect(view.container.querySelector('[data-matrix-message-id="$line"]')).toBeNull()
    expect(view.container.querySelector('[data-matrix-message-id="$question"]')).toBeTruthy()
  })

  it('shows the private Chief of Staff working in its room, bound to the platform pair', async () => {
    vi.spyOn(window.document, 'hasFocus').mockReturnValue(true)

    const adapter = playgroundCompanyDesktopAdapter()

    const companyDesktop = {
      ...adapter,
      readPrivateCosCapability: vi.fn(async () => privateCapability),
      readPrivateCos: vi.fn(async () => privateView),
      ensurePrivateCos: vi.fn(async () => privateView),
      readPrivateCosReceipt: vi.fn(async () => {throw new Error('not used')}),
      stopPrivateCos: vi.fn(async () => {throw new Error('not used')})
    }

    const { emit, view } = fixture(undefined, 'vi', undefined, vi.fn(async () => null), undefined,
      companyWorkspaceWithChannel('!launch:test', undefined, COMPANY), undefined, { companyDesktop })

    await screen.findByRole('button', { name: /Google/ })

    const turn = companyTurn(
      { kind: 'private', memberPrincipal: MEMBER_PRINCIPAL, membershipIncarnation: INCARNATION },
      PRIVATE_ROOM,
      privateView.state === 'ready' ? privateView.binding.agentPrincipal : '',
      '$question'
    )

    const snapshot: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      companyWorkspaceEnabled: true,
      roomId: PRIVATE_ROOM,
      rooms: [privateRoom],
      members: [
        { userId: '@owner:test', name: 'You', membership: 'join', canRemove: false },
        { userId: COS, name: 'Chief of Staff', membership: 'join', canRemove: false }
      ],
      messages: [
        message('$question', 'Plan the launch', { sender: '@owner:test', own: true, timestamp: 5 }),
        companyRemark('$remark', 'Để mình xem bảng công việc trước.', turn),
        companyLine('$line', 'Đang đọc bảng công việc.', turn)
      ]
    }

    emit(snapshot)

    const working = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-matrix-agent-working]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(working.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Đang đọc bảng công việc.')
    expect(working.getAttribute('aria-label')).toBe('Trợ lý Alpha đang soạn tin…')
    expect(view.container.querySelector('[data-matrix-message-id="$remark"]')).toBeTruthy()

    // A later message of the agent (another task's final, a Stop line) never clears this turn's line.
    emit({ ...snapshot, messages: [...snapshot.messages,
      message('$other-answer', 'Done with the other question.', { sender: COS, timestamp: 30 }),
      message('$stopped', 'Stopped.', { sender: COS, notice: true, timestamp: 40 })] })
    await waitFor(() => expect(view.container.querySelector('[data-matrix-message-id="$other-answer"]')).toBeTruthy())
    expect(view.container.querySelector('[data-matrix-progress-line]')?.textContent).toBe('Đang đọc bảng công việc.')

    // A personal interim flag from the bound agent, without the 1.6 identity, is a plain message.
    emit({ ...snapshot, messages: [...snapshot.messages,
      message('$personal', 'Một phút nhé.', { sender: COS, interim: true, timestamp: 35 })] })
    await waitFor(() => expect(view.container.querySelector('[data-matrix-message-id="$personal"]')).toBeTruthy())

    // Its publisher's cleanup (the line redacted) ends it; the remark stays history.
    emit({ ...snapshot, messages: [
      ...snapshot.messages.filter(entry => entry.id !== '$line'),
      message('$line', '', { sender: COS, notice: true, redacted: true, timestamp: 20 })
    ] })
    await waitFor(() => expect(view.container.querySelector('[data-matrix-agent-working]')).toBeNull())
    expect(view.container.querySelector('[data-matrix-message-id="$remark"]')).toBeTruthy()
  })

  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // server sends it, projected by the SDK and by main, opened from the workspace and sent to, end to end.
  it('opens the private Chief of Staff from the workspace as the company’s chat, never the person’s own assistant', async () => {
    const OWNER = '@owner:test'
    const RAYMOND = '@raymond:test'
    const client = createClient({ baseUrl: 'https://matrix.test', userId: OWNER })
    const sdkRoom = new Room(PRIVATE_ROOM, client, OWNER)

    const state = (type: string, content: object, stateKey = '', sender = MANAGER) =>
      new MatrixEvent({ type, state_key: stateKey, sender, room_id: PRIVATE_ROOM, content, origin_server_ts: 1_762_560_000_000 })

    sdkRoom.currentState.setStateEvents([
      state(EventType.RoomCreate, { creator: MANAGER, room_version: '11', type: MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE }),
      state(EventType.RoomName, { name: 'Chief of Staff' }),
      state('io.atum.company_private_cos', {
        v: 1,
        classification: 'company_private_cos',
        companyId: COMPANY,
        membershipIncarnation: INCARNATION,
        executorId: EXECUTOR,
        attemptId: '00000000-0000-4000-8000-b99b2567070e'
      }),
      state(EventType.RoomJoinRules, { join_rule: 'invite' }),
      state(EventType.RoomHistoryVisibility, { history_visibility: 'joined' }),
      state(EventType.RoomPowerLevels, privateRoom.powerLevels!),
      state(EventType.RoomMember, { membership: 'join', displayname: 'You' }, OWNER, OWNER),
      state(EventType.RoomMember, { membership: 'join', displayname: 'Chief of Staff' }, COS, COS)
    ])
    sdkRoom.updateMyMembership('join')

    // The person's own default assistant, with its own private room beside the company's.
    const agents = [{ principal: 'raymond-principal', userId: RAYMOND }]

    const raymondRoom: MatrixRoom = {
      id: '!raymond:test',
      name: 'Raymond',
      membership: 'join',
      encrypted: false,
      plainAgent: true,
      roomType: MATRIX_ASSISTANT_ROOM_TYPE,
      participants: [{ userId: OWNER, membership: 'join' }, { userId: RAYMOND, membership: 'join' }]
    }

    const projected = assistantRooms(
      [conversationRoom(client, sdkRoom), raymondRoom],
      { userId: RAYMOND, deviceId: 'RAYMOND' },
      agents,
      OWNER
    )

    const cosRoom = projected.find(room => room.id === PRIVATE_ROOM)!

    expect(cosRoom).toMatchObject({ assistant: false, companyPrivateCos: { companyId: COMPANY } })
    expect(cosRoom.agentPrincipal).toBeUndefined()
    expect(projected.find(room => room.id === raymondRoom.id)).toMatchObject({ assistant: true, agentPrincipal: 'raymond-principal' })

    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const adapter = playgroundCompanyDesktopAdapter()

    const companyDesktop = {
      ...adapter,
      readAI: vi.fn(async () => aiView()),
      readPrivateCosCapability: vi.fn(async () => privateCapability),
      readPrivateCos: vi.fn(async () => privateView),
      ensurePrivateCos: vi.fn(async () => privateView),
      readPrivateCosReceipt: vi.fn(async () => {throw new Error('not used')}),
      stopPrivateCos: vi.fn(async () => {throw new Error('not used')})
    }

    const command = vi.fn(async () => null)

    const { bridge, emit, view } = fixture(undefined, 'en', undefined, command, undefined,
      companyWorkspaceWithChannel('!launch:test', undefined, COMPANY), undefined, { companyDesktop })

    await screen.findByRole('button', { name: 'Continue with Google' })

    const signedIn: MatrixSnapshot = {
      ...signedOut,
      state: 'ready',
      identity: { userId: OWNER, deviceId: 'OWNER' },
      companyWorkspaceEnabled: true,
      assistant: { userId: RAYMOND, deviceId: 'RAYMOND' },
      agents: [{
        principal: 'raymond-principal', userId: RAYMOND, deviceId: 'RAYMOND', name: 'Raymond', isDefault: true,
        ready: true, hermes: 'ready', atumModel: true, answering: 'cloud'
      }],
      hermes: 'ready',
      roomId: '!launch:test',
      rooms: [
        {
          id: '!launch:test', name: 'launch', membership: 'join', encrypted: false, roomType: MATRIX_COMPANY_CHANNEL_TYPE,
          companyChannel: binding,
          participants: [{ userId: OWNER, membership: 'join' }, { userId: COS, membership: 'join' }]
        },
        ...projected
      ],
      members: [
        { userId: OWNER, name: 'You', membership: 'join', canRemove: false },
        { userId: COS, name: 'Chief of Staff', membership: 'join', canRemove: false }
      ],
      messages: []
    }

    emit(signedIn)
    await screen.findByRole('textbox', { name: COMPOSER })

    // The workspace's Chief of Staff row opens the platform-bound room.
    const row = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-company-private-cos-row][data-company-private-cos-state="ready"]')
      expect(found).toBeTruthy()

      return found!
    })

    fireEvent.click(within(row).getByRole('button', { name: 'Alpha Assistant' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: PRIVATE_ROOM }))

    emit({
      ...signedIn,
      roomId: PRIVATE_ROOM,
      messages: [message('$greeting', 'Hi, I’m your Chief of Staff at Alpha.', { sender: COS })]
    })

    const composer = await screen.findByRole('textbox', { name: 'Message Alpha Assistant' })
    await screen.findByText('Hi, I’m your Chief of Staff at Alpha.')

    const header = view.container.querySelector<HTMLElement>('[data-matrix-header-identity]')!
    await waitFor(() => expect(header.querySelector('[data-matrix-private-cos-title]')?.textContent).toBe('Alpha Assistant'))
    expect(header.querySelector('[data-matrix-private-cos-face]')).toBeTruthy()
    expect(header.textContent).not.toMatch(/Raymond|Chat ·/)
    expect(header.querySelector('[data-matrix-header-card]')).toBeNull()
    expect(screen.queryByText(/not connected to your current assistant/)).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Message Raymond' })).toBeNull()
    // The company's menu, not the personal chat's (no rename, delete or block of the Chief of Staff).
    expect(view.container.querySelector('[data-matrix-private-cos-menu]')).toBeTruthy()
    expect(view.container.querySelector('[data-matrix-chat-menu="header"]')).toBeNull()

    fireEvent.change(composer, { target: { value: 'Please help with the launch plan' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'send', roomId: PRIVATE_ROOM, body: 'Please help with the launch plan',
      transactionId: TXN
    }))
    expect(bridge.sendAssistant).not.toHaveBeenCalled()
    // The ordinary send names the Chief of Staff: the SDK's own recipient rule on this very room.
    expect(companyPrivateCosRecipient(sdkRoom, OWNER)).toBe(COS)

    // An older main that still labels the room as the person's assistant changes nothing on screen.
    emit({
      ...signedIn,
      roomId: PRIVATE_ROOM,
      rooms: signedIn.rooms.map(room => room.id === PRIVATE_ROOM
        ? { ...room, assistant: true, agentPrincipal: 'raymond-principal' }
        : room),
      messages: [message('$greeting', 'Hi, I’m your Chief of Staff at Alpha.', { sender: COS })]
    })
    await screen.findByRole('textbox', { name: 'Message Alpha Assistant' })
    expect(view.container.querySelector('[data-matrix-header-identity]')!.textContent).not.toMatch(/Raymond|Chat ·/)
    expect(screen.queryByText(/not connected to your current assistant/)).toBeNull()
  })

  it('keeps a restored stale private-CoS selection unmounted when the platform view is denied', async () => {
    const base = playgroundCompanyDesktopAdapter()

    const companyDesktop = {
      ...base,
      readPrivateCosCapability: vi.fn(async () => {throw new Error('denied')}),
      readPrivateCos: vi.fn(async () => {throw new Error('denied')}),
      ensurePrivateCos: vi.fn(async () => {throw new Error('denied')}),
      readPrivateCosReceipt: vi.fn(async () => {throw new Error('not used')}),
      stopPrivateCos: vi.fn(async () => {throw new Error('not used')})
    }

    const { emit, view } = fixture(
      undefined,
      'en',
      undefined,
      vi.fn(async () => null),
      undefined,
      companyWorkspaceWithChannel('!launch:test', undefined, COMPANY),
      undefined,
      { companyDesktop }
    )

    await screen.findByRole('button', { name: 'Continue with Google' })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      companyWorkspaceEnabled: true,
      roomId: PRIVATE_ROOM,
      rooms: [{
        ...privateRoom,
        companyPrivateCos: {
          ...privateRoom.companyPrivateCos!,
          membershipIncarnation: '00000000-0000-4000-8000-574a85d37f85'
        }
      }],
      members: [
        { userId: '@owner:test', name: 'You', membership: 'join', canRemove: false },
        { userId: COS, name: 'Chief of Staff', membership: 'join', canRemove: false }
      ],
      messages: [message('$stale-private', 'restored private transcript secret', { sender: COS })]
    })

    await waitFor(() => expect(companyDesktop.readPrivateCosCapability).toHaveBeenCalledWith(COMPANY))
    expect(screen.queryByText('restored private transcript secret')).toBeNull()
    expect(screen.queryByRole('textbox', { name: COMPOSER })).toBeNull()
    expect(view.container.querySelector('[data-matrix-failure]')).toBeNull()
  })

  it('keeps exact, malformed and platform-bound private-CoS claims out of Personal global search', async () => {
    const { emit } = fixture()
    await screen.findByRole('button', { name: 'Continue with Google' })

    const privateClaimBase = {
      ...privateRoom,
      membership: 'join'
    }

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      rooms: [
        { ...privateClaimBase, id: '!exact-private:test', name: 'Leak exact private' },
        {
          ...privateClaimBase,
          id: '!malformed-private:test',
          name: 'Leak malformed private',
          companyPrivateCos: undefined,
          companyPrivateCosClaim: true
        },
        {
          ...privateClaimBase,
          id: '!bound-private:test',
          name: 'Leak bound private',
          companyPrivateCos: undefined,
          companyPrivateCosBound: true
        }
      ],
      roomId: null
    })

    fireEvent.change(screen.getByRole('textbox', { name: 'Search everything' }), {
      target: { value: 'Leak' }
    })

    expect(screen.queryByRole('button', { name: 'Leak exact private' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Leak malformed private' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Leak bound private' })).toBeNull()
  })

  it('turns a public channel message into a task that links back, keeping the person in the chat', async () => {
    const { companyDesktop, view } = await openChannel(aiView())

    const actions = await waitFor(() => {
      const found = view.container.querySelector<HTMLButtonElement>(
        '[data-matrix-message-id="$quote"] [data-matrix-report-message]'
      )

      expect(found).toBeTruthy()

      return found!
    })

    fireEvent.keyDown(actions, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Turn into task' }))

    await waitFor(() => expect(companyDesktop.commandBoard).toHaveBeenCalledOnce())
    const [companyId, command, version] = companyDesktop.commandBoard.mock.calls[0]!
    expect(companyId).toBe(COMPANY)
    expect(version).toBe('1.1')
    expect(command).toMatchObject({ operation: 'create', title: 'Send the quote before Friday' })
    expect((command as { description: string }).description).toMatch(/^atum:\/\/message\/v1\//)

    const receipt = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-company-board-capture-added]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(receipt.textContent).toBe('Added to Board · Open task')
    expect(companySpacePreferences(`@owner:test:OWNER\u0000${COMPANY}`).tab).toBe('chat')

    fireEvent.click(within(receipt).getByRole('button', { name: 'Open task' }))
    await waitFor(() => expect(companySpacePreferences(`@owner:test:OWNER\u0000${COMPANY}`).tab).toBe('board'))
  })
})

describe('app bot composer nudge chips (atum.chat-chips/1)', () => {
  // Deliberately an app this client has never heard of: the strip must not depend on which app.
  const zephyr: AppDescriptor = {
    app: 'zephyr-99',
    app_id: '00000000-0000-4000-8000-00000000c991',
    app_version_id: '00000000-0000-4000-8000-00000000c992',
    name: { en: 'Zephyr' },
    subtitle: null,
    description: null,
    icon: null,
    accent: null,
    affiliation: 'first_party',
    verified: true,
    verification: 'official',
    availability: 'available',
    roster_default: true,
    roster_order: 0,
    supported_modes: [],
    matrix_room_context: 'addressed_only',
    has_surface: false,
    link: { mode: 'none', state: 'never_linked' },
    bot: {
      v: 1,
      user_id: '@app-zephyr-99:test',
      handle: 'zephyr_bot',
      display_name: 'Zephyr',
      avatar: { url: 'data:image/png;base64,cG9ydHJhaXQ=', sha256: 'a'.repeat(64) },
      device_generation: 1,
      device: { device_id: 'ZEPHYR_1', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
      state: 'active',
      groups: false,
      consent: 'accepted',
      disclosure_version: 1,
      open_route_id: 'chat',
      open_shared_memory: false,
      purchase_route_id: 'chat',
      transport_mode: 'bot_api'
    }
  } as AppDescriptor

  const replyChip = {
    instance_id: 'chip_zephyrzephyrzephyr01',
    id: 'checkin',
    kind: 'reply' as const,
    label: 'Daily check-in',
    text: 'Run my daily check-in',
    tone: 'accent' as const,
    expires_at: Date.now() + 3_600_000,
    dismissible: true
  }

  function chipsFixture(encrypted: boolean, command = vi.fn<MatrixUiBridge['command']>(async () => null)) {
    const f = fixture(undefined, 'en', undefined, command)
    const botChips = vi.fn(async () => ({ profile: 'atum.chat-chips/1' as const, revision: 1, cleared: false, chips: [replyChip] }))
    const botChipsDismiss = vi.fn(async () => ({ kind: 'dismissed' as const, revision: 2 }))

    f.bridge.apps = {
      menu: vi.fn(async () => ({ app: zephyr, routes: [], actions: [] }) as MatrixAppMenu),
      send: vi.fn(),
      botChips,
      botChipsDismiss,
      onReturn: () => () => {},
      view: {
        open: vi.fn(async () => ({ viewId: 'native-zephyr' })),
        close: vi.fn(async () => ({ ok: true as const })),
        setVisibility: vi.fn(async () => ({ ok: true as const })),
        setBounds: vi.fn(async () => ({ ok: true as const })),
        focus: vi.fn(async () => ({ ok: true as const })),
        reload: vi.fn(async () => ({ ok: true as const })),
        onState: () => () => {}
      }
    } as unknown as MatrixUiBridge['apps']

    const room: MatrixRoom = {
      id: '!zephyr:test',
      name: 'Zephyr',
      membership: 'join',
      encrypted,
      direct: true,
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: zephyr.bot!.user_id, membership: 'join' }
      ]
    }

    return { f, command, botChips, botChipsDismiss, room }
  }

  function emitDm(f: ReturnType<typeof fixture>, room: MatrixRoom, messages: MatrixMessage[] = []) {
    return f.emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'OWNER' },
      apps: { state: 'ready', apps: [zephyr], connections: {} },
      rooms: [room],
      roomId: room.id,
      members: [
        { userId: '@owner:test', name: 'Owner', membership: 'join', canRemove: false },
        { userId: zephyr.bot!.user_id, name: 'Zephyr', membership: 'join', canRemove: false }
      ],
      messages,
      typing: []
    })
  }

  it('shows the strip in a plain bot DM; a reply chip fills the box and never sends; typing hides it', async () => {
    const { f, command, botChips, room } = chipsFixture(false)
    await screen.findByRole('button', { name: 'Continue with Google' })
    await emitDm(f, room)

    const strip = await screen.findByRole('group', { name: 'Suggested actions' })
    expect(botChips).toHaveBeenCalledWith(zephyr.app_id, room.id)

    fireEvent.click(within(strip).getByRole('button', { name: 'Daily check-in' }))
    const box = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement
    await waitFor(() => expect(box.value).toBe('Run my daily check-in'))
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send' }))
    // A non-empty draft: the strip steps aside.
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Suggested actions' })).toBeNull())
  })

  it('keeps the strip mounted through a send in flight (no dock-height blip), and a tap waits the send out', async () => {
    let sent!: (eventId: string) => void
    const kinds: string[] = []

    const { f, command, room } = chipsFixture(
      false,
      vi.fn<MatrixUiBridge['command']>(async input => {
        kinds.push(input.kind)

        return input.kind === 'send' ? new Promise(resolve => (sent = resolve)) : null
      })
    )

    // The bot's latest answer offers one inline reply: tapping it sends with the box empty.
    const botId = '33333333-3333-4333-8333-3333333333aa'

    const content = {
      msgtype: 'm.text',
      body: 'Pick one',
      'io.atum.bot_api': { version: 'io.atum.bot_api/1', bot_id: botId, public_message_id: 7 },
      'io.atum.bot_api.rich': {
        version: 'io.atum.bot_api.rich/1',
        bot_id: botId,
        public_message_id: 7,
        keyboard: [[{ kind: 'reply', label: 'Yes please', text: 'Yes please' }]]
      }
    }

    const botAnswer: MatrixMessage = {
      id: '$pick',
      sender: zephyr.bot!.user_id,
      body: 'Pick one',
      timestamp: 1,
      own: false,
      encrypted: false,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false,
      botApi: parseBotApiMessage({ sender: zephyr.bot!.user_id, own: false, content, formattedBody: undefined, richContent: content })
    }

    await screen.findByRole('button', { name: 'Continue with Google' })
    await emitDm(f, room, [botAnswer])
    const strip = await screen.findByRole('group', { name: 'Suggested actions' })
    const box = screen.getByRole('textbox', { name: COMPOSER }) as HTMLTextAreaElement

    fireEvent.click(await screen.findByRole('button', { name: 'Yes please' }))
    await waitFor(() => expect(kinds).toContain('send'))
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ kind: 'send', body: 'Yes please' }))

    // In flight: the strip is the same node, still there.
    expect(screen.getByRole('group', { name: 'Suggested actions' })).toBe(strip)

    // A tap mid-send does nothing (it could race the send in flight).
    fireEvent.click(within(strip).getByRole('button', { name: 'Daily check-in' }))
    expect(box.value).toBe('')

    await act(async () => sent('$yes'))
    // Settled: never unmounted and remounted, and a tap fills the box again.
    expect(screen.getByRole('group', { name: 'Suggested actions' })).toBe(strip)
    expect(kinds.filter(kind => kind === 'send')).toHaveLength(1)
    fireEvent.click(within(strip).getByRole('button', { name: 'Daily check-in' }))
    await waitFor(() => expect(box.value).toBe('Run my daily check-in'))
  })

  it('hides a dismissed chip at once and confirms it against the read revision', async () => {
    const { f, botChipsDismiss, room } = chipsFixture(false)
    await screen.findByRole('button', { name: 'Continue with Google' })
    await emitDm(f, room)

    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss suggestion' }))
    expect(screen.queryByRole('group', { name: 'Suggested actions' })).toBeNull()
    expect(botChipsDismiss).toHaveBeenCalledWith(zephyr.app_id, {
      roomId: room.id,
      instanceId: replyChip.instance_id,
      expectedRevision: 1
    })
  })

  it('never reads or shows chips in an encrypted bot DM', async () => {
    const { f, botChips, room } = chipsFixture(true)
    await screen.findByRole('button', { name: 'Continue with Google' })
    await emitDm(f, room)

    await screen.findByRole('textbox', { name: COMPOSER })
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    expect(botChips).not.toHaveBeenCalled()
    expect(screen.queryByRole('group', { name: 'Suggested actions' })).toBeNull()
  })
})

describe('Personal Contacts in the Chats roster (REQ-CONTACT-MANAGEMENT-01)', () => {
  const contactsBridge = (list: NonNullable<MatrixUiBridge['contacts']>['list']) => ({
    list: vi.fn(list),
    read: vi.fn(async () => ({ outcome: 'unavailable' as const })),
    save: vi.fn(async () => ({ outcome: 'unavailable' as const })),
    update: vi.fn(async () => ({ outcome: 'unavailable' as const })),
    remove: vi.fn(async () => ({ outcome: 'unavailable' as const }))
  })

  it('shows no Contacts entry while the platform flag is OFF', async () => {
    const contacts = contactsBridge(async () => ({ outcome: 'not_found' as const }))
    const { emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, { contacts })
    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } })
    await screen.findByRole('button', { name: 'Account: owner' })

    await waitFor(() => expect(contacts.list).toHaveBeenCalledWith({ userId: '@owner:test', deviceId: 'D' }))
    expect(window.document.querySelector('[data-atum-personal-contacts]')).toBeNull()
  })

  // Owner 2026-12-14: the Contacts book sits leftmost in the roster's foot; the search row keeps only Search and New.
  it('puts Contacts leftmost in the roster’s foot once the signed-in account’s book answers', async () => {
    const contacts = contactsBridge(async () => ({ outcome: 'ok' as const, bookRevision: 0, contacts: [] }))
    const { emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, { contacts })
    emit({ ...signedOut, state: 'ready', identity: { userId: '@owner:test', deviceId: 'D' } })

    const entry = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-atum-roster-foot] [data-atum-personal-contacts]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(window.document.querySelector('[data-atum-search-actions] [data-atum-personal-contacts]')).toBeNull()
    expect(entry.closest('[data-atum-roster-foot]')!.querySelector('button')).toBe(entry)
    fireEvent.click(entry)

    const dialog = await screen.findByRole('dialog', { name: 'Contacts' })
    expect(within(dialog).getByText('No saved contacts yet')).toBeTruthy()
  })

  // Owner 2026-12-14: Contacts and Add contacts are icons on the foot's left; the Chat sliders stay bottom-right.
  it('lays the roster foot out as Contacts, Add contacts, then the sliders anchored bottom-right', async () => {
    const contacts = contactsBridge(async () => ({ outcome: 'ok' as const, bookRevision: 0, contacts: [] }))
    const aliases = { request: vi.fn(async () => ({ ok: false })) } as unknown as NonNullable<MatrixUiBridge['aliases']>
    const { emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, { aliases, contacts })
    emit({ ...signedOut, state: 'ready', domainEnabled: true, identity: { userId: '@owner:test', deviceId: 'D' } })

    const foot = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-atum-roster-foot]')
      expect(found?.querySelector('[data-atum-personal-contacts]')).toBeTruthy()
      return found!
    })
    const kinds = [...foot.querySelectorAll('button')].map(button => button.hasAttribute('data-atum-personal-contacts') ? 'contacts'
      : button.hasAttribute('data-atum-roster-add-contacts') ? 'add contacts'
        : button.hasAttribute('data-atum-screen-preferences') ? 'sliders' : '?')
    expect(kinds).toEqual(['contacts', 'add contacts', 'sliders'])
    const searchRow = window.document.querySelector<HTMLElement>('[data-atum-search-actions]')!
    expect(searchRow.querySelector('[data-atum-roster-add-contacts], [data-atum-screen-preferences], [data-atum-personal-contacts]')).toBeNull()

    fireEvent.click(within(foot).getByRole('button', { name: 'Add contacts' }))
    expect(await screen.findByRole('dialog', { name: 'Add contacts' })).toBeTruthy()
  })

  it('closes an open Contacts dialog when switching to Work and hides the button on a Store app', async () => {
    const contacts = contactsBridge(async () => ({ outcome: 'ok' as const, bookRevision: 0, contacts: [] }))
    const workState = {
      view: 'ready' as const,
      protons: 'ok' as const,
      guest: { src: 'about:blank#work', partition: 'persist:atum-work-test' }
    }
    const work = {
      getSurfaceMode: vi.fn(async () => null),
      setSurfaceMode: vi.fn(async () => {}),
      onSurfaceModeChanged: vi.fn(() => () => {}),
      read: vi.fn(async () => workState),
      subscribe: vi.fn((listener: (state: unknown) => void) => {
        listener(workState)

        return () => {}
      }),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      readAgentPlans: vi.fn(async () => ({ published: true, plans: {}, selection: null }))
    } as unknown as NonNullable<MatrixUiBridge['work']>
    const app: AppDescriptor = {
      app: 'moon',
      app_id: '00000000-0000-4000-8000-11e594f48195',
      app_version_id: '00000000-0000-4000-8000-e79acd97ac88',
      name: { en: 'Moon' },
      subtitle: null,
      description: null,
      icon: null,
      accent: null,
      affiliation: 'first_party',
      verified: true,
      verification: 'official',
      availability: 'available',
      roster_default: true,
      roster_order: 0,
      supported_modes: [],
      matrix_room_context: 'addressed_only',
      has_surface: true,
      has_history: true,
      link: { mode: 'external_account', state: 'never_linked' }
    }
    const { emit } = fixture(undefined, 'en', undefined, undefined, undefined, undefined, undefined, {
      contacts,
      work
    })
    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'D' },
      apps: { state: 'ready', apps: [app], connections: {} }
    })

    const entry = await waitFor(() => {
      const found = window.document.querySelector<HTMLElement>('[data-atum-roster-foot] [data-atum-personal-contacts]')
      expect(found).not.toBeNull()
      return found!
    })
    fireEvent.click(entry)
    expect(await screen.findByRole('dialog', { name: 'Contacts' })).toBeTruthy()

    // Switching to Work closes the open Contacts dialog immediately.
    act(() => setWorkActive(true))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Contacts' })).toBeNull())

    // Returning to Chats restores Contacts; opening a Store app hides the button and closes any dialog.
    act(() => setWorkActive(false))
    await waitFor(() =>
      expect(window.document.querySelector('[data-atum-roster-foot] [data-atum-personal-contacts]')).not.toBeNull()
    )

    emit({
      ...signedOut,
      state: 'ready',
      identity: { userId: '@owner:test', deviceId: 'D' },
      apps: { state: 'ready', apps: [app], connections: {} },
      destination: { kind: 'app', appId: app.app_id }
    })
    await waitFor(() => expect(window.document.querySelector('[data-atum-personal-contacts]')).toBeNull())
  })
})
