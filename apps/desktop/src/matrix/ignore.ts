import { type AccountDataEvents, EventType, type MatrixClient, type Room } from 'matrix-js-sdk'

import { readAccountDataFromServer } from './account-data-http'

export function matrixInvitationSender(client: MatrixClient, room: Room): string | undefined {
  if (room.getMyMembership() !== 'invite') {
    return undefined
  }

  const self = client.getSafeUserId()
  const event = room.currentState.getStateEvents(EventType.RoomMember, self)
  const sender = event?.getSender()

  return event?.getContent().membership === 'invite' && sender && sender !== self && /^@[^:\s]+:[^\s]+$/u.test(sender)
    ? sender
    : undefined
}

/** Projection only: the SDK retains history and the homeserver owns membership. */
export function ignoredInvitation(client: MatrixClient, room: Room, ignored?: ReadonlySet<string>): boolean {
  const inviter = matrixInvitationSender(client, room)

  return Boolean(inviter && (ignored ? ignored.has(inviter) : client.isUserIgnored(inviter)))
}

/** Standard SDK HTTP/auth + account-data API, not a new ignore store/protocol. */
export async function changeIgnoredUser(client: MatrixClient, userId: string, ignored: boolean, active: () => boolean) {
  if (userId === client.getUserId()) {
    throw new Error('matrix_ignore_self')
  }

  // getAccountDataFromServer uses the sync cache after initial sync. Read the
  // server here so a second local edit cannot overwrite an unreceived echo.
  // Matrix account data is still last-write-wins across devices, not CAS.
  const raw = await readAccountDataFromServer<AccountDataEvents[EventType.IgnoredUserList]>(
    client,
    EventType.IgnoredUserList
  )
  const content = raw === undefined ? { ignored_users: {} } : raw

  if (
    !content ||
    typeof content !== 'object' ||
    !content.ignored_users ||
    typeof content.ignored_users !== 'object' ||
    Array.isArray(content.ignored_users)
  ) {
    throw new Error('matrix_ignore_invalid_account_data')
  }

  const users = { ...content.ignored_users }

  if (!active()) {
    throw new Error('matrix_sdk_stopped')
  }

  if (ignored) {
    users[userId] = {}
  } else {
    delete users[userId]
  }

  // No application retry or indefinite wait for sync echo. Snapshot state stays
  // SDK-owned; an acknowledged write does not fabricate a local account event.
  await client.setAccountDataRaw(EventType.IgnoredUserList, { ignored_users: users })
}
