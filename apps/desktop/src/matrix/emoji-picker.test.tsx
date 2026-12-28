import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { loadEmoji, searchEmoji, withSkinTone } from './emoji'
import { MatrixMessageMenu } from './message-actions'

// Radix measures the popover's anchor; jsdom has no layout.
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

beforeEach(() => window.localStorage.clear())
afterEach(cleanup)

describe('emoji data and search', () => {
  it('holds every group with names, and skin tones only where the base takes one', async () => {
    const entries = await loadEmoji()
    const groups = new Set(entries.map(entry => entry.group))
    const thumbs = entries.find(entry => entry.name === 'thumbs up')!
    const rocket = entries.find(entry => entry.name === 'rocket')!

    expect([...groups]).toEqual(['smileys', 'people', 'nature', 'food', 'travel', 'activities', 'objects', 'symbols', 'flags'])
    expect(entries.every(entry => entry.emoji && entry.name)).toBe(true)
    expect(new Set(entries.map(entry => entry.emoji)).size).toBe(entries.length)
    expect(withSkinTone(thumbs, 4)).toBe('👍🏾')
    expect(withSkinTone(thumbs, 0)).toBe('👍')
    expect(rocket.toned).toBe(false)
    expect(withSkinTone(rocket, 4)).toBe('🚀')
  })

  it('finds by name or by the shortcodes people type, best match first', async () => {
    const entries = await loadEmoji()

    expect(searchEmoji(entries, '+1')[0]!.emoji).toBe('👍')
    expect(searchEmoji(entries, ':thumbsup:')[0]!.emoji).toBe('👍')
    expect(searchEmoji(entries, 'tada')[0]!.emoji).toBe('🎉')
    expect(searchEmoji(entries, 'rock')[0]!.name.startsWith('rock')).toBe(true)
    expect(searchEmoji(entries, 'party popper').map(entry => entry.emoji)).toContain('🎉')
    expect(searchEmoji(entries, 'zzqx')).toEqual([])
  })
})

describe('full reaction picker', () => {
  // Opened from the reaction row inside a message's "…", anchored to the "…" itself.
  async function show(onReact = vi.fn()) {
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixMessageMenu
          kind="report"
          label="Message actions"
          react={{ onReact, reactions: [{ key: '🎉', count: 1, own: true, senders: [] }] }}
          text="Lunch?"
        />
      </I18nProvider>
    )
    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'More reactions' }))

    return onReact
  }

  it('searches, keeps the chosen skin tone, and remembers what was used', async () => {
    const onReact = await show()
    const search = await screen.findByRole('textbox', { name: 'Search emojis' })

    fireEvent.click(screen.getByRole('button', { name: /^Skin tone/u }))
    fireEvent.click(screen.getByRole('radio', { name: 'Medium-dark skin tone' }))
    fireEvent.change(search, { target: { value: 'thumbsup' } })
    fireEvent.keyDown(search, { key: 'Enter' })

    expect(onReact).toHaveBeenCalledWith('👍🏾', true)

    cleanup()
    await show()
    const recent = await screen.findByRole('region', { name: 'Recently used' })
    expect(within(recent).getByRole('button', { name: 'thumbs up' }).textContent).toBe('👍🏾')
  })

  it('takes back a reaction already given', async () => {
    const onReact = await show()
    const search = await screen.findByRole('textbox', { name: 'Search emojis' })

    fireEvent.change(search, { target: { value: 'tada' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'party popper' }).getAttribute('aria-pressed')).toBe('true'))
    fireEvent.click(screen.getByRole('button', { name: 'party popper' }))

    expect(onReact).toHaveBeenCalledWith('🎉', false)
  })
})
