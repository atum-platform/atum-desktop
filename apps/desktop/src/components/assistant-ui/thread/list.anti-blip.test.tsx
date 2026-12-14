import { AssistantRuntimeProvider, type ThreadMessageLike, useAuiState, useExternalStoreRuntime } from '@assistant-ui/react'
import { act, cleanup, render } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ThreadMessageList } from './list'

// An outgoing message changes ID twice on the way to the server (echo → SDK pending `~…` → synced
// `$…`) while staying one message. The transcript must keep its DOM node and component state
// through both changes: no unmount, no remount, no blip.

type Message = ThreadMessageLike & { id: string }

let setMessages: (update: (messages: Message[]) => Message[]) => void = () => {}
const mounts: string[] = []
const unmounts: string[] = []

function Row() {
  const id = useAuiState(state => state.message.id)
  // Mount-time identity: a remount would mint a new one.
  const [mountedAs] = useState(id)

  useEffect(() => {
    mounts.push(mountedAs)

    return () => void unmounts.push(mountedAs)
  }, [mountedAs])

  return <p data-id={id} data-mounted-as={mountedAs} />
}

function Harness({ initial }: { initial: Message[] }) {
  const [messages, set] = useState(initial)
  setMessages = set

  const runtime = useExternalStoreRuntime<Message>({ convertMessage: item => item, messages, onNew: async () => {} })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadMessageList clampToComposer={false} components={{ AssistantMessage: Row, UserMessage: Row }} sessionKey="room" />
    </AssistantRuntimeProvider>
  )
}

const own = (id: string, renderKey?: string): Message => ({
  content: [{ text: 'hello', type: 'text' }],
  id,
  metadata: renderKey ? { custom: { renderKey } } : undefined,
  role: 'user'
})

const answer = (id: string): Message => ({ content: [{ text: id, type: 'text' }], id, role: 'assistant' })

const update = (change: (messages: Message[]) => Message[]) => act(() => setMessages(change))
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(50)))

const turnRow = (container: HTMLElement, id: string) =>
  [...container.querySelectorAll('[data-id]')].find(node => node.getAttribute('data-id') === id)?.closest('[data-transcript-row]')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  mounts.length = 0
  unmounts.length = 0
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect = vi.fn()
      observe = vi.fn()
      unobserve = vi.fn()
    }
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ThreadMessageList: outgoing message identity', () => {
  it('keeps the same DOM node from optimistic echo through pending SDK event to the server event', async () => {
    const txn = 'txn:atum-m-abc'
    const { container } = render(<Harness initial={[answer('$hello')]} />)
    await flush()

    await update(messages => [...messages, own('echo-1', txn)])
    await flush()
    const beforeRow = turnRow(container, 'echo-1')!
    const beforeNode = container.querySelector('[data-id="echo-1"]')!
    expect(beforeRow).toBeTruthy()
    expect(beforeNode.getAttribute('data-mounted-as')).toBe('echo-1')

    // The SDK's local pending event takes over (same transaction).
    await update(messages => messages.map(message => (message.id === 'echo-1' ? own('~!room:m1', txn) : message)))
    await flush()
    const pendingNode = container.querySelector('[data-id="~!room:m1"]')!
    expect(pendingNode).toBe(beforeNode)
    expect(turnRow(container, '~!room:m1')).toBe(beforeRow)

    // The server's event takes over (same transaction): still the same node, and the real ID shows.
    await update(messages => messages.map(message => (message.id === '~!room:m1' ? own('$evt1', txn) : message)))
    await flush()
    const afterNode = container.querySelector('[data-id="$evt1"]')!
    expect(afterNode).toBe(beforeNode)
    expect(turnRow(container, '$evt1')).toBe(beforeRow)
    expect(afterNode.getAttribute('data-mounted-as')).toBe('echo-1')
    expect(container.querySelector('[data-id="echo-1"], [data-id="~!room:m1"]')).toBeNull()
    expect(unmounts).not.toContain('echo-1')

    // A reply joining the turn keeps the message mounted too.
    await update(messages => [...messages, answer('$reply')])
    await flush()
    expect(container.querySelector('[data-id="$evt1"]')).toBe(beforeNode)
    expect(turnRow(container, '$reply')).toBe(beforeRow)
  })

  it('keeps the bubble when sync drops the oldest event from a full history window', async () => {
    const txn = 'txn:atum-m-windowed'
    const { container } = render(<Harness initial={[answer('$old'), answer('$prior'), own('echo-1', txn)]} />)
    await flush()
    const bubble = container.querySelector('[data-id="echo-1"]')!
    const turn = turnRow(container, 'echo-1')

    // Detached pending events sit outside the SDK window. Their server copies count against it.
    await update(() => [answer('$old'), answer('$prior'), own('~pending', txn)])
    await flush()
    expect(container.querySelector('[data-id="~pending"]')).toBe(bubble)
    await update(() => [answer('$prior'), own('$sent', txn)])
    await flush()
    expect(turnRow(container, '$sent')).toBe(turn)
    expect(container.querySelector('[data-id="$sent"]')).toBe(bubble)

    await update(messages => [answer('$older'), ...messages, answer('$reply')])
    await flush()
    expect(container.querySelector('[data-id="$sent"]')).toBe(bubble)
    expect(turnRow(container, '$reply')).toBe(turn)
    expect(unmounts).not.toContain('echo-1')

    await update(() => [])
    await flush()
    expect(unmounts.filter(id => id === 'echo-1')).toHaveLength(1)
    expect(container.querySelector('[data-transcript-row]')).toBeNull()
  })

  it('falls back to the event ID without a render key, and never renders a duplicate key', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})

    // Two rows claiming one transaction (a retry reusing it) and a raw ID spelling a render key.
    const { container } = render(
      <Harness initial={[own('$a', 'txn:dup'), answer('$x'), own('$b', 'txn:dup'), own('txn:dup'), own('$plain')]} />
    )

    await flush()

    expect([...container.querySelectorAll('[data-id]')].map(node => node.getAttribute('data-id'))).toEqual([
      '$a',
      '$x',
      '$b',
      'txn:dup',
      '$plain'
    ])
    expect(errors.mock.calls.some(call => String(call[0]).includes('same key'))).toBe(false)
    errors.mockRestore()
  })
})
