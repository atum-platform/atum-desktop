import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { MATRIX_COMPANY_CHANNEL_TYPE, MATRIX_COMPANY_CONVERSATION_TYPE } from '../../shared/matrix-company-channel-room'
import { MATRIX_NOTES_SELF_ROOM_TYPE, type MatrixNotesSelfScopeSnapshot } from '../../shared/matrix-notes-self'

const KEY = 'atum.desktop.lastTeamSpaceRoom.v1'
const LAST_CHAT = 'atum.desktop.lastChatByAccount.v1'
const owner = { userId: '@owner:test', deviceId: 'DEVICE' }

const scope = (roomId: string): MatrixNotesSelfScopeSnapshot =>
  ({ state: 'ready', roomId, duplicates: [], quarantinedRoomIds: [], retiredRoomIds: [], pointerWritable: true }) as MatrixNotesSelfScopeSnapshot

const personal = { id: '!linh:test', name: 'Linh', membership: 'join', direct: true, encrypted: true } as MatrixRoom

const channelA = {
  id: '!launch:test', name: 'launch', membership: 'join', encrypted: false, roomType: MATRIX_COMPANY_CHANNEL_TYPE,
  companyChannel: { companyId: 'company-a', channelId: 'channel-a' }
} as MatrixRoom

const dmB = {
  id: '!dm:test', name: 'Mai', membership: 'join', encrypted: true, roomType: MATRIX_COMPANY_CONVERSATION_TYPE,
  companyConversation: { companyId: 'company-b', conversationId: 'conversation-b' }
} as MatrixRoom

const companyNotes = {
  id: '!company-notes:test', name: 'You', membership: 'join', encrypted: false, roomType: MATRIX_NOTES_SELF_ROOM_TYPE
} as MatrixRoom

const personalNotes = { ...companyNotes, id: '!personal-notes:test' } as MatrixRoom

const snapshot = (rooms: MatrixRoom[] = [personal, channelA, dmB, companyNotes, personalNotes]) =>
  ({
    identity: owner,
    rooms,
    agents: [],
    notesSelf: { ...scope(personalNotes.id), companies: { 'company-a': scope(companyNotes.id) } }
  }) as unknown as MatrixSnapshot

/** A fresh window: the module, and so its atom, loads again from what the last run stored. */
async function relaunch() {
  vi.resetModules()

  return import('./screen-selection')
}

afterEach(() => {
  window.localStorage.removeItem(KEY)
  window.localStorage.removeItem(LAST_CHAT)
})

// REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10): each screen keeps its own room.
describe('Team Space’s own last room', () => {
  it('names Team Space’s rooms, a company’s notes included, and leaves Chat’s (personal notes too) alone', async () => {
    const { matrixTeamSpaceRoomCompanyId, matrixTeamSpaceSelection } = await relaunch()
    const state = snapshot()

    expect([channelA, dmB, companyNotes].map(room => matrixTeamSpaceSelection(room, state))).toEqual([true, true, true])
    expect([personal, personalNotes].map(room => matrixTeamSpaceSelection(room, state))).toEqual([false, false])
    expect([channelA, dmB, companyNotes].map(room => matrixTeamSpaceRoomCompanyId(room, state))).toEqual([
      'company-a',
      'company-b',
      'company-a'
    ])
  })

  it('restores the room per company, survives a relaunch, and per account', async () => {
    const first = await relaunch()
    first.rememberMatrixTeamSpaceRoom(owner.userId, 'company-a', channelA.id)
    first.rememberMatrixTeamSpaceRoom(owner.userId, 'company-b', dmB.id)
    first.rememberMatrixTeamSpaceRoom('@other:test', 'company-a', companyNotes.id)

    const next = await relaunch()
    const state = snapshot()

    expect(next.matrixTeamSpaceRoomToOpen(state, 'company-a')).toBe(channelA.id)
    expect(next.matrixTeamSpaceRoomToOpen(state, 'company-b')).toBe(dmB.id)
    // No company on screen yet: the most recent one.
    expect(next.matrixTeamSpaceRoomToOpen(state)).toBe(dmB.id)
    // Another company's room is never a stand-in, and nothing remembered leaves Team Space on its home.
    expect(next.matrixTeamSpaceRoomToOpen(state, 'company-c')).toBeUndefined()
    expect(next.matrixTeamSpaceRoomToOpen({ ...state, identity: { userId: '@new:test', deviceId: 'X' } })).toBeUndefined()
  })

  // Sol R1 P1 #2: the company switcher asks this first, so a company's DM or notes survives a switch away and back.
  it('restores a company’s notes or DM, not just a channel, for the company switched back to', async () => {
    const { matrixTeamSpaceRoomToOpen, rememberMatrixTeamSpaceRoom } = await relaunch()
    rememberMatrixTeamSpaceRoom(owner.userId, 'company-a', companyNotes.id)
    rememberMatrixTeamSpaceRoom(owner.userId, 'company-b', dmB.id)

    expect(matrixTeamSpaceRoomToOpen(snapshot(), 'company-a')).toBe(companyNotes.id)
    expect(matrixTeamSpaceRoomToOpen(snapshot(), 'company-b')).toBe(dmB.id)
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}')[`${owner.userId}\ncompany-a`]).toBe(companyNotes.id)
  })

  it('never restores a room left, gone, or one that is not Team Space’s', async () => {
    const { matrixTeamSpaceRoomToOpen, rememberMatrixTeamSpaceRoom } = await relaunch()
    rememberMatrixTeamSpaceRoom(owner.userId, 'company-a', channelA.id)

    expect(matrixTeamSpaceRoomToOpen(snapshot([personal, { ...channelA, membership: 'leave' }]), 'company-a')).toBeUndefined()
    expect(matrixTeamSpaceRoomToOpen(snapshot([personal]), 'company-a')).toBeUndefined()

    rememberMatrixTeamSpaceRoom(owner.userId, 'company-a', personal.id)
    expect(matrixTeamSpaceRoomToOpen(snapshot(), 'company-a')).toBeUndefined()
  })

  it('keeps Chat’s last chat off a company’s notes room', async () => {
    vi.resetModules()
    const lastChat = await import('./last-chat')
    const state = { ...snapshot(), rooms: [companyNotes, personal] } as MatrixSnapshot

    // A stored notes room (written by an older build) is not Chat's to open.
    lastChat.rememberMatrixLastChat(owner.userId, companyNotes.id)
    expect(lastChat.matrixRememberedChat(state)).toBeUndefined()
    expect(lastChat.matrixChatRoomToOpen(state, { anyConversation: true })).toBe(personal.id)
  })
})
