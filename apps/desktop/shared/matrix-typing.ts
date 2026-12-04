export interface MatrixTypingMemberLike {
  membership?: string | null
  typing?: boolean
  userId: string
}

export interface MatrixTypingRoomLike {
  getMembers(): readonly MatrixTypingMemberLike[]
  getMyMembership(): string
}

/**
 * Joined-room native `m.typing` user IDs, excluding the signed-in owner and ignored users.
 * Returns `[]` whenever this account is not currently joined to the room.
 */
export function matrixRoomTypingUserIds(
  room: MatrixTypingRoomLike | undefined,
  ownUserId: string,
  ignored: ReadonlySet<string>
): string[] {
  if (!room || room.getMyMembership() !== 'join') {
    return []
  }

  const typing: string[] = []

  for (const member of room.getMembers()) {
    if (member.typing && member.membership === 'join' && member.userId !== ownUserId && !ignored.has(member.userId)) {
      typing.push(member.userId)
    }
  }

  return typing
}
