# Rich text, link previews and bubble-relative link contrast on desktop

Date: 2026-12-12 · Base `origin/main` `fc4f42ad` · Next-release slice for
`REQ-RICH-TEXT-AND-LINK-PREVIEWS-01` with `REQ-MOON-LOOK-BUBBLE-LINKS-01` (one slice, by Platform's decision).

Normative sources: atum-platform `spec/bot-api/v1.4/README.md` A1 (`html_full`) and A2
(`link_preview_default`); `packages/protocol/src/bot-api-rich.ts` (`BOT_API_RICH_FEATURE_HTML_FULL`);
iOS 1.0.16 `AtumRichText/MatrixHTML.swift` and its session log `2026-12-10-rich-text-matrix-html.md`
for the degradation table; desktop `look/contrast.ts` (`#334`) for the WCAG rules.

Baseline verified at `fc4f42ad` (matches the Dec 11 Sol replacement audit at `7be8fe3f`): your own
bubbles show plain text; people's and agents' messages render `body` as Markdown and never read
`formatted_body` (except the validated Chief of Staff greeting); authorized Bot API text used a 14-tag
subset in `bot-api-text.tsx` whose links were `--atum-accent` and whose quotes and code used the window's
`--atum-ink-muted` / `--atum-sunk`; previews come from Synapse `preview_url` for a person's first URL and,
for bots, only from an authorized rich block's explicit `link_preview`; no previews in encrypted rooms;
`BOT_API_RICH_SUPPORTED_FEATURES` was empty.

## One typed Matrix HTML reader

`src/matrix/rich-text/matrix-html.ts` parses `org.matrix.custom.html` in an inert `DOMParser`
document (no script runs, nothing is fetched) and walks it into a closed node set; React
(`matrix-rich-text.tsx`) draws only those nodes, never `innerHTML`.

| Element | Desktop |
| --- | --- |
| `b strong i em u ins s del strike sup sub` | marks |
| `code` / `pre` (+ `code class="language-x"`, `[A-Za-z0-9_+#.-]{1,32}`) | inline code / code block, whitespace kept, `x` as a small label, no highlighting |
| `p div h1`–`h6` `blockquote br hr` | paragraph / block / heading / quote / break / rule |
| `ul ol[start] li` | lists; `start` clamped 0…999,999; nesting indents to four levels, deeper keeps that indent |
| `table caption thead tbody tfoot tr th td` | caption, header row (`thead`, else a first row of only `th`), body; >12 columns join the last; blocks inside a cell flatten to lines |
| `details summary` | native `<details>`, closed; no summary → content shown open |
| `span`/`font` `data-mx-color`, `data-mx-bg-color`, `font color` | `#RRGGBB` only, drawn only at 4.5:1 on the measured surface (below) |
| `span data-mx-spoiler`, `class="tg-spoiler"` | solid bar of the surrounding ink; click, Enter or Space reveals; links inside stay inert until then |
| `a href` | bot: `http`/`https`/plain `mailto` without credentials (unchanged policy); people: the Markdown host's policy (web without credentials, Atum message/board links); else the words, inert. `target` ignored: every click goes through the existing open path |
| `mx-reply script style template head title iframe object embed noscript svg math` (+ media/form controls) | dropped with their content |
| `img` | never loaded; its `alt` (≤ 256) as text |
| other block-ish containers / any other element | tag dropped, text kept (new paragraph / inline) |

Bare `http(s)://` addresses in text outside links and code become links (sentence punctuation stays
outside). Newlines are line breaks (Telegram semantics, as before); a newline that only separates a
block from its neighbour or follows a `<br>` is source formatting. Bounds → plain `body`: Bot API over
16,384 UTF-16 units, people over 65,536 UTF-8 bytes, more than 8,192 tags (comments excluded) or 4,096
walked elements, nesting deeper than 48, a parse failure, or nothing visible. Spoilers and sections are
keyed by the HTML, so an edit starts hidden and closed again.

## Who gets it

- **Bot API** (`app-bots/bot-api-text.tsx`): v1 `formatted_body` and rich `text_html` through the
  reader in `bot` mode; a message without formatting shows its body with bare links linkified
  (Platform decision). Bot authorization, exact catalog sender, CoS validation and the
  unencrypted-only rich read are unchanged.
- **`html_full`**: `BOT_API_RICH_SUPPORTED_FEATURES = {'html_full'}` (`shared/bot-api-rich.ts`), since
  every A1 tag and attribute now renders. Any other `requires` still drops the rich block alone (R3).
  This is the reader side only; the Shell flag stays Platform's (it is global and waits for Desktop and iOS).
- **People** (`message.ts` → `MatrixMessage.formattedBody` → `rich-text/person-rich-text.tsx`):
  someone else's `m.text`/`m.notice`/`m.emote` with `format` exactly `org.matrix.custom.html`, from the
  content shown now (the sender's latest edit), within 65,536 UTF-8 bytes. Never for your own message,
  an official app bot (its HTML is read only through its envelope), a company presentation line,
  a progress line, the CoS greeting, a poll or a file. In an ordinary incoming bubble, status lines retain their dedicated presentation,
  and Team Space's mention rendering keeps precedence. Body fallback = today's Markdown.
- Eligible incoming agent messages follow the same formatted-body contract as incoming people.
  The agent adapter derives HTML from Markdown, so Markdown-specific presentation such as maths,
  diagrams and syntax highlighting can differ when an agent supplies formatted HTML. Missing or
  unreadable formatted HTML falls back to the existing Markdown renderer.
- Own bubbles keep plain text (unchanged); search, previews in the chat list, notifications, copy and
  forwarding keep `body`.

## Link previews

Unchanged by design: people's messages preview their first eligible URL from `body`; bot messages only
the URL an authorized rich block names in `link_preview` (A2's `link_preview_default` arrives as that
same explicit block, so it needs no reader feature); encrypted rooms never preview; nothing new is
fetched or collected. `link_preview_style` is ignored (R4), as the spec allows for 1.2 readers.

## Bubble-relative colours (REQ-MOON-LOOK-BUBBLE-LINKS-01)

Root cause of the owner report: `--atum-accent` is `var(--atum-ink)`, resolved on the chat container,
where a look sets the ground's ink (white on Moon's navy), so links in Moon's white incoming bubble drew
white-on-white. Quotes and code used the window's muted ink and sunk fill the same way.

- `rich-text.css`: links are `var(--matrix-rich-link, currentColor)` and always underlined; quotes keep
  full ink with a bar (`--matrix-rich-quote-bar`, ≥ 3:1); code uses `--matrix-rich-code-fill` with the
  ink. Without a look these default to the bubble's own ink (`currentColor`), which already meets AA on
  its bubble, both sides, light and dark.
- `look/bubble-text-look.ts` + `resolve-look.ts`: for a look with chat tokens, each side's bubble gets
  measured values from its declared fill (`app_bubble` / `owner_bubble`), `bubble_foreground` and the
  accent of the current appearance: the accent only at ≥ 4.5:1 on that bubble (Moon's orange is
  3.70:1 on white and 3.42:1 on paper, so Moon's links draw in `#151515`), a 55% ink quote bar if ≥ 3:1,
  and the strongest ink tint (8/5/3%) that keeps the ink at ≥ 4.5:1 for code.
- Declared colours (`data-mx-color` etc.) are measured against the actual composited surface at runtime
  (`rich-text/surface.ts`), at 4.5:1 (stricter than iOS's 3:1 so every drawn text colour meets AA).

## Verification

| Check | Result |
| --- | --- |
| `vitest run src/matrix/rich-text src/matrix/look src/matrix/app-bots shared/bot-api-rich.test.ts src/matrix/message.test.ts src/matrix/link-preview-media.test.ts src/matrix/notifications.test.ts` | 29 files, 515 tests pass |
| `vitest run src/matrix/app.test.tsx` (includes the new person/agent bubble case) | 589 pass |
| Full `vitest run` (device-approval integration excluded) | 24,908 pass; 20 fail, all outside this slice and environment-bound (native Hermes/launchctl job runners, noVNC archive, gateway setup registry, an ICU weekday label in `message-time.test.ts`) |
| `node src/matrix/rich-text/fixture/rich-text.browser-proof.mjs` (real Chrome, Moon navy / Andy light look / Kit default × light/dark; measures every link, quote bar, quote text, inline code, code block, declared colour and spoiler against its painted bubble, both sides) | pass; Moon incoming link `#151515` on `#FFFFFF` 18.26:1 |
| `tsc -p . --noEmit` | 0 errors |
| `eslint` on touched files | 0 errors |

**Installed-app coverage: none.** Nothing here was run in a packaged or installed Atum, against a live
homeserver, or with the Shell `html_full` flag on. The rendered fixture uses the shipped components and
CSS in Chrome, not the Electron window.

## Known limits

- Spoiler reason (`data-mx-spoiler="…"`) is not shown (no approved copy; same as iOS).
- No syntax highlighting in Matrix HTML code blocks (iOS parity; Markdown keeps Shiki).
- Nesting 49–100 is valid A1 but falls back to the structured plain body (iOS's bound).
- Declared colours re-measure on render and on window theme/appearance changes; a look switch inside an
  open chat re-measures on the next render.
