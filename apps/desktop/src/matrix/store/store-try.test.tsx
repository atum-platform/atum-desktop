import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  type ThreadMessageLike,
  useExternalStoreRuntime
} from '@assistant-ui/react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../../shared/matrix-assistant-room'
import type { MatrixStoreItem } from '../../../shared/matrix-store'
import { $matrixPetHatchRequest } from '../pet/hatch-request'

import {
  $matrixStoreDraft,
  MatrixStoreDraftSeed,
  matrixStoreHatchAction,
  matrixStoreTryAction,
  matrixStoreTryRoom
} from './store-try'

afterEach(() => {
  cleanup()
  $matrixStoreDraft.set(null)
  $matrixPetHatchRequest.set(null)
  Reflect.deleteProperty(window, 'atumMatrix')
})

const OWNER = '@owner:test'
const ATUM = '@atum:test'
const MOON = '@moon:test'
const ATUM_ID = '00000000-0000-4000-8000-8bf0ba5bdf79'
const MOON_ID = '00000000-0000-4000-8000-141ebcee2e7f'

function room(id: string, agent: string, principal: string, lastActiveAt: number): MatrixRoom {
  return {
    id,
    name: id,
    membership: 'join',
    encrypted: true,
    roomType: MATRIX_ASSISTANT_ROOM_TYPE,
    agentPrincipal: principal,
    lastActiveAt,
    participants: [
      { userId: OWNER, membership: 'join' },
      { userId: agent, membership: 'join' }
    ]
  }
}

const snapshot: MatrixSnapshot = {
  state: 'ready',
  identity: { userId: OWNER, deviceId: 'D' },
  assistant: { userId: ATUM, deviceId: 'A' },
  rooms: [
    room('!atum-old:test', ATUM, 'agent-atum', 1),
    room('!atum-new:test', ATUM, 'agent-atum', 5),
    room('!moon:test', MOON, 'agent-moon', 3)
  ],
  roomId: null,
  messages: [],
  error: null,
  agents: [
    {
      principal: 'agent-atum',
      userId: ATUM,
      assistantId: ATUM_ID,
      isDefault: true,
      ready: true,
      hermes: 'ready',
      atumModel: true
    },
    {
      principal: 'agent-moon',
      userId: MOON,
      assistantId: MOON_ID,
      name: 'Moon',
      isDefault: false,
      ready: true,
      hermes: 'ready',
      atumModel: true
    }
  ]
}

const skill = {
  kind: 'skill',
  itemId: 'skill/trip-planner',
  tryPrompt: { en: 'Plan a weekend in Đà Lạt.', vi: 'Lên kế hoạch cuối tuần ở Đà Lạt.' }
} as unknown as MatrixStoreItem

describe('Try it now', () => {
  it('tries a skill in the newest chat with the assistant that has it, and never picks a chat room for a pet', () => {
    expect(matrixStoreTryRoom(snapshot, skill, MOON_ID)).toBe('!moon:test')
    expect(matrixStoreTryRoom(snapshot, skill, ATUM_ID)).toBe('!atum-new:test')
    expect(matrixStoreTryRoom(snapshot, { kind: 'pet' }, MOON_ID)).toBeNull()
  })

  it('offers nothing when that assistant has no chat yet', () => {
    expect(matrixStoreTryRoom({ ...snapshot, rooms: [] }, skill, MOON_ID)).toBeNull()
    expect(matrixStoreTryAction({ ...snapshot, rooms: [] }, skill, MOON_ID, 'en')).toBeNull()
  })

  it('opens the chat and leaves the example, unsent, for its composer', async () => {
    const command = vi.fn(async () => null)
    window.atumMatrix = { command } as unknown as typeof window.atumMatrix

    matrixStoreTryAction(snapshot, skill, MOON_ID, 'vi')!()
    expect($matrixStoreDraft.get()).toEqual({ roomId: '!moon:test', text: 'Lên kế hoạch cuối tuần ở Đà Lạt.' })
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'select', roomId: '!moon:test' }))
  })

  it('tries a pet in Work by starting a visit and selecting the bundled pet, without touching assistant chats', async () => {
    const petItem = {
      kind: 'pet',
      itemId: 'pet/mochi',
      tryPrompt: { en: 'Try Mochi', vi: 'Thử Mochi' }
    } as unknown as MatrixStoreItem

    expect(matrixStoreTryAction(snapshot, petItem, MOON_ID, 'en')).toBeNull()

    const open = vi.fn(async () => {})
    const beginPetVisit = vi.fn(async () => ({ startedAt: '2026-12-06T00:00:00Z', endsAt: '2026-12-06T00:30:00Z', serverTime: '2026-12-06T00:00:00Z' }))
    const readPet = vi.fn(async () => ({
      freshness: 'current' as const,
      selection: {
        owner: 'owner-1',
        revision: 4,
        pet: { ref: { kind: 'bundled' as const, slug: 'gigi' as const }, enabled: true, scale: 1.2 },
        provenance: 'explicit' as const,
        access: 'visiting' as const,
        visitEndsAt: '2026-12-06T00:30:00Z',
        serverTime: '2026-12-06T00:00:00Z'
      },
      roaming: false,
      sprite: null,
      standIn: false
    }))
    const writePet = vi.fn(async () => ({
      freshness: 'current' as const,
      selection: {
        owner: 'owner-1',
        revision: 5,
        pet: { ref: { kind: 'bundled' as const, slug: 'mochi' as const }, enabled: true, scale: 1.2 },
        provenance: 'explicit' as const,
        access: 'visiting' as const,
        visitEndsAt: '2026-12-06T00:30:00Z',
        serverTime: '2026-12-06T00:00:01Z'
      },
      roaming: false,
      sprite: null,
      standIn: false
    }))
    const command = vi.fn(async () => null)

    window.atumMatrix = {
      command,
      work: { open, beginPetVisit, readPet, writePet }
    } as unknown as typeof window.atumMatrix

    const action = matrixStoreTryAction(snapshot, petItem, MOON_ID, 'en')
    expect(action).not.toBeNull()
    action!()

    await waitFor(() => expect(open).toHaveBeenCalledOnce())
    await waitFor(() => expect(beginPetVisit).toHaveBeenCalledOnce())
    await waitFor(() =>
      expect(writePet).toHaveBeenCalledWith(4, {
        ref: { kind: 'bundled', slug: 'mochi' },
        enabled: true,
        scale: 1.2
      })
    )
    expect(command).not.toHaveBeenCalled()
  })

  it('P1-7: opens standalone Work pet hatch request without navigating to any assistant chat room', () => {
    const command = vi.fn(async () => null)
    window.atumMatrix = { command, pets: {} } as unknown as typeof window.atumMatrix

    // Works even with rooms: [] (no assistant chat rooms at all).
    const withScope = { ...snapshot, rooms: [], petScope: 'account:1' }
    const describeAction = matrixStoreHatchAction(withScope, 'describe')
    expect(describeAction).not.toBeNull()
    describeAction!()
    expect($matrixPetHatchRequest.get()).toEqual({ scope: 'account:1', agent: 'agent-atum' })
    expect(command).not.toHaveBeenCalled()

    const photoAction = matrixStoreHatchAction(withScope, 'photo')
    photoAction!()
    expect($matrixPetHatchRequest.get()).toEqual({ scope: 'account:1', agent: 'agent-atum', choosePhoto: true })
    expect(command).not.toHaveBeenCalled()
  })
})

function Composer({ roomId }: { roomId: string }) {
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages: [],
    convertMessage: message => message,
    onNew: async () => {}
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <MatrixStoreDraftSeed roomId={roomId} />
      <ComposerPrimitive.Root>
        <ComposerPrimitive.Input aria-label="Message" data-slot="composer-rich-input" />
      </ComposerPrimitive.Root>
    </AssistantRuntimeProvider>
  )
}

describe('the composer seed', () => {
  it('puts the draft for its own chat in the box once, and leaves another chat’s draft alone', async () => {
    render(<Composer roomId="!moon:test" />)

    act(() => $matrixStoreDraft.set({ roomId: '!atum-new:test', text: 'Not for Moon' }))
    expect((screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement).value).toBe('')
    expect($matrixStoreDraft.get()).not.toBeNull()

    act(() => $matrixStoreDraft.set({ roomId: '!moon:test', text: 'Plan a weekend in Đà Lạt.' }))
    await waitFor(() =>
      expect((screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement).value).toBe(
        'Plan a weekend in Đà Lạt.'
      )
    )
    expect($matrixStoreDraft.get()).toBeNull()
  })
})
