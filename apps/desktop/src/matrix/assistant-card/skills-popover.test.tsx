import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PLAYGROUND_MANY_SKILLS } from '@/matrix/playground/assistant-fixtures'
import { $betaFeatures } from '@/store/beta-features'

import { skillsInReadingOrder, SkillsRow } from './skills-popover'

// Radix's popover measures its anchor; jsdom has no ResizeObserver.
vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
})

afterEach(() => {
  cleanup()
  $betaFeatures.set({ profile: null, granted: false })
})

function openSkills(onFindMore = vi.fn()) {
  render(<SkillsRow onFindMore={onFindMore} skills={['web-search', 'reminders']} />)
  fireEvent.click(window.document.querySelector<HTMLElement>('[data-assistant-card-skills]')!)

  return onFindMore
}

describe("the assistant card's skills", () => {
  it('lists the skills it has and finds more for a beta account', async () => {
    $betaFeatures.set({ profile: 'card-test', granted: true })
    const onFindMore = openSkills()

    expect(await screen.findByText('Web search')).toBeTruthy()
    const findMore = screen.getByRole('button', { name: 'Find more skills' })

    expect((findMore as HTMLButtonElement).disabled).toBe(false)
    expect(findMore.hasAttribute('data-assistant-card-skills-coming-soon')).toBe(false)
    fireEvent.click(findMore)
    expect(onFindMore).toHaveBeenCalledOnce()
  })

  it('keeps the skills listed but greys "Find more skills" as Coming soon without beta features', async () => {
    $betaFeatures.set({ profile: 'card-test', granted: false })
    const onFindMore = openSkills()

    expect(await screen.findByText('Reminders')).toBeTruthy()
    const findMore = screen.getByRole('button', { name: 'Find more skills: Coming soon' })

    expect(findMore.textContent).toBe('Find more skillsComing soon')
    expect((findMore as HTMLButtonElement).disabled).toBe(true)
    expect(findMore.hasAttribute('data-assistant-card-skills-coming-soon')).toBe(true)
    fireEvent.click(findMore)
    expect(onFindMore).not.toHaveBeenCalled()
  })

  it("lists a power user's 122 skills once each, in reading order, as full rows in a scrolling list", async () => {
    $betaFeatures.set({ profile: 'card-test', granted: true })
    render(<SkillsRow onFindMore={vi.fn()} skills={PLAYGROUND_MANY_SKILLS} />)
    const trigger = window.document.querySelector<HTMLElement>('[data-assistant-card-skills]')!

    expect(trigger.getAttribute('aria-label')).toContain('122')
    fireEvent.click(trigger)
    await screen.findByText('Web search')

    const list = window.document.querySelector<HTMLElement>('[data-assistant-card-skills-items]')!
    const rows = [...list.querySelectorAll('li')]

    expect(list.tabIndex).toBe(0)
    expect(list.getAttribute('aria-label')).toBe(trigger.getAttribute('aria-label'))
    expect(rows).toHaveLength(122)
    expect(rows[0]!.textContent).toBe('Code review')
    expect(rows.map(row => row.textContent)).toEqual(
      [...rows.map(row => row.textContent!)].sort((a, b) =>
        a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })
      )
    )
    // The squash (REQ-AGENT-CARD-SKILLS-POPOVER-01): a flex column shrinks each truncated row to
    // fit the max height. The list is a block scroller and every row keeps a fixed height.
    expect(list.className.split(' ')).not.toContain('flex')
    expect(list.className).toContain('overflow-y-auto')
    expect(list.className).toContain('overscroll-contain')
    expect(rows.every(row => row.className.split(' ').includes('h-7'))).toBe(true)
    // "Find more skills" sits outside the scroller, so it never scrolls away.
    expect(list.contains(screen.getByRole('button', { name: 'Find more skills' }))).toBe(false)
  })
})

describe('skillsInReadingOrder', () => {
  it('drops repeats and sorts by the label people read, numbers in number order', () => {
    expect(skillsInReadingOrder(['web-search', 'Gmail', 'notes-10', 'gmail', 'notes-2', 'web-search'], 'en')).toEqual([
      'Gmail',
      'gmail',
      'notes-2',
      'notes-10',
      'web-search'
    ])
  })
})
