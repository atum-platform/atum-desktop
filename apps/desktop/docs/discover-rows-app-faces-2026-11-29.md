# Discover rows and app faces (2026-11-29)

Owner, 2026-11-29: "in Discover, Apps - the open button for some reason not aligned like the other
item types?" and "I think apps should be squircle everywhere; helps distinguish from agents and
human chats".

## What changed

- **One row on every Discover shelf.** Apps, the item shelves and Purchased share the store row
  (`.atum-store-card`, `.atum-store-app`, `.atum-store-owned` in `src/styles.css`): one hairline
  that starts at the words, and the action (`data-store-row-action`) as the row's last cell. An
  app row's words now take the free width, so Open and "…" end on the same right edge as every
  other shelf's Get or price. Before, they followed the name and zig-zagged.
- **Dimmed apps say why.** An app that cannot open (`availability: unavailable`) dims only its
  tile and shows "Coming soon" (`roster_state: coming_soon`) or "Unavailable" in place of its
  subtitle. A working app is never dimmed.
- **Apps are squircles everywhere on desktop.** `src/matrix/avatar-face.ts` is the one rule:
  it reads the catalog's bot identities and the SDK's bot-chat markers (kind data, never slugs)
  into `$matrixAppFaceUsers`, which the window binds from each snapshot. `MatrixPresenceFace`
  (every member face: roster, chat, info panel, mentions, forward list), the members list and
  stack, person and search rows, the command palette and one-to-one chats with an app's bot all
  set `data-face="app"`. One CSS rule (`.atum-avatar[data-face='app']`) draws the squircle.
  People and assistants stay round, and a hireable assistant's Store tile is round too.
- **Round artwork reads as the app.** Andy's published artwork is a circle on clear corners, so a
  squircle frame still looked round. App faces now put that artwork on the app's accent, which
  matches Andy's circle, so it renders as a solid squircle.

## Verification

- `npm run typecheck`, lint on changed files (0 errors).
- Vitest: store suites, `avatar-face.test.tsx`, roster, presence, apps, conversation controls,
  member avatar, person info and search, app catalog, assistant avatar, playground fixtures and
  the full `app.test.tsx` (818 tests).
- Renderer brand gate over a fresh `vite build` of `matrix.html`; `scripts/atum-branding.test.mjs`.
- `node scripts/discover-shots.mjs <vite-url> <out> [chromium]` screenshots Apps and Skills in
  light and dark at two widths, plus Andy's chat and the roster. It fails when a shelf's row
  actions do not end on one right edge. On main the Apps shelf ends at 8 different x positions;
  after this change it ends at one.

## Known follow-ups

- Platform data: Andy's catalog icon and bot avatar are round artwork on transparent corners
  (`andy-avatar.svg` / `andy-bot.png`). The full-bleed `andy-bot-v2.png` from 2026-10-17 would
  make every client (including the phone) draw a clean squircle with no accent fallback.
- The Vite dev playground fails to load on main: since #149 the renderer imports
  `shared/browser/update-restore.ts`, which imports `shared/browser/policy.ts` and `node:net`.
  The screenshots above ran with a throwaway Vite config that aliased `node:net` to a shim.
- Phone (`atum-mobile`, separate repo): the same rule needs app chat faces (roster, chat header,
  sender avatars) drawn with `appIconCornerRatio` from the catalog bot identity, not a circle.

Built direction A (the Settings grammar) on top of this quick fix: the repository's `docs/discover-revamp-a-1129.md`.
