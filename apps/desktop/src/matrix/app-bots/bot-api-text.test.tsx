import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { MatrixBotApiKeyboard, MatrixBotApiText, safeBotApiLink } from './bot-api-text'

afterEach(cleanup)

it('renders the platform’s bounded formatting as real elements', async () => {
  const { container } = render(
    <MatrixBotApiText
      body="Choose one"
      formattedBody={
        '<blockquote><u>Choose</u> <strong>one</strong></blockquote>' +
        '<p><span data-mx-spoiler>secret</span> and <code>two</code></p>'
      }
    />
  )

  await waitFor(() => {
    expect(container.querySelector('strong')?.textContent).toBe('one')
  })
  expect(container.querySelector('code')?.textContent).toBe('two')
  expect(container.querySelector('u')?.textContent).toBe('Choose')
  expect(container.querySelector('blockquote')?.textContent).toContain('Choose one')
  expect(container.querySelector('[data-matrix-rich-spoiler="hidden"]')?.textContent).toBe('secret')
})

it('keeps an unsafe link inert and opens a safe one through the host', async () => {
  const open = vi.fn()
  const { container, rerender } = render(
    <MatrixBotApiText body="x" formattedBody={'<a href="javascript:alert(1)">bad</a>'} onOpenLink={open} />
  )

  expect(await screen.findByText('bad')).toBeTruthy()
  expect(container.querySelector('a')).toBeNull()

  rerender(
    <MatrixBotApiText body="x" formattedBody={'<a href="https://moon.example/sign-in">Sign in</a>'} onOpenLink={open} />
  )
  fireEvent.click(await screen.findByText('Sign in'))
  expect(open).toHaveBeenCalledWith('https://moon.example/sign-in')
})

it('renders native URL buttons in their declared rows and opens the exact HTTPS URL', () => {
  const open = vi.fn()
  const { container } = render(
    <MatrixBotApiKeyboard
      keyboard={[
        [
          { label: 'Sign in', kind: 'url', url: 'https://moon.example/sign-in#continue' },
          { label: 'Learn more', kind: 'url', url: 'https://moon.example/about' }
        ],
        [{ label: 'Privacy', kind: 'url', url: 'https://moon.example/privacy' }]
      ]}
      onOpenLink={open}
    />
  )

  const rows = container.querySelectorAll('[data-matrix-bot-api-keyboard-row]')

  expect(rows).toHaveLength(2)
  expect(rows[0]?.querySelectorAll('button')).toHaveLength(2)
  expect((rows[0] as HTMLElement).style.gridTemplateColumns).toBe('repeat(2, minmax(0, 1fr))')
  expect(rows[1]?.querySelectorAll('button')).toHaveLength(1)
  expect((rows[1] as HTMLElement).style.gridTemplateColumns).toBe('repeat(1, minmax(0, 1fr))')

  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(open).toHaveBeenCalledExactlyOnceWith('https://moon.example/sign-in#continue')
})

it('keeps contract links, including fragments and mail, while rejecting credentials', () => {
  expect(safeBotApiLink('http://example.com/path#part')).toBe('http://example.com/path#part')
  expect(safeBotApiLink('https://example.com:8443/path#part')).toBe('https://example.com:8443/path#part')
  expect(safeBotApiLink('mailto:hello@example.com?subject=Hello')).toBe('mailto:hello@example.com?subject=Hello')
  expect(safeBotApiLink('mailto:hello@example.com?cc=other@example.com')).toBeUndefined()
  expect(safeBotApiLink('https://user:secret@example.com')).toBeUndefined()
  expect(safeBotApiLink('javascript:alert(1)')).toBeUndefined()
})

it('falls back to the plain body when the platform sent no formatting', () => {
  render(<MatrixBotApiText body="Hello *not markdown*" />)
  expect(screen.getByText('Hello *not markdown*')).toBeTruthy()
})

it('makes the bare web links of an ordinary bot body links, opened in Atum’s browser', () => {
  const open = vi.fn()
  const { container } = render(
    <MatrixBotApiText body={'Your reading: https://moon.example/r/42.\nPrivacy: https://u:p@localhost'} onOpenLink={open} />
  )

  fireEvent.click(screen.getByRole('link', { name: 'https://moon.example/r/42' }))
  expect(open).toHaveBeenCalledExactlyOnceWith('https://moon.example/r/42')
  expect(container.querySelectorAll('a')).toHaveLength(1)
  expect(container.textContent).toBe('Your reading: https://moon.example/r/42.\nPrivacy: https://u:p@localhost')
})

it('renders the html_full subset and degrades one unsupported element alone, never the whole message', async () => {
  const { container } = render(
    <MatrixBotApiText
      body="fallback body"
      formattedBody={
        '<h3>Your month</h3><ul><li>steady</li><li>focused</li></ul>' +
        '<table><tr><th>Week</th></tr><tr><td>1</td></tr></table>' +
        '<details><summary>Why</summary>Because</details><marquee>still here</marquee>'
      }
    />
  )

  await waitFor(() => {
    expect(container.querySelector('h3')?.textContent).toBe('Your month')
  })
  expect(container.querySelectorAll('li')).toHaveLength(2)
  expect(container.querySelector('thead th')?.textContent).toBe('Week')
  expect(container.querySelector('details summary')?.textContent).toBe('Why')
  expect(container.textContent).toContain('still here')
  expect(container.textContent).not.toContain('fallback body')
})

it('shows the plain body when the formatted body shows nothing', () => {
  render(<MatrixBotApiText body="plain words" formattedBody="<mx-reply>quoted</mx-reply>" />)
  expect(screen.getByText('plain words')).toBeTruthy()
})
