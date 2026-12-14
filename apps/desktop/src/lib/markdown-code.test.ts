import { describe, expect, it } from 'vitest'

import { isLikelyProseCodeBlock, isLikelyProseFence } from './markdown-code'

const OPERATING_FLOW_DIAGRAM = [
  '           Founder (Local Resident)',
  '                     |',
  '      ┌──────────────┴──────────────┐',
  '      ▼                             ▼',
  '  Holding Co                    Operating Co',
  '  (Equity)                      (Operations)'
].join('\n')

const EMAIL_TEMPLATE = [
  'Subject: Quarterly update',
  'Hi Operations Team,',
  'Please send the finalized report by Friday.',
  'Best regards, Alex'
].join('\n')

const EXPLICIT_PREFORMATTED_TAGS = [
  'text',
  'txt',
  'plain',
  'plaintext',
  'ascii',
  'diagram',
  'tree',
  'csv',
  'tsv',
  'log',
  'md',
  'markdown'
]

describe('isLikelyProseCodeBlock', () => {
  it('detects prose that Streamdown mislabels as an unknown language', () => {
    expect(
      isLikelyProseCodeBlock(
        'heads',
        [
          '- Pure white (`#ffffff`), roughness 0.55, no emissive',
          '- Black wireframe edges at 35% opacity',
          '',
          'Want the bunny gone, or want me to keep riffing on it?'
        ].join('\n')
      )
    ).toBe(true)
  })

  it('keeps real code blocks', () => {
    expect(isLikelyProseCodeBlock('ts', 'const value = { bunny: true };\nreturn value')).toBe(false)
  })

  it.each(EXPLICIT_PREFORMATTED_TAGS)('never demotes explicit %s code blocks', tag => {
    expect(isLikelyProseCodeBlock(tag, OPERATING_FLOW_DIAGRAM)).toBe(false)
    expect(isLikelyProseCodeBlock(tag, EMAIL_TEMPLATE)).toBe(false)
  })

  it('never demotes bare blocks with ASCII diagrams, tabular columns, or plain text', () => {
    expect(isLikelyProseCodeBlock('', OPERATING_FLOW_DIAGRAM)).toBe(false)
    expect(isLikelyProseCodeBlock(undefined, OPERATING_FLOW_DIAGRAM)).toBe(false)
    expect(isLikelyProseCodeBlock('', 'Name      Role      City\nAlice     Ops       HCMC\nBob       Legal     Hanoi')).toBe(
      false
    )
    expect(isLikelyProseCodeBlock('', '  root/\n    child/\n      leaf.txt')).toBe(false)
    expect(isLikelyProseCodeBlock('', EMAIL_TEMPLATE)).toBe(false)
  })
})

describe('isLikelyProseFence', () => {
  it.each(EXPLICIT_PREFORMATTED_TAGS)('never treats explicit single-token %s fences as prose', tag => {
    expect(isLikelyProseFence(tag, OPERATING_FLOW_DIAGRAM)).toBe(false)
    expect(isLikelyProseFence(tag, OPERATING_FLOW_DIAGRAM, { closed: true })).toBe(false)
    expect(isLikelyProseFence(tag, OPERATING_FLOW_DIAGRAM, { closed: false })).toBe(false)
    expect(isLikelyProseFence(tag, EMAIL_TEMPLATE)).toBe(false)
  })

  it('keeps closed bare fences and preformatted bare fences intact', () => {
    expect(isLikelyProseFence('', OPERATING_FLOW_DIAGRAM)).toBe(false)
    expect(isLikelyProseFence('', OPERATING_FLOW_DIAGRAM, { closed: true })).toBe(false)
    expect(isLikelyProseFence('', EMAIL_TEMPLATE, { closed: true })).toBe(false)
    expect(isLikelyProseFence('', 'Client\n  |\n  v\nServer --> DB', { closed: false })).toBe(false)
    expect(isLikelyProseFence('', 'Col A    Col B\nVal 1    Val 2\nVal 3    Val 4', { closed: false })).toBe(false)
  })

  it('still rescues prose sentences with an info tail and dangling bare markdown bullet fences', () => {
    expect(
      isLikelyProseFence('Heads up - a bunny got added', '- Pure white (`#ffffff`)\n- Ambient dropped to 0.18')
    ).toBe(true)
    expect(
      isLikelyProseFence('text note about colors', '- Pure white (`#ffffff`)\n- Ambient dropped to 0.18')
    ).toBe(true)
    expect(
      isLikelyProseFence('', '- Pure white (`#ffffff`)\n- Ambient dropped to 0.18', { closed: false })
    ).toBe(true)
  })
})
