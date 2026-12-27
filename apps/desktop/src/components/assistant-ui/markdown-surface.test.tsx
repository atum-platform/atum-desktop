import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MarkdownContent } from './markdown-surface'

// The Matrix window's host: it opens web links through main and loads no images.
function renderMessage(text: string, isRunning = false) {
  const openLink = vi.fn()
  const view = render(<MarkdownContent host={{ openLink }} isRunning={isRunning} text={text} />)

  return { openLink, view }
}

const hrefs = (root: HTMLElement) => [...root.querySelectorAll('a')].map(anchor => anchor.getAttribute('href'))

afterEach(cleanup)

describe('links in a message someone sent', () => {
  it.each([
    ['javascript:', '[Open](javascript:alert(document.domain))'],
    ['vbscript:', '[Open](vbscript:msgbox(1))'],
    ['data:', '[Open](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)'],
    ['file:', '[Open](file:///etc/passwd)'],
    ['mailto:', '[Open](mailto:someone@example.com)'],
    ['a relative path', '[Open](/settings)'],
    ['a dot-relative path', '[Open](./secret.txt)'],
    ['a protocol-relative path', '[Open](//evil.example/x)'],
    ['credentials in the address', '[Open](https://google.com@evil.example/)'],
    ['raw HTML with javascript:', '<a href="javascript:alert(1)">Open</a>'],
    ['raw HTML with data:', '<a href="data:text/html,hi">Open</a>']
  ])('shows a link to %s as inert words', async (_, text) => {
    const { openLink, view } = renderMessage(text)
    const words = await screen.findByText('Open')

    expect(words.closest('a')).toBeNull()
    expect(hrefs(view.container)).toEqual([])
    // No English marker in the person's message either.
    expect(view.container.textContent).not.toContain('blocked')
    fireEvent.click(words)
    expect(openLink).not.toHaveBeenCalled()
  })

  it('opens a web link through the host, and leaves the unsafe one beside it inert', async () => {
    const { openLink, view } = renderMessage('See [the guide](https://example.com/guide) or [this](javascript:alert(1)).')

    fireEvent.click(await screen.findByRole('link', { name: /the guide/ }))
    expect(openLink).toHaveBeenCalledExactlyOnceWith('https://example.com/guide')
    expect(hrefs(view.container)).toEqual(['https://example.com/guide'])
    expect(screen.getByText('this').closest('a')).toBeNull()
  })

  it('keeps a link that is still streaming in as words until it is complete', async () => {
    const { view } = renderMessage('Read [the guide](https://exa', true)

    expect(await screen.findByText(/the guide/)).toBeTruthy()
    expect(hrefs(view.container)).toEqual([])
    expect(view.container.textContent).not.toContain('blocked')
  })

  it('never loads an image: a web image is a link to it, anything else only its description', async () => {
    const { view } = renderMessage(
      [
        '![Cat](https://example.com/cat.png)',
        '![Pixel](javascript:alert(1))',
        '<img src="https://tracker.example/p.gif" alt="Tracker">',
        '<img src="data:image/png;base64,iVBORw0KGgo=" alt="Inline">'
      ].join('\n\n')
    )

    expect(await screen.findByRole('link', { name: /Cat/ })).toBeTruthy()
    expect(view.container.querySelector('img')).toBeNull()
    expect(hrefs(view.container)).toEqual(['https://example.com/cat.png'])

    for (const description of ['Pixel', 'Tracker', 'Inline']) {
      expect(screen.getByText(description).closest('a')).toBeNull()
    }
  })

  it('draws an SVG from a message without any link inside it', async () => {
    const { view } = renderMessage(
      '```svg\n<svg xmlns="http://www.w3.org/2000/svg"><a href="https://evil.example/"><text>Tap</text></a></svg>\n```'
    )

    expect(await screen.findByText('Tap')).toBeTruthy()
    expect(view.container.querySelector('svg')).toBeTruthy()
    expect(view.container.querySelector('a')).toBeNull()
  })
})

const OPERATING_FLOW_DIAGRAM = [
  '           Founder (Local Resident)',
  '                     |',
  '      ┌──────────────┴──────────────┐',
  '      ▼                             ▼',
  '  Holding Co                    Operating Co',
  '  (Equity)                      (Operations)'
].join('\n')

describe('preformatted plain-text and bare code blocks', () => {
  it.each([
    ['CRLF', '```text\r\n    A    B\r\n    |\r\n```\r\nAfter', false],
    ['streaming CRLF', '```text\r\n    A    B\r\n    |', true],
    ['blockquote', '> ```text\n>     A    B\n>     |\n> ```', false],
    ['list', '- ```text\n      A    B\n      |\n  ```', false],
    ['indented tilde', '   ~~~text\n       A    B\n       |\n   ~~~', false]
  ])('preserves the diagram in a %s fence', (_, markdown, running) => {
    const { view } = renderMessage(markdown, running)
    const pre = view.container.querySelector('[data-slot="code-card"] pre')

    expect(pre?.querySelector('code')?.textContent).toBe('    A    B\n    |')
    expect(pre?.classList.contains('overflow-x-auto')).toBe(true)
  })

  it('keeps a closed bare markdown sample separate from the preceding wide diagram', () => {
    const diagram = '  A' + '-'.repeat(300) + '> B'
    const bullets = '- **One**\n- **Two**'
    const { view } = renderMessage(['```text', diagram, '```', '```', bullets, '```'].join('\n'))
    const codes = view.container.querySelectorAll('[data-slot="code-card"] pre code')

    expect(Array.from(codes, code => code.textContent)).toEqual([diagram, bullets])
    expect(view.container.querySelector('.aui-prose-fence')).toBeNull()
  })

  it('keeps blank lines, indentation and spaces in the diagram', () => {
    const diagram = '\n  A    B  \n\n    |\n  C    D'
    const { view } = renderMessage(['```text', diagram, '```'].join('\n'))

    expect(view.container.querySelector('pre code')?.textContent).toBe(diagram)
  })

  it.each([
    ['fenced text diagram', `Operating flow:\n\n\`\`\`text\n${OPERATING_FLOW_DIAGRAM}\n\`\`\``, false],
    ['fenced plaintext diagram', `\`\`\`plaintext\n${OPERATING_FLOW_DIAGRAM}\n\`\`\``, false],
    ['closed bare fence diagram', `\`\`\`\n${OPERATING_FLOW_DIAGRAM}\n\`\`\``, false],
    ['streaming unclosed text diagram', `Operating flow:\n\n\`\`\`text\n${OPERATING_FLOW_DIAGRAM}`, true]
  ])('renders %s inside a monospace CodeCard preserving exact whitespace', (_, markdown, isRunning) => {
    const { view } = renderMessage(markdown, isRunning)

    const codeCard = view.container.querySelector('[data-slot="code-card"]')
    const codeEl = codeCard?.querySelector('pre code')

    expect(codeCard).toBeTruthy()
    expect(view.container.querySelector('.aui-prose-fence')).toBeNull()
    expect(codeEl?.className).toContain('whitespace-pre')
    expect(codeEl?.textContent).toBe(OPERATING_FLOW_DIAGRAM)
    expect(view.container.textContent).not.toContain('text Founder')
  })

  it('keeps a multi-line plain text template inside a CodeCard', () => {
    const template = [
      'Subject: Invoice #1042',
      'Attn: Alex Tran',
      '100 Market Street, Suite 400',
      'San Francisco, CA 94105'
    ].join('\n')
    const { view } = renderMessage(`\`\`\`text\n${template}\n\`\`\``)

    const codeCard = view.container.querySelector('[data-slot="code-card"]')
    const codeEl = codeCard?.querySelector('pre code')

    expect(codeCard).toBeTruthy()
    expect(view.container.querySelector('.aui-prose-fence')).toBeNull()
    expect(codeEl?.className).toContain('whitespace-pre')
    expect(codeEl?.textContent).toBe(template)
  })
})

describe('maths in a message (KaTeX loads on the first one)', () => {
  it.each([
    ['dollar inline', 'Euler: $e^{i\\pi} + 1 = 0$ holds.'],
    ['dollar display', '$$\na^2 + b^2 = c^2\n$$'],
    ['LaTeX inline parentheses', 'Euler: \\(e^{i\\pi} + 1 = 0\\) holds.'],
    ['LaTeX display brackets', 'Pythagoras:\n\n\\[\na^2 + b^2 = c^2\n\\]\n'],
    ['compact LaTeX display brackets', 'Pythagoras: \\[a^2 + b^2 = c^2\\]'],
    ['a math fence', '```math\na^2 + b^2 = c^2\n```'],
    ['a tilde math fence', '~~~math\na^2 + b^2 = c^2\n~~~'],
    ['custom display delimiters', '[/math]\na^2 + b^2 = c^2\n[/math]']
  ])('renders %s through KaTeX', async (_, text) => {
    const { view } = renderMessage(text)

    await waitFor(() => expect(view.container.querySelector('.katex')).not.toBeNull())
  })

  it('leaves a message without maths alone', async () => {
    const { view } = renderMessage('The price is 5 dollars [see](https://example.com/a).')

    expect(await screen.findByText(/The price is 5 dollars/)).toBeTruthy()
    expect(view.container.querySelector('.katex')).toBeNull()
  })
})
