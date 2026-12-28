import { act, cleanup, render, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ComposerSurface as ComposerSurfaceType } from '@/app/chat/composer/composer-surface'
import type { MarkdownContent as MarkdownContentType } from '@/components/assistant-ui/markdown-surface'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'

import { MatrixApp } from './app'
import type { MatrixRosterConversations as MatrixRosterConversationsType } from './roster-conversations'

const renderCounts = vi.hoisted(() => ({
  composer: 0,
  roster: 0,
  markdownByText: new Map<string, number>()
}))

vi.mock('@/app/chat/composer/composer-surface', async importOriginal => {
  const actual = await importOriginal<{ ComposerSurface: typeof ComposerSurfaceType }>()

  return {
    ...actual,
    ComposerSurface: (props: ComponentProps<typeof ComposerSurfaceType>) => {
      renderCounts.composer++

      return <actual.ComposerSurface {...props} />
    }
  }
})

vi.mock('./roster-conversations', async importOriginal => {
  const actual = await importOriginal<{ MatrixRosterConversations: typeof MatrixRosterConversationsType }>()

  return {
    ...actual,
    MatrixRosterConversations: (props: ComponentProps<typeof MatrixRosterConversationsType>) => {
      renderCounts.roster++

      return <actual.MatrixRosterConversations {...props} />
    }
  }
})

vi.mock('@/components/assistant-ui/markdown-surface', async importOriginal => {
  const actual = await importOriginal<{ MarkdownContent: typeof MarkdownContentType }>()

  return {
    ...actual,
    MarkdownContent: (props: ComponentProps<typeof MarkdownContentType>) => {
      renderCounts.markdownByText.set(props.text, (renderCounts.markdownByText.get(props.text) ?? 0) + 1)

      return <actual.MarkdownContent {...props} />
    }
  }
})

function makeRoom(id: string, overrides: Partial<MatrixRoom> = {}): MatrixRoom {
  return {
    id,
    name: `Room ${id}`,
    membership: 'join',
    direct: true,
    encrypted: false,
    assistant: false,
    unread: false,
    unreadNotifications: 0,
    lastActiveAt: 1_000,
    ...overrides
  }
}

function makeMessage(id: string, overrides: Partial<MatrixMessage> = {}): MatrixMessage {
  return {
    id,
    sender: '@linh:test',
    own: false,
    encrypted: false,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false,
    body: `Message ${id}`,
    timestamp: 1_000,
    ...overrides
  }
}

function createTestBridge(initialSnapshot: MatrixSnapshot) {
  let listener: ((snapshot: MatrixSnapshot) => void) | null = null
  let current = initialSnapshot

  const bridge: MatrixUiBridge = {
    snapshot: vi.fn(async () => current),
    subscribe: vi.fn(fn => {
      listener = fn

      return () => {
        if (listener === fn) {
          listener = null
        }
      }
    }),
    command: vi.fn(async () => null),
    signIn: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    connectHermes: vi.fn(async () => {}),
    cancelTurn: vi.fn(async () => {}),
    setupAssistant: vi.fn(async () => ({ state: 'ready' as const })),
    openTopUp: vi.fn(async () => {}),
    windowFacts: vi.fn(async () => ({
      platform: 'darwin',
      isFullscreen: false,
      windowButtonPosition: null,
      overlayWidth: 0
    })),
    subscribeWindow: vi.fn(() => () => {}),
    setWindowMode: vi.fn(async () => {}),
    replyToPrompt: vi.fn(async () => {}),
    verifyDevice: vi.fn(async () => ({ ok: true as const })),
    readFileAttachment: vi.fn(async () => ({ ok: false as const, error: 'unavailable' }))
  } as unknown as MatrixUiBridge

  const emit = (next: MatrixSnapshot) => {
    current = next
    act(() => {
      listener?.(next)
    })
  }

  return { bridge, emit }
}

function baseSnapshot(overrides: Partial<MatrixSnapshot> = {}): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId: '@me:test', deviceId: 'DEV1' },
    roomId: '!open:test',
    rooms: [
      makeRoom('!open:test', { name: 'Linh' }),
      makeRoom('!other:test', { name: 'Minh' })
    ],
    members: [
      { userId: '@me:test', name: 'Me', membership: 'join', canRemove: false },
      { userId: '@linh:test', name: 'Linh', membership: 'join', canRemove: false }
    ],
    messages: [
      makeMessage('$m1', { body: 'Older alpha message', timestamp: 1_000 }),
      makeMessage('$m2', { body: 'Older beta message', timestamp: 2_000 }),
      makeMessage('$m3', { body: 'Own latest', own: true, sender: '@me:test', timestamp: 3_000 })
    ],
    error: null,
    ...overrides
  }
}

describe('MatrixApp render isolation (W1-3)', () => {
  beforeEach(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class {
        disconnect() {}
        observe() {}
        unobserve() {}
      } as unknown as typeof ResizeObserver
    }

    renderCounts.composer = 0
    renderCounts.roster = 0
    renderCounts.markdownByText.clear()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn()
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('does not re-render MatrixComposer, MatrixRoster, or MatrixEventMessageBubble on unrelated presence, sync status, room badge, or human typing updates', async () => {
    const initial = baseSnapshot()
    const { bridge, emit } = createTestBridge(initial)
    window.atumMatrix = bridge

    const view = render(<MatrixApp />)

    await waitFor(() => {
      expect(view.container.querySelector('[data-matrix-message-id="$m1"]')).toBeTruthy()
      expect(view.container.querySelector('[data-matrix-message-id="$m2"]')).toBeTruthy()
      // Rows mount with escaped text before the real Markdown renderer is ready.
      expect(renderCounts.markdownByText.get('Older alpha message')).toBeGreaterThan(0)
      expect(renderCounts.markdownByText.get('Older beta message')).toBeGreaterThan(0)
    }, { timeout: 10_000 })

    // Let startup/initial effects settle, then snapshot baseline render counts.
    await act(async () => {
      await Promise.resolve()
    })

    const composerBefore = renderCounts.composer
    const rosterBefore = renderCounts.roster
    const m1Before = renderCounts.markdownByText.get('Older alpha message') ?? 0
    const m2Before = renderCounts.markdownByText.get('Older beta message') ?? 0

    expect(composerBefore).toBeGreaterThan(0)
    expect(rosterBefore).toBeGreaterThan(0)
    expect(m1Before).toBeGreaterThan(0)
    expect(m2Before).toBeGreaterThan(0)

    // 1. Ephemeral presence update: ZERO re-renders in composer, roster, or message bubbles.
    emit(
      baseSnapshot({
        presence: {
          users: [{ userId: '@linh:test', state: 'online' }]
        }
      })
    )

    expect(renderCounts.composer).toBe(composerBefore)
    expect(renderCounts.roster).toBe(rosterBefore)
    expect(renderCounts.markdownByText.get('Older alpha message')).toBe(m1Before)
    expect(renderCounts.markdownByText.get('Older beta message')).toBe(m2Before)

    // 2. Background sync status update (`degraded` / `cacheOnly`): ZERO re-renders in composer, roster, or bubbles.
    emit(baseSnapshot({ degraded: true, cacheOnly: true }))

    expect(renderCounts.composer).toBe(composerBefore)
    expect(renderCounts.roster).toBe(rosterBefore)
    expect(renderCounts.markdownByText.get('Older alpha message')).toBe(m1Before)
    expect(renderCounts.markdownByText.get('Older beta message')).toBe(m2Before)

    // 3. Unread badge + preview + typing in ANOTHER room: roster updates, composer and message bubbles do NOT.
    emit(
      baseSnapshot({
        rooms: [
          makeRoom('!open:test', { name: 'Linh' }),
          makeRoom('!other:test', {
            name: 'Minh',
            unread: true,
            unreadNotifications: 4,
            firstLine: 'Ping from Minh',
            lastActiveAt: 9_999,
            typing: ['@minh:test']
          })
        ]
      })
    )

    expect(renderCounts.roster).toBeGreaterThan(rosterBefore)
    expect(renderCounts.composer).toBe(composerBefore)
    expect(renderCounts.markdownByText.get('Older alpha message')).toBe(m1Before)
    expect(renderCounts.markdownByText.get('Older beta message')).toBe(m2Before)

    // 4. Typing in the open human room: typing indicator appears, while composer and message bubbles do NOT re-render.
    emit(baseSnapshot({ typing: ['@linh:test'] }))

    await waitFor(() => {
      expect(view.container.querySelector('[data-matrix-typing-bubble]')).toBeTruthy()
    })

    expect(renderCounts.composer).toBe(composerBefore)
    expect(renderCounts.markdownByText.get('Older alpha message')).toBe(m1Before)
    expect(renderCounts.markdownByText.get('Older beta message')).toBe(m2Before)

    // 5. Read receipt (`readBy`) on own latest message ($m3): composer and earlier bubbles ($m1, $m2) do NOT re-render.
    emit(
      baseSnapshot({
        messages: [
          makeMessage('$m1', { body: 'Older alpha message', timestamp: 1_000 }),
          makeMessage('$m2', { body: 'Older beta message', timestamp: 2_000 }),
          makeMessage('$m3', {
            body: 'Own latest',
            own: true,
            sender: '@me:test',
            timestamp: 3_000,
            readBy: ['@linh:test']
          })
        ]
      })
    )

    expect(renderCounts.composer).toBe(composerBefore)
    expect(renderCounts.markdownByText.get('Older alpha message')).toBe(m1Before)
    expect(renderCounts.markdownByText.get('Older beta message')).toBe(m2Before)
  })
})
