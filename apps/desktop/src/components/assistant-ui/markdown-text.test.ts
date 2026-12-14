import { describe, expect, it } from 'vitest'

import { preprocessMarkdown } from '@/lib/markdown-preprocess'

describe('preprocessMarkdown', () => {
  it.each(['text', 'txt', 'plain', 'plaintext', 'ascii', 'diagram', 'tree', 'csv', 'tsv', 'log', 'md', 'markdown'])(
    'protects closed and streaming %s fences from prose cleanup',
    tag => {
      const input = ['```' + tag, '  items[0]     $5  ', '    |', '  keep `` here'].join('\r\n')

      expect(preprocessMarkdown(input)).toBe(input)
      expect(preprocessMarkdown(input + '\r\n```\r\nAfter[2]')).toBe(input + '\r\n```\r\nAfter')
    }
  )

  it.each(['~~~~', '````'])('keeps nested and adjacent fences separate with %s', marker => {
    const sample = [marker + 'md', '```text', '  items[0]   $5', '```', marker].join('\n')
    const math = '```math\nx^2\n```'
    const input = sample + '\n\n' + math + '\n\n```text\n  next[1]  $7'

    expect(preprocessMarkdown(input)).toBe(input)
    expect(preprocessMarkdown('```text\n```\n' + input)).toBe(input)
  })

  it('preserves URL samples in explicitly tagged blocks', () => {
    const input = '```text\nhttps://example.com/\n```'

    expect(preprocessMarkdown(input)).toBe(input)
  })

  it('strips inline accidental triple-backtick starts', () => {
    const input = [
      'Working as intended.',
      "Here's your scene: ``` http://localhost:8812/",
      '',
      '- **Multicolored cube**',
      '- **Rotates**'
    ].join('\n')

    const output = preprocessMarkdown(input)

    expect(output).not.toContain('```')
    expect(output).toContain("Here's your scene:")
    expect(output).not.toContain('http://localhost:8812/')
    expect(output).toContain('- **Multicolored cube**')
  })

  it('demotes invalid fenced prose blocks with closers', () => {
    const fence = '```'

    const input = [
      `${fence} http://localhost:8812/`,
      '- **Scroll wheel** - zoom',
      '- **Right-drag/pan** - disabled',
      fence
    ].join('\n')

    const output = preprocessMarkdown(input)

    expect(output).not.toContain('```')
    expect(output).not.toContain('http://localhost:8812/')
    expect(output).toContain('- **Scroll wheel** - zoom')
  })

  it('drops fences around a preview-only URL block', () => {
    const fence = '```'
    const input = ['Server is back.', '', fence, 'http://localhost:8812/', fence].join('\n')

    const output = preprocessMarkdown(input)

    expect(output).toContain('Server is back.')
    expect(output).not.toContain('```')
    expect(output).not.toContain('http://localhost:8812/')
  })

  it('keeps the next valid diagram after a malformed preview block', () => {
    const diagram = '```text\n    A     B\n       |\n```'
    const input = ['``` http://localhost:8812/', '- **Zoom**', '```', '', diagram].join('\n')
    const output = preprocessMarkdown(input)

    expect(output).not.toContain('localhost')
    expect(output.trim()).toBe('- **Zoom**\n\n' + diagram)
  })

  it.each(['math', 'ts', 'python', 'bash'])('keeps %s code literal through streaming and closure', tag => {
    const input = ['```' + tag, '    x[0] = "$5"', '    y = x[0]'].join('\n')

    expect(preprocessMarkdown(input)).toBe(input)
    expect(preprocessMarkdown(input + '\n```')).toBe(input + '\n```')
  })

  it('demotes prose sentence masquerading as fence info', () => {
    const input = ['```Heads up - a bunny got added', '- Pure white (`#ffffff`)', '- Ambient dropped to 0.18'].join(
      '\n'
    )

    const output = preprocessMarkdown(input)

    expect(output).not.toContain('```heads')
    expect(output).toContain('Heads up - a bunny got added')
    expect(output).toContain('- Pure white (`#ffffff`)')
  })

  it('keeps valid code fences intact', () => {
    const fence = '```'
    const input = [`${fence}ts`, 'const value = 1;', fence].join('\n')

    const output = preprocessMarkdown(input)

    expect(output).toContain('```ts')
    expect(output).toContain('const value = 1;')
  })

  it('keeps dangling real code fences during streaming', () => {
    const input = ['```ts', 'const value = 1;'].join('\n')
    const output = preprocessMarkdown(input)

    expect(output.startsWith('```ts')).toBe(true)
    expect(output).toContain('const value = 1;')
  })

  it('demotes dangling prose fences', () => {
    const input = ['```', '- Pure white (`#ffffff`)', '- Ambient dropped to 0.18'].join('\n')
    const output = preprocessMarkdown(input)

    expect(output).not.toContain('```')
    expect(output).toContain('- Pure white (`#ffffff`)')
  })

  it('still rescues a dangling bare list without inline formatting', () => {
    expect(preprocessMarkdown('```\n- First detail\n- Second detail')).toBe('- First detail\n- Second detail')
  })

  it('keeps literal backticks and math inside the active fence and resumes cleanup after it', () => {
    const block = ['````text', '```python', 'print("$5")', '```', '`````'].join('\n')

    expect(preprocessMarkdown(block + '\n\nPrice $5[1]')).toBe(block + '\n\nPrice \\$5')
  })

  it('autolinks raw urls in prose', () => {
    const output = preprocessMarkdown(
      'Book here:\nhttps://www.getyourguide.com/culebra-island-l145468/from-fajardo-tour-t19894/'
    )

    expect(output).toContain('<https://www.getyourguide.com/culebra-island-l145468/from-fajardo-tour-t19894/>')
  })

  it('strips orphan numeric citation markers outside code spans', () => {
    const output = preprocessMarkdown('This is the source[0], but keep `items[0]` untouched.')

    expect(output).toContain('source,')
    expect(output).not.toContain('source[0]')
    expect(output).toContain('`items[0]`')
  })

  it('strips OpenAI citation controls from prose without changing code', () => {
    const citation = '\uE200cite\uE202turn1view0\uE202turn1search8\uE201'
    const navlist = '\uE200navlist\uE202Related reading with spaces\uE203https://example.com/a\uE201'

    const output = preprocessMarkdown(
      `Atomic Hermes ${citation} is useful. ${navlist} Keep \`${citation}\` as code; drop orphan \uE206.`
    )

    expect(output).toBe(`Atomic Hermes  is useful.  Keep \`${citation}\` as code; drop orphan .`)
  })

  it('demotes title/url blocks wrapped in malformed inline fences', () => {
    const input = [
      '**🚢 TOMORROW (Fajardo, crystal clear cays, pickup avail):**',
      '',
      'Icacos Full-Day Catamaran — 6hr, $140, small group, pickup```',
      'https://www.getyourguide.com/fajardo-l882/from-fajardo-icacos-island-full-day-catamaran-trip-t19891/',
      '```Sail Getaway Luxury Cat (Cordillera Cays, water slide, unlimited rum) — 6hr, $195```',
      'https://www.getyourguide.com/fajardo-l882/icacos-all-inclusive-sailing-catamaran-beach-and-snorkel-t466138/'
    ].join('\n')

    const output = preprocessMarkdown(input)

    expect(output).not.toContain('```')
    expect(output).toContain('Sail Getaway Luxury Cat')
    expect(output).toContain(
      '<https://www.getyourguide.com/fajardo-l882/from-fajardo-icacos-island-full-day-catamaran-trip-t19891/>'
    )
    expect(output).toContain(
      '<https://www.getyourguide.com/fajardo-l882/icacos-all-inclusive-sailing-catamaran-beach-and-snorkel-t466138/>'
    )
  })

  it('autolinks urls glued to prices and removes orphan fence tails', () => {
    const input = [
      '**🐢 TODAY (from San Juan, no driving):**',
      '',
      'Sea Turtles & Manatees Snorkel + Free Rum — 1.5hr,',
      '~$56```https://www.getyourguide.com/san-juan-puerto-rico-l355/san-juan-snorkel-sea-turtles-manatees-free-video-rum-t879147/ Old San Juan Sunset Cruise w/ Drinks + Hotel Pickup — 1.5hr, ~$99 (drinks, no snorkel)```',
      'https://www.getyourguide.com/en-gb/san-juan-puerto-rico-l355/san-juan-old-san-juan-sunset-cruise-with-drinks-transfer-t405191/'
    ].join('\n')

    const output = preprocessMarkdown(input)

    expect(output).not.toContain('```')
    // Currency dollar amounts get escaped to `\$` in the preprocessor
    // so they don't get parsed as math delimiters by remark-math (we
    // enable singleDollarTextMath, which would otherwise greedy-match
    // `$56...$99` as one big inline math span). The escape is invisible
    // to the user — `\$` renders as a literal `$` in the final output.
    expect(output).toContain(
      '~\\$56<https://www.getyourguide.com/san-juan-puerto-rico-l355/san-juan-snorkel-sea-turtles-manatees-free-video-rum-t879147/> Old San Juan Sunset Cruise'
    )
    expect(output).toContain(
      '<https://www.getyourguide.com/en-gb/san-juan-puerto-rico-l355/san-juan-old-san-juan-sunset-cruise-with-drinks-transfer-t405191/>'
    )
  })

  it('demotes url-only fenced blocks to clickable markdown links', () => {
    const input = [
      'Sea Turtles & Manatees Snorkel + Free Rum — 1.5hr, ~$56',
      '```',
      'https://www.getyourguide.com/san-juan-puerto-rico-l355/san-juan-snorkel-sea-turtles-manatees-free-video-rum-t879147/',
      '```',
      '',
      'Old San Juan Sunset Cruise w/ Drinks + Hotel Pickup — 1.5hr, ~$99',
      '```',
      'https://www.getyourguide.com/en-gb/san-juan-puerto-rico-l355/san-juan-old-san-juan-sunset-cruise-with-drinks-transfer-t405191/',
      '```'
    ].join('\n')

    const output = preprocessMarkdown(input)

    expect(output).not.toContain('```')
    expect(output).toContain(
      '<https://www.getyourguide.com/san-juan-puerto-rico-l355/san-juan-snorkel-sea-turtles-manatees-free-video-rum-t879147/>'
    )
    expect(output).toContain(
      '<https://www.getyourguide.com/en-gb/san-juan-puerto-rico-l355/san-juan-old-san-juan-sunset-cruise-with-drinks-transfer-t405191/>'
    )
  })

  it('does not swallow trailing emphasis asterisks into an autolinked url', () => {
    const input = '**PR opened: https://github.com/NousResearch/hermes-agent/pull/12345**'

    const output = preprocessMarkdown(input)

    // The URL is autolinked WITHOUT the trailing `**` glued into the href,
    // and the bold emphasis run stays intact so it renders as bold + a link.
    expect(output).toContain('<https://github.com/NousResearch/hermes-agent/pull/12345>')
    expect(output).not.toContain('pull/12345**>')
    expect(output).not.toContain('12345*')
  })

  it('stops an autolinked url at mid-string bold markers', () => {
    const input = 'See https://github.com/foo/bar**bold** for details.'

    const output = preprocessMarkdown(input)

    expect(output).toContain('<https://github.com/foo/bar>')
    expect(output).toContain('**bold**')
  })

  it('keeps underscores and tildes inside autolinked url paths', () => {
    const input = 'Docs at https://example.com/a_b/c~d/page'

    const output = preprocessMarkdown(input)

    expect(output).toContain('<https://example.com/a_b/c~d/page>')
  })

  it('handles a fenced block larger than V8 spread-argument limit', () => {
    // A single huge code block (e.g. a logged minified bundle) used to throw
    // `RangeError: Maximum call stack size exceeded` via `out.push(...lines)`.
    const body = Array.from({ length: 200_000 }, (_, i) => `line ${i}`).join('\n')
    const input = `\`\`\`js\n${body}\n\`\`\``

    expect(() => preprocessMarkdown(input)).not.toThrow()
  })

  it('keeps $$<digit>$$ display math intact instead of escaping it as currency', () => {
    const output = preprocessMarkdown('$$5x = 10$$')

    expect(output).toContain('$$5x = 10$$')
    expect(output).not.toContain('\\$')
  })

  it('keeps numeric inline math intact instead of escaping it as currency', () => {
    const input = ['- The observed outcome might be $4$', '- Because $4\\in A$, event $A$ occurred'].join('\n')

    expect(preprocessMarkdown(input)).toBe(input)
  })

  it.each(['$4$', '$2/3$', '$5x=10$', '$4xy$', '$10kg$'])('preserves balanced numeric inline math: %s', input => {
    expect(preprocessMarkdown(input)).toBe(input)
  })

  it('does not mistake a numeric formula closer for a later price opener', () => {
    expect(preprocessMarkdown('Probability is $2/3$ and fee is $7.')).toBe('Probability is $2/3$ and fee is \\$7.')
    expect(preprocessMarkdown('$4$ and $10')).toBe('$4$ and \\$10')
  })

  it('keeps escaping currency ranges instead of treating them as inline math', () => {
    expect(preprocessMarkdown('$5-$10')).toBe('\\$5-\\$10')
    expect(preprocessMarkdown('$5 and $x$')).toBe('\\$5 and $x$')
    expect(preprocessMarkdown('Costs $5 + tax; formula is $x$.')).toBe('Costs \\$5 + tax; formula is $x$.')
    expect(preprocessMarkdown('Costs $5 = base rate; formula is $x$.')).toBe('Costs \\$5 = base rate; formula is $x$.')
  })

  it.each([
    ['Costs $5; delta is $-x$.', 'Costs \\$5; delta is $-x$.'],
    ['Costs $5; result is $(x+1)$.', 'Costs \\$5; result is $(x+1)$.'],
    ['Costs $5; set is $[1,2]$.', 'Costs \\$5; set is $[1,2]$.']
  ])('escapes a price before a later complete math span: %s', (input, expected) => {
    expect(preprocessMarkdown(input)).toBe(expected)
  })

  it('keeps the existing currency escaping semantics', () => {
    expect(preprocessMarkdown('$1,299 total')).toBe('\\$1,299 total')
    expect(preprocessMarkdown('already \\$5')).toBe('already \\$5')
    expect(preprocessMarkdown('\\\\$5')).toBe('\\\\\\$5')
  })

  it('escapes a price while preserving numeric math later in the same sentence', () => {
    const input = 'Costs $5; outcome is $4\\in A$.'

    expect(preprocessMarkdown(input)).toBe('Costs \\$5; outcome is $4\\in A$.')
  })

  it('normalizes multiline bracket display math with delimiter-only lines', () => {
    const input = [
      'Correct.',
      '',
      'Both paths reach the same intersection:',
      '',
      '\\[',
      'P(B)\\cdot P(A\\mid B)',
      '=',
      'P(A)\\cdot P(B\\mid A)',
      '\\]',
      '',
      'Now isolate $P(A\\mid B)$.'
    ].join('\n')

    const output = preprocessMarkdown(input)

    expect(output).toContain('$$\nP(B)\\cdot P(A\\mid B)\n=\nP(A)\\cdot P(B\\mid A)\n$$')
    expect(output).not.toContain('$$P(B)')
  })

  it('keeps display math inside its markdown container', () => {
    const listInput = ['- \\[', '  P(A)', '  =', '  P(B)', '  \\]'].join('\n')
    const listOutput = ['- $$', '  P(A)', '  =', '  P(B)', '  $$'].join('\n')

    expect(preprocessMarkdown(listInput)).toBe(listOutput)
    expect(preprocessMarkdown(['> \\[', '> P(A)', '>  \\]'].join('\n'))).toBe(['> $$', '> P(A)', '>  $$'].join('\n'))
  })

  it('rewrites double-backslash bracket math to dollar delimiters', () => {
    const output = preprocessMarkdown('\\\\(x^2\\\\)')

    expect(output).toContain('$x^2$')
  })

  it('rewrites [/math] and [/inline] tag pairs to dollar delimiters', () => {
    expect(preprocessMarkdown('[/math]a+b[/math]')).toContain('$$a+b$$')
    expect(preprocessMarkdown('[/inline]x[/inline]')).toContain('$x$')
  })

  it('escapes currency dollars in prose so they are not parsed as math', () => {
    const output = preprocessMarkdown('$5 and $10')

    expect(output).toContain('\\$5')
    expect(output).toContain('\\$10')
  })

  it('preserves fenced text ASCII diagrams intact without prepending the language tag to prose', () => {
    const diagram = [
      '           Founder (Local Resident)',
      '                     |',
      '      ┌──────────────┴──────────────┐',
      '      ▼                             ▼',
      '  Holding Co                    Operating Co',
      '  (Equity)                      (Operations)'
    ].join('\n')
    const input = ['Operating flow:', '', '```text', diagram, '```'].join('\n')

    const output = preprocessMarkdown(input)

    expect(output).toBe(input)
    expect(output).toContain('```text\n' + diagram + '\n```')
    expect(output).not.toContain('\ntext ')
  })

  it('preserves ASCII diagrams in closed bare fences, plaintext fences, and streaming fences', () => {
    const diagram = [
      '           Founder (Local Resident)',
      '                     |',
      '      ┌──────────────┴──────────────┐',
      '      ▼                             ▼',
      '  Holding Co                    Operating Co'
    ].join('\n')

    const bareClosed = ['```', diagram, '```'].join('\n')
    const plaintextClosed = ['```plaintext', diagram, '```'].join('\n')
    const streamingText = ['Operating flow:', '', '```text', diagram].join('\n')
    const streamingBare = ['Operating flow:', '', '```', diagram].join('\n')

    expect(preprocessMarkdown(bareClosed)).toBe(bareClosed)
    expect(preprocessMarkdown(plaintextClosed)).toBe(plaintextClosed)
    expect(preprocessMarkdown(streamingText)).toBe(streamingText)
    expect(preprocessMarkdown(streamingBare)).toBe(streamingBare)
  })

  it('preserves multi-line plain text templates inside fenced text and closed bare blocks', () => {
    const template = [
      'Subject: Account confirmation',
      'Hi Alex,',
      'Your address is 100 Market Street, Suite 400.',
      'Please reply to confirm.'
    ].join('\n')
    const textFence = ['```text', template, '```'].join('\n')
    const bareClosedFence = ['```', template, '```'].join('\n')

    expect(preprocessMarkdown(textFence)).toBe(textFence)
    expect(preprocessMarkdown(bareClosedFence)).toBe(bareClosedFence)
  })
})
