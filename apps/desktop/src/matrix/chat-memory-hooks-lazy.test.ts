import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'

import { useLazyChatMemoryAccount, useLazyChatMemorySendGuard } from './chat-memory-hooks-lazy'

it('keeps a stable room snapshot before the first memory import and retires old room callbacks', () => {
  const { result, rerender, unmount } = renderHook(useLazyChatMemorySendGuard, { initialProps: '!first:test' })
  const first = result.current
  expect(first.view.roomId).toBe('!first:test')
  rerender('!first:test')
  expect(result.current.view).toBe(first.view)
  rerender('!second:test')
  rerender('!first:test')
  expect(first.isCurrent()).toBe(false)
  expect(result.current.isCurrent()).toBe(true)
  unmount()
  expect(result.current.isCurrent()).toBe(false)
})

it('binds a delayed memory import to the current account and retires it on unmount', async () => {
  const { result, rerender, unmount } = renderHook((userId: string) => {
    useLazyChatMemoryAccount({ userId, deviceId: 'D' })

    return useLazyChatMemorySendGuard('!room:test')
  }, { initialProps: '@a:test' })
  const cold = result.current
  rerender('@b:test')
  await act(async () => { await import('./chat-memory-hooks') })
  const { chatMemoryStore } = await import('./chat-memory-hooks')
  expect(cold.isCurrent()).toBe(false)
  expect(chatMemoryStore.getState().owner).toBe('@b:test')
  expect(result.current.isCurrent()).toBe(true)
  unmount()
  expect(chatMemoryStore.getState().owner).toBe('')
})
