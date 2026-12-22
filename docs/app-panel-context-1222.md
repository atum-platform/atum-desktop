# The app page beside a chat, as a hint to its bot

A person reads a report in an app's side panel and asks that app's bot "how
about this?". The bot could not know what "this" was. With this change an
ordinary message to the bot can say which of the app's pages was open.

The contract is `atum.panel-context/1` (platform `spec/bot-api/v1.7`). It is off
until the server grants it to an app: desktop asks with a header on the
workspace read and does nothing without the answering `panel_context` field.

## What happens

1. Main watches the address of the panel's own native view. The longest
   declared route it stands on is the page. Chat, purchase, account, settings,
   sign-in, commerce and launch pages are never named. A path is shared only for
   a page's exact root or a reviewed detail page; any other page goes by its
   route alone.
2. A page that has the panel script may add the item open on it (`context` in
   `atum.panel/1`). Main gives each visit a fresh nonce and drops anything for
   another visit, origin, frame or path. Every navigation, reloads of the same
   address included, forgets the item and the revision.
3. The composer shows one line, `Đang xem: …` / `Viewing: …`, with a button that
   leaves the page out. The window holds a label and three opaque strings (app,
   view, revision). It never sees the address or the item's ID.
4. On Send the window passes only those three strings. Main rebuilds them, then,
   as the last step before dispatch, resolves them against its own view, room,
   account and catalog. Anything stale sends the message without the page.
5. The SDK reads the room's members afresh. The page goes only to a chat holding
   this person and the app's bot, with nobody else now or before. Any doubt, or
   three seconds without an answer, sends the words alone.
6. The value sits in the message content under `io.atum.app_bot.panel_context`,
   so an encrypted chat encrypts it.

## States

| State | Pill | Message |
|---|---|---|
| No grant, expired grant, app not a Bot API app | none | as before |
| Page loading, navigating, failed or closed | none | as before |
| Panel hidden, covered by a dialog, or another room or account | none | as before |
| Home, chat, account, purchase or an undeclared page | none | as before |
| Declared page | page name | route, and path when shareable |
| Declared page with a named item | page · item | route, path and item |
| Pill dismissed | none until that draft is sent | as before |
| Reply, thread, edit, photo, task, room mention, /start, paused box | none | as before |
| Page changed between the pill and Send | changes with it | words alone |

## Sending again

An unsent message keeps exactly the content it was first written with. Before
every retry, automatic or by hand, the audience is read again. If it changed the
message stays unsent (`matrix_app_bot_audience_changed`) for the person to
discard; it is not rewritten and sent without its page.

## Known limits

- A dismissal lives in memory. Restarting the app shows the pill again for a
  draft that was left in the box.
- The grant lasts as long as the workspace answer it came in, five minutes.
  While a granted page stays open and Atum is focused, main reads the workspace
  again when that runs out, at most once a minute.
- The per-app page list in `shared/app-panel-context.ts` repeats the platform's
  `route_policy`. A new detail page has to be added in both places. If only the
  platform has it, the page goes by its route alone.
- The shared fixtures were copied from the platform pack while it was in review.
  See `apps/desktop/shared/__fixtures__/panel-context-v1/README.md`.
- Nothing here was run against a live server or an installed app.

Hints, paths and labels are not logged.

## Desktop review on 2026-12-22

Reviewed `7f5bd719..a5402719`. Only a panel view with a finished main document
can issue a revision. A malformed guest update no longer consumes the final
clear reserved for overflow. The composer, main and SDK exclude typed start
commands. Main requires a joined pair and the SDK counts the raw membership
rows before projection so a malformed third row cannot disappear.

The SDK checks the original event again after queueing or encryption. It also
guards the HTTP retry that Matrix can issue inside one scheduler attempt after
a token refresh. This replaces the five-second audience cache. The tests
simulate both a blocked queue and a token change with a third person joining.

All 19 copied fixtures matched Platform `a9a1661f` byte for byte, including
the two name mappings in the fixture README. To reproduce the Desktop part
of the seam from the repository root, set `F` to that pack's fixtures directory.
The Platform, app and SDK portions of the assembled run are separate gates.

```sh
export PANEL_SEAM_DIR="$(mktemp -d)"
cp "$F/guest.context.json" "$PANEL_SEAM_DIR/"
(cd apps/desktop && npx vitest run electron/app-view/controller.test.ts src/matrix/panel-context.test.ts)
cmp "$F/matrix.event.json" "$PANEL_SEAM_DIR/matrix.event.json"
unset PANEL_SEAM_DIR
```

## Verification

From `apps/desktop`:

```sh
npx vitest run --project electron shared/app-panel-context.test.ts \
  electron/app-view/panel-context.test.ts electron/app-view/controller.test.ts \
  electron/matrix/app-workspace.test.ts electron/matrix/app-panel-preload.test.ts \
  electron/matrix/ipc-policy.test.ts electron/matrix/account-domain.test.ts
npx vitest run --project ui src/matrix/panel-context.test.ts src/matrix/app-bots/panel.test.tsx
npx vitest run --project ui src/matrix/app.test.tsx -t "panel page beside it"
```

On an 8 GB Mac, Node's default heap (about 2 GB) is too small for the
typecheck: it stops with an out-of-memory error, not a type error. Run it with
`NODE_OPTIONS=--max-old-space-size=4096`.

`main-owner-device-repair.test.ts` runs slices of `main.ts` in a VM, so a name
`main.ts` newly calls before dispatch must be added to that harness too.

`src/matrix/panel-context.test.ts` takes a page's own bytes through the real
tracker, IPC parser, main resolver and SDK, and compares the request body with
the pinned Matrix event. For the platform's assembled run set `PANEL_SEAM_DIR`:
the controller and SDK tests then read `guest.context.json` from that folder,
and the SDK test writes the `matrix.event.json` it sent there.

### Full suite on 2026-12-22 (Node 22.23.1, 8 GB Mac mini shared with other jobs)

`npm test` does not pass on this machine. Twenty tests fail the same way on the
base commit `7f5bd719`:

- 17 need the repository's Python environment (`.venv`, `ruamel`), absent here:
  `mac-job-runner`, `mac-job-startup`, `conversation/jobs` and `setup-methods`.
- 3 in `agent-screen` use the `CloseEvent` global. They pass on Node 24.

Under load other tests time out too, mostly in `src/matrix/app.test.tsx`, and
which ones changes from run to run. Run a failing file alone before believing it.
