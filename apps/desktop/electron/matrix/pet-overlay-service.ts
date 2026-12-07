import { randomUUID } from 'node:crypto'

import type { MatrixPetOverlayAction, MatrixPetOverlaySnapshot } from '../../shared/matrix-pet-overlay'
import type { WorkAttentionSnapshot } from '../../shared/matrix-work'
import { workPetChatRef, type WorkPetView } from '../../shared/matrix-work-pet'
import { petChatAnswered, petChatUnsaved } from '../../shared/pet-chat-thread'
import type {
  AtumPetChatHistoryResult,
  AtumPetChatRef,
  AtumPetChatResult,
  AtumPetChatTurn
} from '../../shared/pet-chat/atum-pet-chat'
import { petChatCommand } from '../../shared/pet-engine/chat-action'
import type { PetSignals } from '../../shared/pet-engine/types'

import { type MatrixPetOverlayData, type MatrixPetOverlayHost, MatrixPetOverlays } from './pet-overlay'
import type { MatrixPetDisplay } from './pet-overlay-preferences'

/** Derives the pop-out pet's work pose from WorkHost's live attention counts. */
export function workSignalForAttention(attention: WorkAttentionSnapshot | null | undefined): PetSignals['work'] {
  if (!attention) {
    return 'idle'
  }

  if (attention.waiting > 0) {
    return 'waiting'
  }

  if ((attention.working ?? 0) > 0) {
    return 'working'
  }

  return 'idle'
}

export interface MatrixPetOverlayContext {
  accountKey: string
  scope: string
  locale: MatrixPetOverlaySnapshot['locale']
  reducedMotion: boolean
  dark?: boolean
  attention?: WorkAttentionSnapshot | null
}

export interface MatrixPetOverlayPorts {
  context(): MatrixPetOverlayContext | undefined
  read(): Promise<WorkPetView>
  /** Pet-scoped companion chat; the overlay never names a room or agent. */
  chat(input: {
    ref: AtumPetChatRef
    message_id: string
    message: string
    locale: MatrixPetOverlayContext['locale']
  }): Promise<AtumPetChatResult>
  history(ref: AtumPetChatRef): Promise<AtumPetChatHistoryResult>
  action(action: MatrixPetOverlayAction): Promise<void>
}

interface Binding {
  scope: string
  view: WorkPetView
  ref: AtumPetChatRef
  recent: AtumPetChatTurn[]
  /** Every turn answered while this overlay is bound; what the history lacks is shown, never stored. */
  session: AtumPetChatTurn[]
  reply?: { text: string; at: number }
  refreshing?: boolean
}

function sameChatRef(left: AtumPetChatRef, right: AtumPetChatRef): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

/** Joins the window registry to the owner-level Work pet reader, Work attention, and companion chat. */
export class MatrixPetOverlayService {
  readonly windows: MatrixPetOverlays
  private readonly bindings = new Map<string, Binding>()
  private timer?: ReturnType<typeof setInterval>
  private epoch = 0
  private disposed = false
  private readonly pending = new Map<string, object>()

  constructor(
    private readonly ports: MatrixPetOverlayPorts,
    private readonly display: MatrixPetDisplay,
    host: Omit<MatrixPetOverlayHost, 'submit' | 'action' | 'restore' | 'remember'>
  ) {
    this.windows = new MatrixPetOverlays({
      ...host,
      restore: key => display.position(key),
      remember: (key, point) => display.remember(key, point),
      submit: (key, text) => this.submit(key, text),
      action: (key, action) => {
        this.current(key)

        return ports.action(action)
      }
    })
    this.windows.setShowReplyExcerpt(display.read().showReplyExcerpt)
  }

  readPreferences() {
    return this.display.read()
  }

  writePreferences(value: unknown) {
    const preferences = this.display.write(value)
    this.windows.setShowReplyExcerpt(preferences.showReplyExcerpt)

    return preferences
  }

  async open(target?: { scope?: string }) {
    const context = this.ports.context()

    if (
      this.disposed ||
      !context ||
      (target?.scope !== undefined && target.scope !== context.scope)
    ) {
      throw new Error('matrix_pet_overlay_unavailable')
    }

    const key = JSON.stringify([context.accountKey, 'work'])
    const epoch = this.epoch
    const request = {}
    this.pending.set(key, request)
    let view: WorkPetView

    try {
      view = await this.ports.read()
    } catch (error) {
      if (this.pending.get(key) === request) {
        this.pending.delete(key)
      }

      throw error
    }

    const currentRequest = this.pending.get(key) === request

    if (currentRequest) {
      this.pending.delete(key)
    }

    if (
      !currentRequest ||
      this.epoch !== epoch ||
      this.ports.context()?.scope !== context.scope
    ) {
      throw new Error('matrix_pet_overlay_unavailable')
    }

    const ref = workPetChatRef(view)

    if (!ref) {
      throw new Error('matrix_pet_overlay_unavailable')
    }

    const existing = this.bindings.get(key)

    const binding: Binding =
      existing && existing.scope === context.scope && sameChatRef(existing.ref, ref)
        ? { ...existing, view }
        : {
            scope: context.scope,
            view,
            ref,
            recent: [],
            session: []
          }

    const data = this.data(binding)
    this.bindings.set(key, binding)

    try {
      this.windows.open({ ...data, agentKey: key })
    } catch (error) {
      if (!existing) {
        this.bindings.delete(key)
      }

      throw error
    }

    if (!existing || !sameChatRef(existing.ref, ref)) {
      void this.loadHistory(key, binding)
    }

    this.observe()
    this.timer ??= setInterval(() => {
      this.observe()

      for (const [eachKey, each] of this.bindings) {
        void this.refresh(eachKey, each)
      }
    }, 15_000)
  }

  /** Re-reads the Work pet right away (e.g., after a Hide, Size, or Pet change in Settings/Work). */
  sync() {
    for (const [key, binding] of this.bindings) {
      void this.refresh(key, binding)
    }
  }

  observe() {
    for (const [key, binding] of this.bindings) {
      if (!this.windows.has(key)) {
        this.bindings.delete(key)

        continue
      }

      try {
        this.current(key)
        this.windows.update({ ...this.data(binding), agentKey: key })
      } catch {
        this.windows.close(key)
        this.bindings.delete(key)
      }
    }

    if (!this.bindings.size) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }

  clear() {
    this.epoch += 1
    this.pending.clear()
    clearInterval(this.timer)
    this.timer = undefined

    for (const key of this.bindings.keys()) {
      this.windows.close(key)
    }

    this.bindings.clear()
  }

  dispose() {
    this.disposed = true
    this.clear()
    this.windows.dispose()
  }

  private current(key: string) {
    const binding = this.bindings.get(key)
    const context = this.ports.context()

    if (!binding || !context || context.scope !== binding.scope || !this.windows.has(key)) {
      throw new Error('matrix_pet_overlay_unavailable')
    }

    return { binding, context }
  }

  private data(binding: Binding): Omit<MatrixPetOverlayData, 'agentKey'> {
    const context = this.ports.context()
    const until = binding.view.visitEndsAt ?? binding.view.selection.visitEndsAt

    if (
      !context ||
      context.scope !== binding.scope ||
      !binding.view.sprite?.enabled ||
      (until && Date.parse(until) <= Date.now())
    ) {
      throw new Error('matrix_pet_overlay_unavailable')
    }

    return {
      sprite: binding.view.sprite,
      dark: context.dark,
      locale: context.locale,
      reducedMotion: context.reducedMotion,
      work: workSignalForAttention(context.attention),
      recent: binding.recent,
      unsaved: petChatUnsaved(binding.recent, binding.session),
      reply: binding.reply
    }
  }

  private async loadHistory(key: string, binding: Binding) {
    try {
      const result = await this.ports.history(binding.ref)

      if (!result.ok || this.bindings.get(key) !== binding) {
        return
      }

      this.current(key)
      binding.recent = result.history.recent
      this.windows.update({ ...this.data(binding), agentKey: key })
    } catch {
      /* History is a convenience; the composer still works without it. */
    }
  }

  private async refresh(key: string, binding: Binding) {
    if (binding.refreshing) {
      return
    }

    binding.refreshing = true

    try {
      const view = await this.ports.read()

      if (this.bindings.get(key) !== binding) {
        return
      }

      this.current(key)
      const nextRef = workPetChatRef(view)

      if (!nextRef || !view.sprite?.enabled) {
        this.windows.close(key)
        this.bindings.delete(key)

        return
      }

      if (!sameChatRef(binding.ref, nextRef)) {
        // Replace the binding object rather than mutating in place so any in-flight `submit()` or
        // `loadHistory()` for the previous pet fails its `current.binding !== binding` check and
        // never leaks into the newly active pet's chat history or reply bubble.
        const replaced: Binding = {
          scope: binding.scope,
          view,
          ref: nextRef,
          recent: [],
          session: []
        }

        this.bindings.set(key, replaced)
        void this.loadHistory(key, replaced)
        this.windows.update({ ...this.data(replaced), agentKey: key })

        return
      }

      binding.view = view
      this.windows.update({ ...this.data(binding), agentKey: key })
    } catch {
      if (this.bindings.get(key) === binding) {
        this.windows.close(key)
        this.bindings.delete(key)
      }
    } finally {
      binding.refreshing = false
    }
  }

  private async submit(key: string, text: string) {
    const { binding, context } = this.current(key)
    const sentAt = new Date().toISOString()

    const result = await this.ports.chat({
      ref: binding.ref,
      message_id: randomUUID(),
      message: text,
      locale: context.locale
    })

    const current = this.current(key)

    if (current.binding !== binding) {
      throw new Error('matrix_pet_overlay_unavailable')
    }

    if (result.ok !== true) {
      throw new Error(result.code)
    }

    // `reply` is the answer; `recent` is only the pet's stored history, which a first chat or
    // the platform's fallback leaves without this exchange. Show the answer either way.
    binding.recent = result.reply.recent
    binding.session = petChatAnswered(
      binding.session,
      { text, at: sentAt },
      { text: result.reply.reply, at: new Date().toISOString() }
    )
    binding.reply = { text: result.reply.reply, at: Date.now() }
    this.windows.update({ ...this.data(binding), agentKey: key })
    const command = petChatCommand(result.reply.action)

    if (command) {
      this.windows.applyCommand(key, command)
    }
  }
}
