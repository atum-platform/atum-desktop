import { describe, expect, it, vi } from 'vitest'

import { teamSpaceReplyActions } from './reply-target'

describe('Team Space Reply (Collapsed Reply Threads)', () => {
  it('opens the thread from a channel message, with no second thread control', () => {
    const openThread = vi.fn()
    const quote = vi.fn()
    const actions = teamSpaceReplyActions({ openThread, quote, teamSpace: true })

    actions.onReply?.()
    expect(openThread).toHaveBeenCalledOnce()
    expect(quote).not.toHaveBeenCalled()
    expect(actions.onThread).toBeUndefined()
  })

  it('keeps the quoting reply inside a thread and outside Team Space', () => {
    const openThread = vi.fn()
    const quote = vi.fn()

    expect(teamSpaceReplyActions({ quote, teamSpace: true })).toEqual({ onReply: quote, onThread: undefined })
    expect(teamSpaceReplyActions({ openThread, quote, teamSpace: false })).toEqual({ onReply: quote, onThread: openThread })
  })
})
