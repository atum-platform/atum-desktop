import '../../../styles.css'
import '../../look/look.css'

import { createRoot } from 'react-dom/client'

import moonFixture from '../../../../shared/__fixtures__/look-pack-v1/fixtures/moon.published.json'
import type { AppDescriptor } from '../../../../shared/app-catalog'
import { decodeLookPack, type LookPackPublished } from '../../../../shared/look-pack'
import type { MatrixRoom } from '../../../../shared/matrix'
import { MarkdownContent } from '../../../components/assistant-ui/markdown-surface'
import { TooltipProvider } from '../../../components/ui/tooltip'
import { I18nProvider } from '../../../i18n'
import { cn } from '../../../lib/utils'
import { MatrixBotApiText } from '../../app-bots/bot-api-text'
import { resolveConversationLook } from '../../look/resolve-look'
import { MATRIX_MARKDOWN_HOST } from '../../markdown-host'
import { PLAYGROUND_ANDY_LOOK } from '../../playground/app-look-fixtures'
import { parseMatrixHtml } from '../matrix-html'
import { MatrixRichTextView } from '../matrix-rich-text'
import { MatrixPersonRichText, resolvePersonLink } from '../person-rich-text'

import adapterOutput from './adapter-output.json'

/**
 * Rendered fixture: the shipped renderer and styles in real bubbles. `?look=moon|andy|none` and
 * `?appearance=light|dark`. Moon is the published navy contract fixture (white incoming bubble,
 * paper owner bubble, orange accent); Andy a light illustrative look; `none` the Kit default.
 * The words are fixture data, not product copy.
 */
const params = new URLSearchParams(location.search)
const lookName = params.get('look') ?? 'moon'
const appearance = params.get('appearance') === 'dark' ? 'dark' : 'light'

document.documentElement.classList.toggle('dark', appearance === 'dark')
// As the app's theme installer does (themes/appearance.ts): `light-dark()` follows it.
document.documentElement.style.setProperty('color-scheme', appearance)

const packs: Record<string, LookPackPublished | null> = {
  moon: decodeLookPack(moonFixture),
  andy: PLAYGROUND_ANDY_LOOK as unknown as LookPackPublished,
  none: null
}

const pack = packs[lookName] ?? null
const slug = lookName === 'none' ? 'orbit' : lookName

const app = {
  app: slug,
  app_id: '00000000-0000-4000-8000-8cca3400b26b',
  name: { en: slug },
  bot: { user_id: `@app-${slug}:atumplatform.com` },
  look: pack
} as unknown as AppDescriptor

const room: MatrixRoom = {
  id: `!${slug}:fixture`,
  name: slug,
  membership: 'join',
  encrypted: false,
  direct: true,
  participants: [
    { userId: '@owner:fixture', membership: 'join' },
    { userId: `@app-${slug}:atumplatform.com`, membership: 'join' }
  ]
}

const look = resolveConversationLook({
  snapshot: {
    identity: { userId: '@owner:fixture', deviceId: 'OWNER' },
    apps: { state: 'ready', apps: [app], connections: {} }
  } as Parameters<typeof resolveConversationLook>[0]['snapshot'],
  room,
  appearance
})

const NESTED_HIGHLIGHT = '<span data-mx-color="#FFFFFF" data-mx-bg-color="#000000"><a href="https://example.com/nested">nested link</a> and <code>nested code</code></span>'

const BOT_HTML = NESTED_HIGHLIGHT +
  '<p><b>Tháng này</b> thưởng cho nhịp độ đều đặn.</p>\n' +
  '<blockquote>Hoàn thành việc đang dở trước khi mở mặt trận thứ hai.</blockquote>\n' +
  '<p><a href="https://moon.example/reading/42">Xem bản luận giải</a> · gõ <code>/reading</code> · https://moon.example/help</p>\n' +
  '<pre><code class="language-text">Tuần 1: tập trung\nTuần 2: nghỉ ngơi</code></pre>\n' +
  '<h3>Ba điều</h3><ol start="1"><li>Ổn định</li><li>Tập trung<ul><li>một việc</li></ul></li></ol>' +
  '<table><caption>Lịch</caption><thead><tr><th>Tuần</th><th>Nhịp</th></tr></thead><tbody><tr><td>1</td><td>Đều</td></tr></tbody></table>' +
  '<p><span data-mx-spoiler>bí mật</span> · <span data-mx-color="#D8612F">cam</span> · <span data-mx-color="#0B5CAD">xanh</span> · x<sup>2</sup> H<sub>2</sub>O</p>' +
  '<details><summary>Vì sao?</summary>Vì tháng này là tháng chậm.</details><hr><p>Hết.</p>'

const PERSON_HTML =
  '<p>From Element: <a href="https://example.com/doc">the doc</a>, <em>emphasis</em>, <code>inline()</code></p>' +
  '<blockquote><p>A quoted line</p></blockquote><ul><li>first</li><li>second</li></ul>'

const OWN_HTML = '<p>Mine: <a href="https://example.com/mine">my link</a> and <code>code</code></p><blockquote>my quote</blockquote>'

// The Atum agent adapter's real output (tests/gateway/test_matrix_rich_text_fixture.py).
// The same messages' Markdown bodies through today's Markdown renderer, for the parity measurement.
const AGENT_MARKDOWN = adapterOutput.map(entry => entry.body).join('\n\n')

// One event with both legacy producer defects alongside content that must stay typed.
const mixedCases = adapterOutput.filter(entry => ['sql_literal', 'multiline_maths', 'mermaid'].includes(entry.name))
const mixedHtml = mixedCases.map(entry => entry.formatted_body).join('\n') +
  '<pre><code class="language-svg">&lt;svg&gt;&lt;/svg&gt;</code></pre><span data-mx-spoiler>hidden note</span>'
const mixedBody = mixedCases.map(entry => entry.body).join('\n\n') + '\n\n```svg\n<svg></svg>\n```\n\nhidden note'

const ownDocument = parseMatrixHtml(OWN_HTML, { mode: 'person', resolveLink: resolvePersonLink })!

function Fixture() {
  return (
    <div className="atum-shell" style={{ background: 'var(--atum-bg, Canvas)', minHeight: '100vh' }}>
      <section
        className={cn('flex flex-col', look.ground && (look.tone === 'dark' ? 'ak-dark' : 'ak-light'))}
        data-atum-chat
        data-atum-look={look.ground ? 'pack' : undefined}
        data-atum-look-colors={look.hasIdentityColors ? true : undefined}
        data-atum-look-tokens={look.tokens ? true : undefined}
        data-atum-look-tone={look.tone}
        data-proof-scenario={`${lookName}-${appearance}`}
        style={{ ...look.style, '--atum-l-header': '0px', minHeight: '100vh' } as React.CSSProperties}
      >
        <div className="flex w-[34rem] flex-col gap-3 p-5">
          <div className="max-w-[78%] self-start">
            <div className="matrix-chat-bubble whitespace-pre-wrap break-words" data-proof="bot">
              <MatrixBotApiText body="fallback" formattedBody={BOT_HTML} onOpenLink={() => {}} />
            </div>
          </div>
          <div className="max-w-[78%] self-start">
            <div className="matrix-chat-bubble whitespace-pre-wrap break-words" data-proof="person">
              <MatrixPersonRichText fallback={null} formattedBody={PERSON_HTML} onOpenLink={() => {}} />
            </div>
          </div>
          <div className="max-w-[78%] self-start">
            <div className="matrix-chat-bubble whitespace-pre-wrap break-words" data-proof-agent>
              {adapterOutput.map(entry => (
                <div data-adapter-case={entry.name} key={entry.name}>
                  <MatrixPersonRichText fallback={<MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={entry.body} />}
                    formattedBody={entry.formatted_body} onOpenLink={() => {}} sourceBody={entry.body} />
                </div>
              ))}
            </div>
          </div>
          <div className="max-w-[78%] self-start">
            <div className="matrix-chat-bubble whitespace-pre-wrap break-words" data-proof-markdown>
              <MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={AGENT_MARKDOWN} />
            </div>
          </div>
          <div className="matrix-chat-bubble" data-proof-mixed>
            <MatrixPersonRichText fallback={<MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={mixedBody} />}
              formattedBody={mixedHtml} onOpenLink={() => {}} sourceBody={mixedBody} />
          </div>
          <div className="max-w-full self-end" data-slot="aui_user-bubble-actions">
            <div className="composer-human-message whitespace-pre-wrap break-words" data-proof="own">
              <MatrixRichTextView document={ownDocument} mode="person" onOpenLink={() => {}} />
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <I18nProvider initialLocale="en">
    <TooltipProvider>
      <Fixture />
    </TooltipProvider>
  </I18nProvider>
)
