import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { AppDescriptor } from '../../shared/app-catalog'
import type { MatrixRoom } from '../../shared/matrix'

import { $matrixAppFaceUsers, bindMatrixAppFacesFromSnapshot, matrixAppFaceUsers, matrixRoomAvatarFace } from './avatar-face'
import { MatrixMemberAvatar } from './member-avatar'

const OWNER = '@owner:test'
const BOT = '@app-river:test'
const MARKED_BOT = '@app-ledger:test'
const PERSON = '@linh:test'

afterEach(() => {
  cleanup()
  $matrixAppFaceUsers.set(new Map())
})

function catalogApp(userId: string, accent: string | null): Pick<AppDescriptor, 'bot' | 'accent'> {
  return { accent, bot: { user_id: userId } as NonNullable<AppDescriptor['bot']> }
}

function direct(id: string, other: string, extra: Partial<MatrixRoom> = {}): MatrixRoom {
  return {
    id,
    name: id,
    membership: 'join',
    encrypted: true,
    direct: true,
    participants: [
      { userId: OWNER, membership: 'join' },
      { userId: other, membership: 'join' }
    ],
    ...extra
  }
}

const snapshot = {
  apps: { state: 'ready' as const, apps: [catalogApp(BOT, '#2c8078')] as AppDescriptor[], connections: {} },
  rooms: [
    direct('!ledger:test', MARKED_BOT, { appBot: { appId: 'ledger-app', botUserId: MARKED_BOT } }),
    direct('!linh:test', PERSON)
  ]
}

describe('the one avatar shape rule', () => {
  it('knows apps from the catalog’s chat identities and the SDK’s bot-chat markers, never from people', () => {
    const users = matrixAppFaceUsers(snapshot)

    expect(users.get(BOT)).toBe('#2c8078')
    expect(users.has(MARKED_BOT)).toBe(true)
    expect(users.has(PERSON)).toBe(false)
    expect(users.has(OWNER)).toBe(false)
  })

  it('gives a chat the app face only for an app’s one-to-one chat, never a person’s or a group', () => {
    const users = matrixAppFaceUsers(snapshot)

    expect(matrixRoomAvatarFace(snapshot.rooms[0]!, users)).toBe('app')
    expect(matrixRoomAvatarFace(direct('!river:test', BOT), users)).toBe('app')
    expect(matrixRoomAvatarFace(snapshot.rooms[1]!, users)).toBeUndefined()

    const group = { ...direct('!group:test', BOT), direct: false }
    expect(matrixRoomAvatarFace(group, users)).toBeUndefined()
  })

  it('draws an app’s member face as a squircle on its accent, and a person’s as a circle', () => {
    bindMatrixAppFacesFromSnapshot(snapshot)

    const view = render(
      <>
        <MatrixMemberAvatar className="size-9" id={BOT} name="River" />
        <MatrixMemberAvatar className="size-9" id={PERSON} name="Linh" />
      </>
    )

    const app = view.container.querySelector<HTMLElement>(`[data-person-avatar="${BOT}"]`)!
    const person = view.container.querySelector<HTMLElement>(`[data-person-avatar="${PERSON}"]`)!
    expect(app.getAttribute('data-face')).toBe('app')
    expect(app.style.getPropertyValue('--atum-face-accent')).toBe('#2c8078')
    expect(person.hasAttribute('data-face')).toBe(false)
    expect(person.style.getPropertyValue('--atum-face-accent')).toBe('')
  })

  it('keeps the same set when a snapshot names the same apps', () => {
    bindMatrixAppFacesFromSnapshot(snapshot)
    const first = $matrixAppFaceUsers.get()
    bindMatrixAppFacesFromSnapshot({ ...snapshot, rooms: [...snapshot.rooms] })

    expect($matrixAppFaceUsers.get()).toBe(first)
  })
})
