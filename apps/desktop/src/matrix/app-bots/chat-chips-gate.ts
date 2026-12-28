import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixRoom } from '../../../shared/matrix'

export interface ChatChipsRoomGate {
  app: AppDescriptor | undefined
  room: Pick<MatrixRoom, 'encrypted' | 'encryptionPending' | 'assistant' | 'membership' | 'direct'>
  thread: boolean
  accountReady: boolean
}

export const chatChipsRoomEligible = ({ accountReady, app, room, thread }: ChatChipsRoomGate) => Boolean(
  accountReady && app?.bot && app.availability === 'available' && app.bot.state === 'active' &&
  room.direct && room.membership === 'join' && room.encrypted === false && !room.encryptionPending && !room.assistant && !thread
)

export interface ChatChipsComposerGate { composerReady: boolean; mode: boolean; voice: boolean; draft: string; staged: boolean }
export const chatChipsComposerIdle = (g: ChatChipsComposerGate) => g.composerReady && !g.mode && !g.voice && g.draft.length === 0 && !g.staged

let loaded = false
let lastAccountKey: string | null | undefined

export function markChatChipsLoaded(): string | null | undefined {
  loaded = true

  return lastAccountKey
}

export function retainChatChipsAccountLazy(accountKey: string | null): void {
  lastAccountKey = accountKey

  if (loaded) {
    void import('./chat-chips').then(module => module.retainChatChipsAccount(accountKey))
  }
}
