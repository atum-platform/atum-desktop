import { describe, expect, it } from 'vitest'

import adapterFixtures from './fixture/adapter-output.json'
import { resolveBotApiLink } from './links'
import {
  linkifyMatrixText,
  MATRIX_RICH_BOT_MAX_UTF16,
  MATRIX_RICH_MAX_DEPTH,
  MATRIX_RICH_MAX_MATH_UTF16,
  MATRIX_RICH_MAX_TAGS,
  MATRIX_RICH_PERSON_MAX_BYTES,
  matrixPlainDocument,
  type MatrixRichNode,
  parseMatrixHtml
} from './matrix-html'

const bot = (html: string) => parseMatrixHtml(html, { mode: 'bot', resolveLink: resolveBotApiLink })
const person = (html: string) => parseMatrixHtml(html, { mode: 'person', resolveLink: resolveBotApiLink })
const nodes = (html: string) => bot(html)?.nodes

const text = (value: string): MatrixRichNode => ({ kind: 'text', text: value })

describe('the html_full subset (spec/bot-api/v1.4 A1)', () => {
  it('reads every base Telegram tag as typed marks', () => {
    expect(nodes('<b>a</b><strong>b</strong><i>c</i><em>d</em><u>e</u><ins>f</ins><s>g</s><del>h</del><strike>i</strike>')).toEqual([
      { kind: 'mark', mark: 'strong', children: [text('a')] },
      { kind: 'mark', mark: 'strong', children: [text('b')] },
      { kind: 'mark', mark: 'em', children: [text('c')] },
      { kind: 'mark', mark: 'em', children: [text('d')] },
      { kind: 'mark', mark: 'underline', children: [text('e')] },
      { kind: 'mark', mark: 'underline', children: [text('f')] },
      { kind: 'mark', mark: 'strike', children: [text('g')] },
      { kind: 'mark', mark: 'strike', children: [text('h')] },
      { kind: 'mark', mark: 'strike', children: [text('i')] }
    ])
  })

  it('reads headings, paragraphs, divs, breaks, rules, sup and sub', () => {
    expect(nodes('<h1>A</h1><h2>B</h2><h3>C</h3><h4>D</h4><h5>E</h5><h6>F</h6>')).toEqual(
      ['A', 'B', 'C', 'D', 'E', 'F'].map((value, index) => ({ kind: 'heading', level: index + 1, children: [text(value)] }))
    )

    expect(nodes('<p>one<br>two</p><div>three</div><hr><p>x<sup>2</sup> H<sub>2</sub>O</p>')).toEqual([
      { kind: 'paragraph', children: [text('one'), { kind: 'break' }, text('two')] },
      { kind: 'block', children: [text('three')] },
      { kind: 'rule' },
      {
        kind: 'paragraph',
        children: [
          text('x'),
          { kind: 'mark', mark: 'sup', children: [text('2')] },
          text(' H'),
          { kind: 'mark', mark: 'sub', children: [text('2')] },
          text('O')
        ]
      }
    ])
  })

  it('reads lists with their start, nesting and depth, and drops formatting whitespace between items', () => {
    expect(nodes('<ol start="3">\n  <li>three</li>\n  <li>four<ul><li>nested</li></ul></li>\n</ol>')).toEqual([
      {
        kind: 'list',
        ordered: true,
        start: 3,
        depth: 1,
        items: [
          [text('three')],
          [text('four'), { kind: 'list', ordered: false, start: 1, depth: 2, items: [[text('nested')]] }]
        ]
      }
    ])
  })

  it('clamps an ordered start to 0…999,999 and ignores one that is not an integer', () => {
    const start = (value: string) => (nodes(`<ol start="${value}"><li>x</li></ol>`)?.[0] as { start: number }).start

    expect(start('-4')).toBe(0)
    expect(start('123456789')).toBe(999_999)
    expect(start('two')).toBe(1)
    expect(start('7')).toBe(7)
  })

  it('reads a table with its caption, header row and body, and keeps cells to text', () => {
    expect(
      nodes(
        '<table><caption>Plan</caption><thead><tr><th>Day</th><th>Place</th></tr></thead>' +
          '<tbody><tr><td>1</td><td><p>Lake</p><p><b>walk</b></p></td></tr></tbody></table>'
      )
    ).toEqual([
      {
        kind: 'table',
        caption: [text('Plan')],
        head: [{ cells: [{ header: true, children: [text('Day')] }, { header: true, children: [text('Place')] }] }],
        body: [
          {
            cells: [
              { header: false, children: [text('1')] },
              {
                header: false,
                children: [text('Lake'), { kind: 'break' }, { kind: 'mark', mark: 'strong', children: [text('walk')] }]
              }
            ]
          }
        ]
      }
    ])
  })

  it('takes a first row of only header cells as the header when there is no thead', () => {
    const table = nodes('<table><tr><th>A</th></tr><tr><td>1</td></tr></table>')?.[0] as Extract<MatrixRichNode, { kind: 'table' }>

    expect(table.head).toHaveLength(1)
    expect(table.body).toHaveLength(1)
  })

  it('joins cells past twelve columns into the last one', () => {
    const cells = Array.from({ length: 14 }, (_, index) => `<td>${index + 1}</td>`).join('')
    const table = nodes(`<table><tr>${cells}</tr></table>`)?.[0] as Extract<MatrixRichNode, { kind: 'table' }>

    expect(table.body[0]?.cells).toHaveLength(12)
    expect(table.body[0]?.cells[11]?.children).toEqual([text('12'), text(' '), text('13'), text(' '), text('14')])
  })

  it('reads details with their summary, and shows content open when there is no summary', () => {
    expect(nodes('<details><summary>More</summary><p>Hidden</p></details>')).toEqual([
      { kind: 'details', summary: [text('More')], children: [{ kind: 'paragraph', children: [text('Hidden')] }] }
    ])
    expect(nodes('<details><p>Open</p></details>')).toEqual([
      { kind: 'block', children: [{ kind: 'paragraph', children: [text('Open')] }] }
    ])
  })

  it('reads colours, backgrounds and spoilers on span and font, only as #RRGGBB', () => {
    const document = bot(
      '<span data-mx-color="#ff0000">red</span><font color="#00ff00">green</font>' +
        '<span data-mx-bg-color="#ffff00">mark</span><span data-mx-color="red">named</span>' +
        '<span data-mx-spoiler="plot">secret</span><span class="tg-spoiler">tg</span>'
    )

    expect(document?.nodes).toEqual([
      { kind: 'color', color: '#FF0000', background: null, children: [text('red')] },
      { kind: 'color', color: '#00FF00', background: null, children: [text('green')] },
      { kind: 'color', color: null, background: '#FFFF00', children: [text('mark')] },
      text('named'),
      { kind: 'spoiler', children: [text('secret')] },
      { kind: 'spoiler', children: [text('tg')] }
    ])
    expect(document).toMatchObject({ colors: true, spoilers: 2 })
  })

  it('reads code blocks with their language label, and inline code as text', () => {
    expect(nodes('<pre><code class="language-python">print(1)\n</code></pre><p><code>a<b>b</b></code></p>')).toEqual([
      { kind: 'code-block', language: 'python', text: 'print(1)' },
      { kind: 'paragraph', children: [{ kind: 'inline-code', text: 'ab' }] }
    ])
    expect(nodes('<pre><code class="hljs language-ts">x</code></pre>')).toEqual([{ kind: 'code-block', language: 'ts', text: 'x' }])
    expect(nodes('<pre><code class="lang-ts">x</code></pre>')).toEqual([{ kind: 'code-block', language: null, text: 'x' }])
    expect(nodes('<pre><code class="language-a%b">x</code></pre>')).toEqual([{ kind: 'code-block', language: null, text: 'x' }])
    expect(nodes(`<pre><code class="language-${'x'.repeat(33)}">x</code></pre>`)).toEqual([
      { kind: 'code-block', language: null, text: 'x' }
    ])
    expect(nodes('<pre>plain\n  kept</pre>')).toEqual([{ kind: 'code-block', language: null, text: 'plain\n  kept' }])
  })

  it('reads blockquotes', () => {
    expect(nodes('<blockquote>Quoted <i>words</i></blockquote>')).toEqual([
      { kind: 'quote', children: [text('Quoted '), { kind: 'mark', mark: 'em', children: [text('words')] }] }
    ])
  })
})

describe('links', () => {
  it('keeps safe http(s) and mailto links and drops unsafe ones to their words', () => {
    expect(nodes('<a href="https://moon.example/a?b=1&amp;c=2" target="_blank">read</a>')).toEqual([
      { kind: 'link', href: 'https://moon.example/a?b=1&c=2', children: [text('read')] }
    ])
    expect(nodes('<a href="mailto:hello@example.com">mail</a>')).toEqual([
      { kind: 'link', href: 'mailto:hello@example.com', children: [text('mail')] }
    ])

    for (const href of ['javascript:alert(1)', 'data:text/html,x', 'mxc://server/media', 'https://u:p@localhost', '/relative', 'ftp://x']) {
      expect(nodes(`<a href="${href}">words</a>`)).toEqual([text('words')])
    }
  })

  it('makes bare web addresses in text links, outside links and code, without trailing punctuation', () => {
    expect(nodes('<p>See https://moon.example/a_(b). Or (https://moon.example/c), mail hello@example.com</p>')).toEqual([
      {
        kind: 'paragraph',
        children: [
          text('See '),
          { kind: 'link', href: 'https://moon.example/a_(b)', children: [text('https://moon.example/a_(b)')] },
          text('. Or ('),
          { kind: 'link', href: 'https://moon.example/c', children: [text('https://moon.example/c')] },
          text('), mail hello@example.com')
        ]
      }
    ])
    expect(nodes('<code>https://moon.example</code><pre>https://moon.example</pre><a href="https://a.example">https://b.example</a>')).toEqual([
      { kind: 'inline-code', text: 'https://moon.example' },
      { kind: 'code-block', language: null, text: 'https://moon.example' },
      { kind: 'link', href: 'https://a.example', children: [text('https://b.example')] }
    ])
  })

  it('linkifies a plain body the same way, and never credentials', () => {
    expect(matrixPlainDocument('Open https://moon.example/x!\nand https://u:p@localhost', resolveBotApiLink).nodes).toEqual([
      text('Open '),
      { kind: 'link', href: 'https://moon.example/x', children: [text('https://moon.example/x')] },
      text('!\nand https://u:p@localhost')
    ])
    expect(linkifyMatrixText('no links here', resolveBotApiLink)).toEqual([text('no links here')])
  })
})

describe('per-element degradation', () => {
  it('drops reply fallbacks, scripts and embedded content with everything inside them', () => {
    expect(
      nodes('<mx-reply><blockquote>old</blockquote></mx-reply>new<script>alert(1)</script><style>p{}</style><iframe src="https://x"></iframe><svg><text>s</text></svg>')
    ).toEqual([text('new')])
  })

  it('keeps an unknown element’s words, and starts a paragraph for an unknown block', () => {
    expect(nodes('a <marquee>b</marquee> c<section>d</section>')).toEqual([
      text('a '),
      text('b'),
      text(' c'),
      { kind: 'block', children: [text('d')] }
    ])
  })

  it('never loads an image: its alt text, bounded, or nothing', () => {
    expect(nodes('<img src="https://tracker.example/p.png" alt="  a cat  ">!')).toEqual([text('a cat'), text('!')])
    expect(nodes(`x<img src="mxc://s/m" alt="${'a'.repeat(300)}">`)?.[1]).toEqual(text('a'.repeat(256)))
    expect(nodes('x<img src="https://tracker.example/p.png">')).toEqual([text('x')])
  })

  it('ignores attributes outside the subset', () => {
    expect(nodes('<p style="color:red" onclick="x()" class="big">p</p>')).toEqual([{ kind: 'paragraph', children: [text('p')] }])
  })

  it('treats newlines that only separate blocks, or follow a break, as source formatting', () => {
    expect(nodes('<h1>Title</h1>\nLine one\nLine two\n<p>Para</p>\n')).toEqual([
      { kind: 'heading', level: 1, children: [text('Title')] },
      text('Line one\nLine two'),
      { kind: 'paragraph', children: [text('Para')] }
    ])
    expect(nodes('a<br>\nb')).toEqual([text('a'), { kind: 'break' }, text('b')])
  })
})

describe('bounds send the plain body', () => {
  it('refuses oversized bodies by each mode’s unit', () => {
    expect(bot('a'.repeat(MATRIX_RICH_BOT_MAX_UTF16))).not.toBeNull()
    expect(bot('a'.repeat(MATRIX_RICH_BOT_MAX_UTF16 + 1))).toBeNull()
    expect(person('a'.repeat(MATRIX_RICH_BOT_MAX_UTF16 + 1))).not.toBeNull()
    expect(person('é'.repeat(MATRIX_RICH_PERSON_MAX_BYTES / 2))).not.toBeNull()
    expect(person('é'.repeat(MATRIX_RICH_PERSON_MAX_BYTES / 2 + 1))).toBeNull()
  })

  it('refuses too many tags before parsing, not counting markup in comments', () => {
    expect(person('<b>x</b>'.repeat(MATRIX_RICH_MAX_TAGS + 1))).toBeNull()
    expect(person(`<!--${'<b>'.repeat(MATRIX_RICH_MAX_TAGS + 1)}--><b>x</b>`)).not.toBeNull()
  })

  it('refuses nesting deeper than its bound', () => {
    const nest = (depth: number) => `${'<span>'.repeat(depth)}x${'</span>'.repeat(depth)}`

    expect(person(nest(MATRIX_RICH_MAX_DEPTH - 2))).not.toBeNull()
    expect(person(nest(MATRIX_RICH_MAX_DEPTH + 1))).toBeNull()
  })

  it('refuses a body that shows nothing', () => {
    expect(bot('<mx-reply>quoted</mx-reply>')).toBeNull()
    expect(bot('<br><hr>')).toBeNull()
    expect(bot('   ')).toBeNull()
  })
})

describe('the Atum agent adapter’s real output (tests/gateway/test_matrix_rich_text_fixture.py)', () => {
  const adapter = adapterFixtures as Array<{ name: string; formatted_body: string }>
  const html = (name: string) => adapter.find(entry => entry.name === name)!.formatted_body
  const personNodes = (name: string) => person(html(name))?.nodes

  it.each(['sql_literal', 'multiline_maths'])('recovers the typed node when the adapter loses %s formatting', name => {
    const entry = adapterFixtures.find(fixture => fixture.name === name)!
    expect(parseMatrixHtml(entry.formatted_body, {
      mode: 'person', resolveLink: resolveBotApiLink, sourceBody: entry.body
    })?.nodes).toContainEqual(name === 'sql_literal'
      ? { kind: 'code-block', language: 'sql', text: 'SELECT $$hello$$;' }
      : { kind: 'paragraph', children: [{ kind: 'math', display: true, tex: 'a + b = c' }] })
  })

  it('preserves a whitespace-only SQL string from the real adapter', () => {
    const entry = adapterFixtures.find(fixture => fixture.name === 'sql_space')!
    expect(parseMatrixHtml(entry.formatted_body, {
      mode: 'person', resolveLink: resolveBotApiLink, sourceBody: entry.body
    })?.nodes).toEqual([{ kind: 'code-block', language: 'sql', text: 'SELECT $$ $$ AS separator;' }])
  })

  it.each(['aligned_maths', 'crlf_maths'])('typesets the original TeX in %s', name => {
    const entry = adapterFixtures.find(fixture => fixture.name === name)!
    const tex = entry.body.replace(/\r\n/gu, '\n').slice(3, -3)
    expect(parseMatrixHtml(entry.formatted_body, {
      mode: 'person', resolveLink: resolveBotApiLink, sourceBody: entry.body
    })?.nodes).toEqual([{ kind: 'math', display: true, tex }])
  })

  it('keeps the original spaces inside dollar-quoted code', () => {
    const nodes = parseMatrixHtml('<pre><code>SELECT <div data-mx-maths="hello">hello</div>;\n</code></pre>', {
      mode: 'person', resolveLink: resolveBotApiLink, sourceBody: '```sql\nSELECT $$  hello  $$;\n```'
    })?.nodes
    expect(nodes).toEqual([{ kind: 'code-block', language: null, text: 'SELECT $$  hello  $$;' }])
  })

  it('retains typed formatting for intact SQL and explicitly tagged equations', () => {
    const sourceBody = 'Query: `SELECT $$hello$$;`'
    expect(parseMatrixHtml('<p>Query: <code>SELECT $$hello$$;</code></p>', {
      mode: 'person', resolveLink: resolveBotApiLink, sourceBody
    })?.nodes).toEqual([{ kind: 'paragraph', children: [text('Query: '), { kind: 'inline-code', text: 'SELECT $$hello$$;' }] }])
    expect(parseMatrixHtml('<div data-mx-maths="a+b">a+b</div>', {
      mode: 'person', resolveLink: resolveBotApiLink, sourceBody: '$$\na+b\n$$'
    })?.nodes).toEqual([{ kind: 'math', display: true, tex: 'a+b' }])
  })

  it('reads inline maths as a typed node and leaves unpaired dollars as words', () => {
    expect(personNodes('inline_maths')).toEqual([
      text('Euler wrote '),
      { kind: 'math', display: false, tex: 'e^{i\\pi} + 1 = 0' },
      text(' and prices stay at $5 or $6.')
    ])
  })

  it('reads display maths as a block, without the empty paragraphs its <p><div> wrapping leaves', () => {
    expect(personNodes('display_maths')).toEqual([
      { kind: 'paragraph', children: [text('The area is')] },
      { kind: 'math', display: true, tex: 'A = \\pi r^2' },
      { kind: 'paragraph', children: [text('for a circle of radius '), { kind: 'math', display: false, tex: 'r' }, text('.')] }
    ])
  })

  it('reads fenced code with its language and Mermaid as a mermaid code block', () => {
    expect(personNodes('fenced_code')).toEqual([
      text('Run this:'),
      { kind: 'code-block', language: 'python', text: 'def add(a, b):\n    return a + b  # <sum>' }
    ])
    expect(personNodes('mermaid')).toEqual([
      { kind: 'code-block', language: 'mermaid', text: 'graph TD\n  A[Start] --> B{Ready?}\n  B -->|yes| C[Done]' }
    ])
  })

  it('keeps maths out of the Bot API subset: its fallback text shows instead', () => {
    expect(bot(html('inline_maths'))?.nodes).toEqual([
      text('Euler wrote '),
      text('e^{i\\pi} + 1 = 0'),
      text(' and prices stay at $5 or $6.')
    ])
  })

  it('validates the TeX it admits, and drops to the fallback text otherwise', () => {
    expect(person('<span data-mx-maths="">x</span>')?.nodes).toEqual([text('x')])
    expect(person('<span data-mx-maths="a\u0007b">ab</span>')?.nodes).toEqual([text('ab')])
    expect(person(`<span data-mx-maths="${'x'.repeat(MATRIX_RICH_MAX_MATH_UTF16 + 1)}">long</span>`)?.nodes).toEqual([text('long')])
    expect(person('<p data-mx-maths="x^2">p</p>')?.nodes).toEqual([{ kind: 'paragraph', children: [text('p')] }])
    expect(person('<table><tr><td><div data-mx-maths="x^2">x</div></td></tr></table>')?.nodes).toEqual([
      { kind: 'table', caption: null, head: [], body: [{ cells: [{ header: false, children: [{ kind: 'math', display: false, tex: 'x^2' }] }] }] }
    ])
  })
})
