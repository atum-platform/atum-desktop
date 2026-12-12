// @vitest-environment jsdom
// (jsdom only for the ref test, which needs a mounted button; the rest renders static markup.)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { createRef } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PACKAGE } from '../scripts/build.mjs'
import {
  ComposerControl,
  composerControlClassName,
  ComposerFooter,
  ComposerModelPickerTrigger
} from '../src/composer'
import { cn } from '../src/composer/cn'

const read = (path: string) => readFileSync(join(PACKAGE, path), 'utf8')
const upstream = (file: string) => read(`t3/upstream/apps/web/src/components/chat/${file}`)

/** Every class token of every string literal in `source` (quotes either way). */
const tokens = (source: string) =>
  new Set(
    [...source.matchAll(/"([^"\n]*)"|'([^'\n]*)'/g)].flatMap(([, double, single]) =>
      (double ?? single ?? '').split(/\s+/).filter(Boolean)
    )
  )

const classesOf = (markup: string, attribute: string) =>
  new RegExp(`<[^>]*${attribute}[^>]*>`).exec(markup)?.[0].match(/class="([^"]*)"/)?.[1].split(' ') ?? []

describe('the shared composer, grafted from T3 Code v0.1.11', () => {
  it("keeps ComposerControl's class recipe verbatim, size by size", () => {
    const original = upstream('ComposerControl.tsx')
    const recipe = /function composerControlClassName[\s\S]*?\n}\n/.exec(original)?.[0]
    expect(recipe).toBeTruthy()

    // Upstream's literals, in order: two shared strings, the `size === "xs"` test, the xs branch, the sm branch,
    // then the pressed state.
    const literals = [...recipe!.matchAll(/"([^"\n]*)"/g)].map(([, literal]) => literal!)
    expect(literals).toHaveLength(6)
    const [base, label, test, xs, sm, pressed] = literals
    expect(test).toBe('xs')

    for (const size of ['sm', 'xs'] as const) {
      // Upstream's cn over upstream's strings for this size, token for token (a dropped `sm:text-sm` fails).
      const theirs = cn(base, label, size === 'xs' ? xs : sm, pressed).split(' ')

      expect(composerControlClassName(size).split(' '), size).toEqual(theirs)
    }
  })

  it("lays the footer out as ChatComposer's row: attach, project, then controls and primary actions", () => {
    const markup = renderToStaticMarkup(
      <ComposerFooter
        controls={<button type="button">Model</button>}
        leading={<button type="button">Attach</button>}
        primary={<button type="button">Send</button>}
        project={<button type="button">Project</button>}
      />
    )

    const original = tokens(upstream('ChatComposer.tsx'))

    expect(markup.indexOf('Attach')).toBeLessThan(markup.indexOf('Project'))
    expect(markup.indexOf('Project')).toBeLessThan(markup.indexOf('Model'))
    expect(markup.indexOf('Model')).toBeLessThan(markup.indexOf('Send'))

    for (const [attribute, upstreamClasses] of [
      ['data-chat-composer-footer', 'flex min-w-0 flex-nowrap items-center overflow-visible px-2 pb-2'],
      ['data-chat-composer-actions', 'flex min-w-0 flex-1 flex-nowrap items-center justify-end gap-2'],
      ['data-chat-composer-controls', 'relative flex min-w-0 flex-1 items-center justify-end gap-0.5']
    ] as const) {
      const ours = classesOf(markup, attribute)

      for (const token of upstreamClasses.split(' ')) {
        expect(original.has(token), token).toBe(true)
        expect(ours, `${attribute}: ${token}`).toContain(token)
      }
    }

    // The row is a size container: the chip drops its mark before it truncates its name.
    expect(classesOf(markup, 'data-chat-composer-footer')).toContain('@container/composer-footer')
  })

  it('omits empty slots', () => {
    const markup = renderToStaticMarkup(<ComposerFooter primary={<button type="button">Send</button>} />)

    expect(markup).not.toContain('data-slot="composer-leading"')
    expect(markup).not.toContain('data-chat-composer-controls')
    expect(markup).toContain('data-slot="composer-primary"')
  })

  it("draws the model chip as ProviderModelPicker's trigger: mark, a truncating name, then the suffix", () => {
    const markup = renderToStaticMarkup(
      <ComposerModelPickerTrigger
        aria-label="Model: GPT-6 Luna"
        label="GPT-6 Luna"
        mark={<svg data-mark />}
        suffix={<span data-suffix>High</span>}
      />
    )

    const picker = tokens(upstream('ProviderModelPicker.tsx'))
    const bar = tokens(upstream('ComposerControlsBar.tsx'))

    expect(markup).toContain('data-chat-provider-model-picker="true"')
    expect(markup).toContain('aria-label="Model: GPT-6 Luna"')
    expect(markup).toContain('type="button"')
    expect(markup.indexOf('data-mark')).toBeLessThan(markup.indexOf('>GPT-6 Luna<'))
    expect(markup.indexOf('>GPT-6 Luna<')).toBeLessThan(markup.indexOf('data-suffix'))

    for (const token of 'min-w-0 flex-1 overflow-hidden truncate max-w-56'.split(' ')) {
      expect(picker.has(token), token).toBe(true)
      expect(classesOf(markup, 'data-chat-provider-model-picker-label="true"'), token).toContain(token)
    }

    // (min-w-13 replaces the trigger's min-w-0 through tailwind-merge, as upstream's cn does.)
    for (const token of ['shrink', 'justify-between', 'min-w-13', 'data-popup-open:bg-accent']) {
      expect(picker.has(token) || bar.has(token), token).toBe(true)
      expect(classesOf(markup, 'data-chat-provider-model-picker="true"'), token).toContain(token)
    }
  })

  it('forwards its ref and props, so a Radix trigger can wrap it', () => {
    const ref = createRef<HTMLButtonElement>()
    const host = document.createElement('div')
    const root = createRoot(host)

    flushSync(() =>
      root.render(
        <ComposerControl aria-expanded="false" data-state="closed" disabled ref={ref}>
          x
        </ComposerControl>
      )
    )

    try {
      const button = host.querySelector('button')

      expect(ref.current).toBeInstanceOf(HTMLButtonElement)
      expect(ref.current).toBe(button)
      expect(button?.getAttribute('data-state')).toBe('closed')
      expect(button?.disabled).toBe(true)
      expect(button?.getAttribute('aria-expanded')).toBe('false')
      expect(button?.type).toBe('button')
    } finally {
      flushSync(() => root.unmount())
    }
  })
})
