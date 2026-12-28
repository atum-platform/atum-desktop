import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import adapterFixtures from './fixture/adapter-output.json'
import { resolveBotApiLink } from './links'
import { parseMatrixHtml } from './matrix-html'
import { MatrixRichTextView } from './matrix-rich-text'
import { MatrixPersonRichText, resolvePersonLink } from './person-rich-text'
import { compositeLayers, matrixRichSpanColors, measureMatrixRichSurface, parseComputedColor } from './surface'

// Shiki itself is exercised in real Chrome (fixture/rich-text.browser-proof.mjs); here it only has
// to receive the exact source and language.
vi.mock('react-shiki', () => ({
  default: ({ children, language }: { children: string; language: string }) => (
    <div data-shiki-language={language}>{children}</div>
  )
}))

afterEach(cleanup)

function view(html: string, open = vi.fn(), mode: 'bot' | 'person' = 'bot') {
  const document = parseMatrixHtml(html, { mode, resolveLink: mode === 'bot' ? resolveBotApiLink : resolvePersonLink })

  if (!document) {
    throw new Error('expected a document')
  }

  return { open, ...render(<MatrixRichTextView document={document} mode={mode} onOpenLink={open} />) }
}

describe('MatrixRichTextView', () => {
  it.each(['bot', 'person'] as const)('unwraps unknown tags that shadow object properties in %s messages', mode => {
    const { container } = view('<constructor>before <b>safe</b> after</constructor>', vi.fn(), mode)

    expect(container.textContent).toBe('before safe after')
    expect(container.querySelector('strong')?.textContent).toBe('safe')
  })

  it('draws the whole subset as real elements', () => {
    const { container } = view(
      '<h2>Plan</h2><p>A <b>bold</b> <i>idea</i> <u>under</u> <s>gone</s> x<sup>2</sup> H<sub>2</sub>O</p>' +
        '<ul><li>one</li></ul><ol start="4"><li>four</li></ol><hr>' +
        '<table><caption>Days</caption><thead><tr><th>Day</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>' +
        '<blockquote>quoted</blockquote><pre><code class="language-ts">let a = 1</code></pre>'
    )

    expect(container.querySelector('h2')?.textContent).toBe('Plan')
    expect(container.querySelector('strong')?.textContent).toBe('bold')
    expect(container.querySelector('em')?.textContent).toBe('idea')
    expect(container.querySelector('u')?.textContent).toBe('under')
    expect(container.querySelector('s')?.textContent).toBe('gone')
    expect(container.querySelector('sup')?.textContent).toBe('2')
    expect(container.querySelector('sub')?.textContent).toBe('2')
    expect(container.querySelector('ul > li')?.textContent).toBe('one')
    expect(container.querySelector('ol')?.getAttribute('start')).toBe('4')
    expect(container.querySelector('hr')).not.toBeNull()
    expect(container.querySelector('table caption')?.textContent).toBe('Days')
    expect(container.querySelector('thead th')?.getAttribute('scope')).toBe('col')
    expect(container.querySelector('tbody td')?.textContent).toBe('1')
    expect(container.querySelector('blockquote')?.textContent).toBe('quoted')
    expect(container.querySelector('[data-matrix-rich-language="ts"] pre code')?.textContent).toBe('let a = 1')
    expect(container.querySelector('.matrix-rich-pre-language')?.textContent).toBe('ts')
    // Nothing from the source reaches the DOM as markup.
    expect(container.innerHTML).not.toContain('class="language-ts"')
  })

  it('opens a safe link through the host and never navigates itself', () => {
    const { open } = view('<a href="https://moon.example/reading">Read</a>')
    const link = screen.getByRole('link', { name: 'Read' })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })

    link.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(open).toHaveBeenCalledExactlyOnceWith('https://moon.example/reading')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('hides a spoiler until it is clicked or activated by keyboard, with its link inert until then', () => {
    const { container, open } = view('<span data-mx-spoiler>the <a href="https://moon.example/x">end</a></span> and <span data-mx-spoiler>two</span>')
    const [first, second] = container.querySelectorAll<HTMLElement>('[data-matrix-rich-spoiler]')

    expect(first?.dataset.matrixRichSpoiler).toBe('hidden')
    expect(first?.getAttribute('role')).toBe('button')
    expect(first?.tabIndex).toBe(0)
    expect(container.querySelector('a')).toBeNull()

    fireEvent.click(screen.getByText('end'))
    expect(open).not.toHaveBeenCalled()
    expect(container.querySelector('[data-matrix-rich-spoiler]')?.getAttribute('data-matrix-rich-spoiler')).toBe('revealed')
    expect(container.querySelector('a')?.textContent).toBe('end')

    fireEvent.keyDown(second!, { key: 'Enter' })
    expect(container.querySelectorAll('[data-matrix-rich-spoiler="revealed"]')).toHaveLength(2)
  })

  it('starts a collapsible section closed', () => {
    const { container } = view('<details><summary>More</summary><p>Inside</p></details>')
    const details = container.querySelector('details')

    expect(details?.open).toBe(false)
    expect(details?.querySelector('summary')?.textContent).toBe('More')
  })

  it('draws a declared colour only where it meets AA on the measured surface', () => {
    const { container } = render(
      <div style={{ backgroundColor: 'rgb(255, 255, 255)', color: 'rgb(21, 21, 21)' }}>
        <MatrixRichTextView
          document={parseMatrixHtml(
            '<span data-mx-color="#0B5CAD">dark blue</span> <span data-mx-color="#FFE14D">pale yellow</span>',
            { mode: 'person', resolveLink: resolvePersonLink }
          )!}
          mode="person"
          onOpenLink={() => {}}
        />
      </div>
    )

    expect(container.querySelector('[data-matrix-rich-color="#0B5CAD"]')?.textContent).toBe('dark blue')
    expect(container.querySelector('[data-matrix-rich-color="#FFE14D"]')).toBeNull()
    expect(screen.getByText('pale yellow').getAttribute('style')).toBeNull()
  })
})

describe('MatrixPersonRichText', () => {
  it('draws a person’s Matrix HTML, with Atum’s own links and the web only', async () => {
    const open = vi.fn()

    render(
      <MatrixPersonRichText
        fallback={<span>fallback</span>}
        formattedBody={'<p>See <a href="https://example.com/a">this</a> and <a href="mailto:hello@example.com">mail</a> <a href="javascript:x">bad</a></p>'}
        onOpenLink={open}
      />
    )

    fireEvent.click(await screen.findByRole('link', { name: 'this' }))
    expect(open).toHaveBeenCalledWith('https://example.com/a')
    expect(screen.queryByRole('link', { name: 'mail' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'bad' })).toBeNull()
    expect(screen.queryByText('fallback')).toBeNull()
  })

  it('shows its fallback when the HTML shows nothing or is out of bounds', () => {
    const { rerender } = render(<MatrixPersonRichText fallback={<span>plain body</span>} formattedBody="<mx-reply>quoted</mx-reply>" />)

    expect(screen.getByText('plain body')).toBeTruthy()

    rerender(<MatrixPersonRichText fallback={<span>plain body</span>} formattedBody={`${'<span>'.repeat(60)}x`} />)
    expect(screen.getByText('plain body')).toBeTruthy()
  })

  it('hides its spoilers again after an edit', async () => {
    const { container, rerender } = render(
      <MatrixPersonRichText fallback={null} formattedBody="<span data-mx-spoiler>first</span>" />
    )

    fireEvent.click(await screen.findByText('first'))
    expect(container.querySelector('[data-matrix-rich-spoiler="revealed"]')).not.toBeNull()

    rerender(<MatrixPersonRichText fallback={null} formattedBody="<span data-mx-spoiler>first, edited</span>" />)
    expect(container.querySelector('[data-matrix-rich-spoiler="hidden"]')?.textContent).toBe('first, edited')
  })
})

describe('surface measurement', () => {
  it('reads computed colours in every form the engine returns', () => {
    expect(parseComputedColor('rgb(1, 2, 3)')).toEqual({ r: 1, g: 2, b: 3, a: 1 })
    expect(parseComputedColor('rgba(23, 25, 31, 0.06)')).toEqual({ r: 23, g: 25, b: 31, a: 0.06 })
    expect(parseComputedColor('color(srgb 1 0.5 0 / 0.5)')).toEqual({ r: 255, g: 127.5, b: 0, a: 0.5 })
    expect(parseComputedColor('#FFFFFF80')).toEqual({ r: 255, g: 255, b: 255, a: 128 / 255 })
    expect(parseComputedColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 })
    expect(parseComputedColor('canvas')).toBeNull()
  })

  it('composites translucent bubbles over the first opaque ground', () => {
    expect(compositeLayers([{ r: 23, g: 25, b: 31, a: 0.06 }], { r: 255, g: 255, b: 255, a: 1 })).toBe('#F1F1F2')
    expect(compositeLayers([], { r: 14, g: 29, b: 96, a: 1 })).toBe('#0E1D60')
  })

  it('measures the bubble under the text from computed styles', () => {
    const ground = document.createElement('div')
    const bubble = document.createElement('div')
    const text = document.createElement('div')

    ground.style.backgroundColor = 'rgb(255, 255, 255)'
    bubble.style.backgroundColor = 'rgba(23, 25, 31, 0.06)'
    text.style.color = 'rgb(23, 25, 31)'
    ground.append(bubble)
    bubble.append(text)
    document.body.append(ground)

    expect(measureMatrixRichSurface(text)).toEqual({ fill: '#F1F1F2', ink: '#17191F' })
    ground.remove()
  })

  it('keeps a span’s colours only while text on them meets 4.5:1', () => {
    const white = { fill: '#FFFFFF', ink: '#151515' }

    expect(matrixRichSpanColors({ color: '#D8612F', background: null }, white)).toEqual({})
    expect(matrixRichSpanColors({ color: '#A3431B', background: null }, white)).toEqual({ color: '#A3431B' })
    expect(matrixRichSpanColors({ color: null, background: '#FFE14D' }, white)).toEqual({ background: '#FFE14D' })
    expect(matrixRichSpanColors({ color: null, background: '#0E1D60' }, white)).toEqual({})
    expect(matrixRichSpanColors({ color: '#FFFFFF', background: '#0E1D60' }, white)).toEqual({ color: '#FFFFFF', background: '#0E1D60' })
    expect(matrixRichSpanColors({ color: '#0B5CAD', background: null }, null)).toEqual({})
  })
})

describe('people’s and agents’ maths and code keep the Markdown path’s renderers', () => {
  const adapter = adapterFixtures as Array<{ name: string; formatted_body: string }>
  const html = (name: string) => adapter.find(entry => entry.name === name)!.formatted_body

  it('draws inline and display maths with KaTeX, in the bubble ink, with MathML for assistive technology', async () => {
    const { container } = view(html('display_maths'), vi.fn(), 'person')
    const display = container.querySelector<HTMLElement>('[data-matrix-rich-math="display"]')!
    const inline = container.querySelector<HTMLElement>('[data-matrix-rich-math="inline"]')!

    await waitFor(() => {
      expect(display.querySelector('.katex-display')).not.toBeNull()
      expect(inline.querySelector('.katex')).not.toBeNull()
    })
    expect(display.querySelector('annotation[encoding="application/x-tex"]')?.textContent).toBe('A = \\pi r^2')
    expect(inline.querySelector('.katex-display')).toBeNull()
    expect(inline.querySelector('annotation')?.textContent).toBe('r')
    expect(container.querySelectorAll('p')).toHaveLength(2)
  })

  it('keeps KaTeX’s trust off: a link or HTML extension in TeX never becomes one', async () => {
    const { container } = view('<span data-mx-maths="\\href{javascript:alert(1)}{x} \\htmlClass{evil}{y}">x</span>', vi.fn(), 'person')

    await waitFor(() => {
      expect(container.querySelector('[data-matrix-rich-math] .katex')).not.toBeNull()
    })
    expect(container.querySelector('a')).toBeNull()
    expect(container.querySelector('.evil')).toBeNull()
    expect(container.querySelector('[data-matrix-rich-math]')?.textContent).not.toBe('')
  })

  it('shows unrenderable TeX through KaTeX’s lenient pass instead of dropping it', async () => {
    const { container } = view('<span data-mx-maths="\\frac{1}{">x</span>', vi.fn(), 'person')

    await waitFor(() => {
      expect(container.querySelector('[data-matrix-rich-math]')?.textContent).toContain('\\frac{1}{')
    })
  })

  it('draws fenced code as the Markdown path’s code card with its language label', async () => {
    const { container } = view(html('fenced_code'), vi.fn(), 'person')
    const card = container.querySelector<HTMLElement>('[data-matrix-rich-language="python"]')!

    expect(card.className).toContain('matrix-rich-code-card')
    expect(card.textContent).toContain('python')
    expect(card.textContent).toContain('def add(a, b):')
    expect(card.textContent).toContain('# <sum>')
    await waitFor(() => {
      expect(card.querySelector('[data-shiki-language]')?.getAttribute('data-shiki-language')).toBe('python')
    })
    expect(container.querySelector('.matrix-rich-pre')).toBeNull()
  })

  it('shows Mermaid source in the code card without running the diagram renderer', () => {
    const { container } = view(html('mermaid'), vi.fn(), 'person')
    const card = container.querySelector<HTMLElement>('[data-matrix-rich-language="mermaid"]')!

    expect(card.textContent).toContain('graph TD')
    expect(card.textContent).toContain('A[Start] --> B{Ready?}')
  })

  it('repairs both legacy blocks inside one typed message and keeps the diagram and spoiler semantics', async () => {
    const sql = adapterFixtures.find(entry => entry.name === 'sql_literal')!
    const maths = adapterFixtures.find(entry => entry.name === 'multiline_maths')!
    const mermaid = adapterFixtures.find(entry => entry.name === 'mermaid')!
    const combined = [sql, maths, mermaid]
    const { container } = render(<MatrixPersonRichText
      fallback={<span>whole-message fallback</span>}
      formattedBody={combined.map(entry => entry.formatted_body).join('\n') + '<span data-mx-spoiler>private</span>'}
      sourceBody={combined.map(entry => entry.body).join('\n\n') + '\nprivate'}
    />)
    await waitFor(() => {
      expect(container.querySelector('.katex-display annotation')?.textContent).toBe('a + b = c')
      expect(container.querySelector('[data-shiki-language="mermaid"]')?.textContent).toContain('graph TD')
    })
    expect(container.querySelector('[data-matrix-rich-language="sql"] code')?.textContent ??
      container.querySelector('[data-shiki-language="sql"]')?.textContent).toBe('SELECT $$hello$$;')
    expect(container.querySelector('[data-matrix-rich-spoiler="hidden"]')?.textContent).toBe('private')
    expect(container.textContent).not.toContain('whole-message fallback')
  })

  it('keeps an SVG fence as highlighted source, never a drawing', () => {
    const { container } = view('<pre><code class="language-svg">&lt;svg&gt;&lt;image href="https://tracker.example/p.png"/&gt;&lt;/svg&gt;</code></pre>', vi.fn(), 'person')

    expect(container.querySelector('svg image')).toBeNull()
    expect(container.querySelector('[data-matrix-rich-language="svg"]')?.textContent).toContain('<svg>')
  })

  it('leaves a Bot API code block as the contract’s plain bubble-styled block', () => {
    const { container } = view(html('fenced_code'))

    expect(container.querySelector('.matrix-rich-pre .matrix-rich-pre-language')?.textContent).toBe('python')
    expect(container.querySelector('.matrix-rich-code-card')).toBeNull()
    expect(container.querySelector('[data-matrix-rich-math]')).toBeNull()
  })
})
