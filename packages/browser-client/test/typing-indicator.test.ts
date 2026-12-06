// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { beforeEach, describe, expect, it } from 'vitest'

import { renderTypingIndicator, typingLabel, typingName, typingNames } from '../src/typing-indicator'

const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8')
const css = readFileSync(resolve(__dirname, '../src/page.css'), 'utf8')

describe('native m.typing three-dot indicator', () => {
  let indicator: HTMLElement
  beforeEach(() => {
    document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML
    indicator = document.getElementById('typing-indicator')!
  })

  it('ships a hidden polite live region directly below the room messages', () => {
    expect(indicator.getAttribute('role')).toBe('status')
    expect(indicator.getAttribute('aria-live')).toBe('polite')
    expect(indicator.hidden).toBe(true)
    expect(indicator.previousElementSibling?.id).toBe('messages')
  })

  it('names one, two, three or several typers without a raw overflow', () => {
    expect(typingLabel([])).toBe('')
    expect(typingLabel(['Linh'])).toBe('Linh is typing…')
    expect(typingLabel(['Linh', 'Minh'])).toBe('Linh and Minh are typing…')
    expect(typingLabel(['Linh', 'Minh', 'An'])).toBe('Linh, Minh, and An are typing…')
    expect(typingLabel(['Linh', 'Minh', 'An', 'Bao', 'Chi'])).toBe('Several people are typing…')
    expect(typingNames(['Linh', 'Minh', 'An', 'Bao', 'Chi'])).toBe('Linh, Minh +3')
    expect(typingNames(['Linh', 'Minh'])).toBe('Linh, Minh')
  })

  it('uses the member profile name, else the Matrix ID localpart', () => {
    const members = [{ userId: '@linh:example.test', name: 'Linh Tran', membership: 'join' }]
    expect(typingName('@linh:example.test', members)).toBe('Linh Tran')
    expect(typingName('@minh:example.test', members)).toBe('minh')
  })

  it('renders three hidden-from-AT dots with a spoken label, and clears completely', () => {
    renderTypingIndicator(indicator, ['@linh:example.test'], [{ userId: '@linh:example.test', name: 'Linh' }])
    expect(indicator.hidden).toBe(false)
    expect(indicator.getAttribute('aria-label')).toBe('Linh is typing…')
    const dots = indicator.querySelector('.typing-dots')!
    expect(dots.getAttribute('aria-hidden')).toBe('true')
    expect(dots.querySelectorAll('.typing-dot')).toHaveLength(3)
    expect(indicator.querySelector('.typing-names')?.getAttribute('aria-hidden')).toBe('true')
    expect(indicator.querySelector('.visually-hidden')?.textContent).toBe('Linh is typing…')

    renderTypingIndicator(indicator, [])
    expect(indicator.hidden).toBe(true)
    expect(indicator.childElementCount).toBe(0)
    expect(indicator.hasAttribute('aria-label')).toBe(false)
  })

  it('leaves the live region untouched when the typers have not changed', () => {
    renderTypingIndicator(indicator, ['@linh:example.test', '@minh:example.test'])
    const first = indicator.firstElementChild
    renderTypingIndicator(indicator, ['@linh:example.test', '@minh:example.test'])
    expect(indicator.firstElementChild).toBe(first)
    expect(indicator.getAttribute('aria-label')).toBe('linh and minh are typing…')
  })

  it('updates the visible names among several typers without re-announcing the unchanged label', () => {
    const four = ['@linh:x', '@minh:x', '@an:x', '@bao:x']
    renderTypingIndicator(indicator, four)
    const spoken = indicator.querySelector('.visually-hidden')!
    const dots = indicator.querySelector('.typing-dots')!
    expect(indicator.querySelector('.typing-names')?.textContent).toBe('linh, minh +2')
    expect(indicator.getAttribute('aria-label')).toBe('Several people are typing…')
    renderTypingIndicator(indicator, [...four, '@chi:x'])
    expect(indicator.querySelector('.typing-names')?.textContent).toBe('linh, minh +3')
    renderTypingIndicator(indicator, ['@chi:x', '@an:x', '@bao:x', '@dung:x'])
    expect(indicator.querySelector('.typing-names')?.textContent).toBe('chi, an +2')
    // The spoken parts of the live region are the same nodes with the same text.
    expect(indicator.querySelector('.visually-hidden')).toBe(spoken)
    expect(indicator.querySelector('.typing-dots')).toBe(dots)
    expect(spoken.textContent).toBe('Several people are typing…')
    expect(indicator.getAttribute('aria-label')).toBe('Several people are typing…')
  })

  it('animates subtly and stops for reduced motion', () => {
    expect(css).toMatch(/\.typing-dot \{[^}]*animation: typing-dot/)
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
    expect(reduced).toMatch(/\.typing-dot \{[^}]*animation: none/)
  })
})
