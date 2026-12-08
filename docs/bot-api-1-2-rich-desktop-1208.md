# Bot API 1.2 rich messages on desktop: cards, typed buttons, link previews, silent notifications

Date: 2026-12-08 · Slice A2-W (reader, renderer, preview, panel and notification side)

Normative contract: atum-platform `spec/bot-api/v1.2/README.md` and
`packages/protocol/src/bot-api-rich.ts` (`parseBotApiRichRenderModel`, Reader Rules R1–R7).
The send side (`appBotApiSend` carrying `rich`) is PR #302 (`feat/bot-api-1-2-rich-sdk`). This
slice changes no send path and stays clear of that PR's hunks.

Every behaviour here is app-agnostic. Nothing names an app, slug, route or brand; the app a message
belongs to is always the catalog app whose official bot sent it.

## One reader

- `packages/bot-api-v1.ts` (the stale 0.7.36 mirror, mostly unused adapter types) is deleted. The
  frozen v1 identifiers the client uses now live in `apps/desktop/shared/bot-api-protocol.ts`.
- `apps/desktop/shared/bot-api-rich.ts` mirrors the platform reader line for line (same Zod 4.6.6
  shapes, R5 degradation and R6 strict validation). `shared/fixtures/bot-api-rich-v1.json` is a
  verbatim copy of the platform conformance file (atum-platform `752447b3c`); every
  `reader_vectors` case is asserted in `shared/bot-api-rich.test.ts`. When the platform file
  changes, copy it again and rerun that test.
- `src/matrix/app-bots/bot-api.ts` reads the rich block only after the v1 metadata is valid, from
  the content the message shows (a same-sender edit's `m.new_content`, never a replacement's top
  level), and never from an encrypted event. A rich block that fails any rule is dropped alone; the
  v1 message is unchanged. `BOT_API_RICH_SUPPORTED_FEATURES` is empty, so any `requires` drops it.
- `shared/bot-api-room.ts#authorizedBotApiRich` draws it only for the exact catalog bot that sent
  it, in a plain room.

## What people see

`src/matrix/app-bots/bot-api-rich.tsx` + `bot-api-rich.css` (Kit tokens only):

- The rich `text_html` (through the existing safe `MatrixBotApiText` subset) or the plain body.
  Never the v1 `formatted_body` fallback tail. The rich keyboard replaces the v1 keyboard.
- Cards: `stack` (column) or `carousel` (horizontal scroll with snap, the next card peeking).
  Eyebrow, toned badge (`neutral` / `positive` / `warning` / `critical` → Kit fill/ok/warn/danger),
  title, subtitle, label/value fields, footer, up to three buttons. A card action makes the whole
  card one target; its buttons stay pressable above it.
- Buttons:
  - `url`: the person's browser (`window.atumMatrix.openLink`), HTTPS without credentials only.
  - `route`: when the message's app is this room's own one-to-one app and is ready, the click reads
    the app's declared menu; a declared route opens in the in-app panel through the same
    `onAppAction` path as the composer "+" menu. Otherwise (group, undeclared route, unreadable
    menu) it opens the button's own `url`, without `start_param`.
  - `reply`: live only in the confirmed one-to-one DM of this owner and this catalog bot (joined,
    known members, nobody else joined or invited), outside threads, on the room's newest incoming
    message, with a ready composer. It is re-checked at the moment of sending against the newest
    render's room, so a DM that just became a group sends nothing. It sends through
    `composer.resend`, which never replaces the draft. Otherwise the button is shown disabled.
- A photo message keeps its picture and caption; its keyboard and cards come from the rich block.

No new copy: every visible string is the bot's own.

## Route launch with `start_param`

`AppBotRouteRequest.startParam` → `AppBotPanel` (a fresh page opening per request) →
`AtumAppView` → `AppViewOpenInput.start_param` → main's `app-view/controller.ts`:

- rejects anything outside `^[A-Za-z0-9_-]{1,64}$` (`route_unknown`);
- treats `(route, start_param)` as its own live view key, so an open page is never re-targeted;
- appends `#atum_start_param=<value>` only to an `atum.app-launch/2` launch URL that
  `parseAppLaunchIssue` already validated (`appendAtumStartParam` in `shared/app-view/protocol.ts`
  refuses a URL with any `#`, credentials or non-HTTPS). Plain `session: none` pages, v1 launches
  and fallback URLs never get it. The platform launch request never carries it. The landing-header
  check still compares the fragment-free launch URL.

## Link previews

Bot API messages no longer have their text mined for links. Their only possible card is the one URL
an authenticated rich block names with `link_preview: { mode: "url" }`, through the same
`previewable` checks (`matrixBotLinkPreviewUrl`). Both sides enforce it: the renderer
(`link-previews.ts`, given `authorizedBotApiRich`) and the SDK reader that actually asks the
homeserver (`link-preview-media.ts`, from the raw event; an official bot event carrying either Bot
API key counts, even with malformed metadata, so it fails closed). People's messages and legacy
app bot messages without Bot API metadata are unchanged. Encrypted rooms still never preview.

## Notifications

- SDK (`src/matrix/notifications.ts#matrixBotApiNotificationHint`): for a plain event in a plain
  room from an official bot sender with a bound rich block, the hint carries
  `botApi: { sender, silent, pushPreview? }`. `pushPreview` is included only while message previews
  are on, sanitized and bounded to 160.
- Main (`electron/matrix/notifications.ts`): applies it only when `sender` is a catalog app's bot
  and the target room is `encrypted === false`. `silent` forces `silent: true`; `pushPreview`
  replaces the body only when previews are on. Muted rooms, own messages, DND, private-CoS rooms
  and focused rooms are filtered exactly as before. A malformed `botApi` is dropped alone
  (`ipc-policy.ts`).

## Verification

See the commit body for the exact command table. Focused suites: `shared/bot-api-rich.test.ts`,
`shared/app-view/start-param.test.ts`, `src/matrix/app-bots/bot-api-rich.test.tsx`,
`src/matrix/link-preview-media.test.ts`, `src/matrix/notifications.test.ts`,
`electron/matrix/notifications.test.ts`, `electron/matrix/app-host-composition.test.ts`.

## Known limits and follow-ups

- The SDK does not know the catalog, so its link-preview and notification readers trust only the
  official `@app-…` sender shape plus the bound rich block; catalog matching happens in the
  renderer (previews) and main (notifications).
- Route launch needs one menu read per click; the menu is not cached in the renderer.
- No live provider or packaged-app proof in this slice; behaviour is verified with unit and
  composition tests only.
