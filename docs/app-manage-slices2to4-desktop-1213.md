# Integrated app panel: About, management routes and Conversation, slices 2–4 (desktop) · December 13, 2026

Owner request (2026-12-12): "yes let's do the account management and settings section too, make it
standard across all apps". Plan: account-settings plan revision 3 (coordinator session memory
`integration-seams-1212/account-settings-plan.md`, §6, §7, §8.2, §8.5, §8.6, R3-A2, R3-A3, R3-C1).
Desktop lane L3, slices 2, 3 and 4, on top of slice 1 (#359) and the copy lock (#360). Built, not
live: local commit only, no push, PR, CI or release from this lane.

Nothing names an app. Every branch reads a declared field (`description`, the About fields,
`app_manage`, `launch.profile`, `bot.transport_mode`) or the open chat's room.

## Slice 2 — About

- `shared/app-public-url.ts` (new): `isAppPublicUrl`, vendored verbatim from atum-platform
  7a6297b69 (#1196) `packages/protocol/src/app-catalog.ts` (`AppPublicUrlSchema`): https only,
  canonical, lowercase DNS host (no IP literal), no credentials, query or fragment, restricted path.
- `shared/app-catalog.ts`: optional flat `developer_name`, `website_url`, `privacy_url`,
  `terms_url`, `support_url` on `AppDescriptor` (catalog v1 and v2). Each field is decoded on its
  own by `parseAppAbout`: a URL outside the rule or a developer name outside 1–120 characters is
  dropped, never failing the catalog; absent fields leave the descriptor unchanged.
  `appAboutShown` = description or any declared field.
- Panel: an **About** section ("About {app}", glyph `info`) opens an in-panel About screen under
  the panel's Back. The screen draws only declared rows: description, Developer, Website, Privacy
  policy, Terms, Support. Each link row shows its host as the trailing value, carries
  `aria-description` "Opens in browser" and opens through the existing `window.atumMatrix.openLink`
  (main's `matrixOpenLink` re-checks) only when `isAppPublicUrl` holds.

## Slice 3 — `atum.app-manage/1` and R3-A2

- `shared/app-manage.ts` (new): `APP_MANAGE_PROFILE`, `APP_MANAGE_NEGOTIATION_HEADER`, and
  `decodeAppManage` (strict shape; at least one role; distinct ids; each a `menu` route with
  `session: "required"`, not the chat's open route). Anything else is ignored as a whole with the
  closed log line `app_manage ignored reason=invalid`; the manifest and its Pages are untouched.
- `electron/matrix/account.ts`: the manifest GET sends `Atum-App-Manage-Profile: atum.app-manage/1`
  beside `Atum-App-Panel-Profile`. An older Shell ignores it and omits `app_manage`.
- `electron/matrix/app-workspace.ts`: decodes `app_manage` into the manifest surface (main keeps it,
  so the launch controller can see it) and passes `manage` and `launchV2` on `MatrixAppMenu`.
- Panel: role ids are removed from Pages (so no duplicate and no ⌘1–9 shortcut). **Manage account in
  {app}** appears under Account only when `account_route_id` was received; **App settings** under
  Settings only when `settings_route_id` was received. Both use the route's declared glyph and the
  page row's gate (closed with "Connect {app} through Atum to open this page." under it).
- **R3-A2.** `AppViewOpenInput.purpose: 'manage'` travels renderer → IPC → controller. In
  `navigateAttempt` a management open (the purpose, or a route this same manifest names as a role)
  never takes the `session: 'none'` plain page or the `openRouteWithoutSession` v1 fallback; it
  needs a signed `surfaces.launch`. A session-free role is refused `route_session_not_required`.
  The purpose is part of the in-flight join key and is updated on a reused container. Ordinary
  pages are unchanged. On refusal or failure the page area shows "Couldn’t open this page right
  now." with "Try again" (fresh launch); a `not_linked`/`unlinked` refusal shows "Connect {app}
  through Atum to open this page." with the existing Back to chat action.
- **R3-A3.** `manage.permission.withdrawn.v2` is drawn only when `withdrawnV2Shown` holds: Bot API
  transport, a validated manifest declaring `atum.app-launch/2`, and `BOT_API_WITHDRAW_ENFORCED`
  (still `false` until 0630 is confirmed live). Unknown or v1 profiles keep the neutral line.

## Slice 4 — Conversation (R3-C1)

- `src/matrix/app-bots/conversation-section.tsx` (new): **Pin/Unpin** (existing `useRoomFlag`,
  pin limit and `favourite` command), **Notifications** (the room's levels, now shared through
  `useRoomNotificationMode` + `MatrixRoomNotificationLevels` extracted from
  `notification-level-menu.tsx`, which the header menu uses unchanged), **Background** (asks the
  chat header's own `ChatLookPicker` to open; focus mode first returns the chat its column).
- `workbench.tsx` hands the bot DM's room plus `onConversationFail` / `onConversationBackground`
  from `app.tsx`; without them, or for a room not joined, the section is absent.
- **No Delete chat and no Remove app in the panel.** Delete chat stays in the header menu only.

Order on the home (plan §6): Identity, Pages, Account, Settings, Conversation, About.

## Copy

All new strings are the locked VI/EN table (`account-settings-copy-l0.md`): `sectionAbout`,
`sectionConversation`, `about.{row,title,developer,website,privacy,terms,support,opensInBrowser}`,
`account.manageInApp`, `settings.appSettings`, `routeNeedsConnection`, `rowUnavailable`
(`manage.row.unavailable.retry`), `settings.consent.withdraw.doneV2`. A scripted comparison against
the table matched all 32 EN/VI strings verbatim. `ja`, `zh`, `zh-hant` read English.
Conversation rows reuse the chat menu's existing words.

## Fixtures

`shared/__fixtures__/app-manage-v1/` and `shared/__fixtures__/app-catalog-v1.2/` are copied
byte-for-byte from atum-platform 7a6297b69 `spec/app-manage/v1/fixtures` and
`spec/app-catalog/v1.2/fixtures` (the L2 real-DB wire captures and the public URL vectors; generic
slugs only). They match the coordinator's `l2-wire-fixtures` copies byte for byte.

## Decisions taken

1. Per-field About decoding on the client (drop one bad URL, keep the rest); the platform omits all
   About fields on a projection failure, so in practice the client never sees a mixed set.
2. An invalid `app_manage` is ignored as a whole, like `app_panel`.
3. Main infers a management open from its own decoded roles as well as from the renderer's purpose
   (defence in depth). Per R3-A1 no Bot API v1 manifest carries roles, so no ordinary page changes.
4. The management page's failure state reuses `AtumAppView`'s panel state (one line, one action)
   with the locked words, rather than a second state on the home row.
5. App-owned rows use the route's own declared glyph; labels that carry the app name wrap at 280 px.

## Verification (Node 24.21.0, from `apps/desktop`)

| Check | Result |
| --- | --- |
| `tsc -p tsconfig.electron.json --noEmit` | pass |
| `tsc -p tsconfig.consumer-browser.json --noEmit`, `check:boundary` | pass |
| `tsc -p . --noEmit` | no errors in changed files; 9 pre-existing errors from `@assistant-ui/react-streamdown` missing in the shared `node_modules` (markdown/shiki files, untouched) |
| `vitest --project ui` app-bots + conversation-menu + workbench + menus + `src/app/atum` | 53 files, 1097 pass |
| `vitest --project electron` app-workspace, app-connection, `electron/app-view/`, account-domain, app-host-composition, app-menu, `shared/` | 2154 pass, 1 fail: `shared/setup-methods.test.ts` needs Python `dotenv` (environment, unrelated) |
| Mutation | disabling the R3-A2 guard fails 3 controller tests (restored) |
| Real Chromium (scratch harness, Vite + Chrome), 280 and 380 px, VI and EN, home and About | no horizontal overflow; every row inside the panel; Pages = `home` only |
| `eslint` on changed files | 0 errors |
| `scripts/pre-push-public fb536b27 HEAD` | **denied, review required** for the vendored fixtures only (below); no other file adds a guard match |

### Public guard: coordinator review needed

The guard's generic patterns match synthetic values in the vendored platform fixtures, which are
copied byte-for-byte and cannot be edited: the 12-digit tails of the fixture UUIDs
(`19000000-0000-4000-8000-0000000000NN`, pattern class 6) and the rejected credential-in-URL
vectors (a userinfo part before an example host) in `public-urls.json` (class 7). No real
identifier is involved. This lane does not approve its own outbound content; the coordinator can
add these digests to `scripts/public-boundary.json` `reviewed_blobs` (the
`chore(outbound): approve …` precedent) after review:

```text
ad0e49c91292b35fd8b2e70820de42ccc0db56f9384bb67e29e3ca01292252a3  apps/desktop/shared/__fixtures__/app-catalog-v1.2/public-urls.json
e8450b237f0eb18d012d1b973e30d543be4f7262253beeca87935c16f36bd42f  apps/desktop/shared/__fixtures__/app-catalog-v1.2/signed.invalid-about-url.response.json
0380b26c3f0019a9a1470e37d8c2c95eaec06b4949718fd549102b672f289aa4  apps/desktop/shared/__fixtures__/app-catalog-v1.2/signed.with-about.response.json
58aa7ff7a840ba29f98b4ca866256d5f96005aa0978470d9cf24465eb5eafcf7  apps/desktop/shared/__fixtures__/app-catalog-v1.2/signed.without-about.response.json
b6e635c8a671caff6b6c10a169ed323228d8c5186a1d62277feb63825f59dea7  apps/desktop/shared/__fixtures__/app-catalog-v1.2/wire/desktop-catalog-about.json
b6e635c8a671caff6b6c10a169ed323228d8c5186a1d62277feb63825f59dea7  apps/desktop/shared/__fixtures__/app-catalog-v1.2/wire/ios-catalog-about.json
f2f967ee1123a7f40c19afaf9f52f40ce034e6071d87aed7879fabd743880732  apps/desktop/shared/__fixtures__/app-manage-v1/wire/desktop-manifest-bot-api-v1-dropped.json
164866a29e872cd75ae23f86bce225cb1542f814bb8639714cffc5ae672a044b  apps/desktop/shared/__fixtures__/app-manage-v1/wire/desktop-manifest-bot-api-v2-manage.json
06d2cb2b84a431e972ff79eb9dcf342229d74b520e1d163c0bcf239a80e284e2  apps/desktop/shared/__fixtures__/app-manage-v1/wire/desktop-manifest-dropped-session-free.json
f57ff4e2689f6aa5dc2ee072e2f5d11d25cf0c40740d07ddb05f9efce4156295  apps/desktop/shared/__fixtures__/app-manage-v1/wire/desktop-manifest-manage.json
c9f46e92ae7f4c441b6649fa6ebf4a985e098605f0df1fc994b8859b726b6be5  apps/desktop/shared/__fixtures__/app-manage-v1/wire/desktop-manifest-no-manage-header.json
cb6536aafcea3319948b41129867b3384f4d9ce2e3b2511eacfb3af7d6739546  apps/desktop/shared/__fixtures__/app-manage-v1/wire/ios-manifest-bot-api-v1-dropped.json
e09cb7491ae1895b901772802dbd4483bce735935f8d96623578dba84e686728  apps/desktop/shared/__fixtures__/app-manage-v1/wire/ios-manifest-bot-api-v2-manage.json
9c9fb4cbc3db011d63328483567e2de7a9a6a51a5a6afe20b794c7a10bf66cc7  apps/desktop/shared/__fixtures__/app-manage-v1/wire/ios-manifest-dropped-unlisted.json
e6735fd757116b92b961bd45c47c021f7d81f9f0b4dc178b87c6e194808ca6c0  apps/desktop/shared/__fixtures__/app-manage-v1/wire/ios-manifest-manage-without-review.json
d3e8fa2e05fbe96ee2fafa95ce46ac060b4a20e195f0418139a1c4876b089ac1  apps/desktop/shared/__fixtures__/app-manage-v1/wire/ios-manifest-review-manage.json
```

Not run: Playwright E2E, packaging, installed app, live acceptance (plan §8.6 live rows).

## Review round 1 fixes (2026-12-13)

The cross-family Round 1 review returned HOLD on three P1 findings. Each fix carries a test that
fails without it (checked by reverting the production change and re-running).

- **P1-1, Open in browser on a management page (R3-A2).** The panel's More menu no longer offers
  Open in browser while the selected page is an Account or Settings role. Main enforces the same
  rule in `controller.external`: it throws `navigation_blocked` when the view's effective purpose is
  `manage`, when its route is a role any manifest it read declared, or when the guest navigated
  onto a declared role page. Ordinary pages keep the action unchanged. Tests: controller (signed
  management view, refused management view, role inferred in main, ordinary view navigated onto a
  role, ordinary page allowed) and panel (signed and refused management pages hide the item,
  ordinary page still opens).
- **P1-2, menu refresh downgrading a management selection.** The panel's selected-page state now
  stores `purpose: 'page' | 'manage'` with the route. A role row selects `manage`; a page, a ⌘
  shortcut or the default page selects `page`; a bot route request is `manage` only when the
  current menu names it as a role. The purpose survives menu refreshes, Retry and visibility
  changes until a new selection replaces it. A fresh menu may upgrade a selected page to `manage`
  (stricter) but never downgrades one. Main latches the classification on the view record: the
  create-time and every navigation-time manifest add their role ids to `record.manageRouteIds`, and
  a same-route reopen of a reused view keeps `manage` even when the renderer omits it. Tests:
  controller reload after the role is dropped stays signed-only with the refusal; v2 same-route
  reopen keeps the classification while a different route is a new intent; panel refresh keeps
  `purpose: 'manage'`, the locked failure + Try again and the connection copy.
- **P1-3, cold-open refusal before the renderer adopts the view id.** `AtumAppView` now holds the
  latest lifecycle state per view id that arrives before its open reply, and replays only the
  adopted view's state on resolution. A superseded opening (`active` false) drops it, a destroyed
  event never erases a held refusal, and notices are not held. The IPC contract is unchanged:
  the renderer subscribes before it sends `open`, so every state main emits for the new view is
  seen. Tests: locked failure + Try again and the connection notice with the refusal arriving
  before and after `open` resolves, and an early state for a different view id is ignored.

P2 items: the three remaining iOS manifest captures (Bot API v1 drop, Bot API v2 roles, unlisted
drop) now feed the shared decoders in `shared/app-manage.test.ts`, so all ten manifest captures
are tested. `appAboutShown(app, locale)` now mirrors the About screen: a description in the active
locale or its English fallback, a non-blank developer, or a link that passes the public URL rule.

## Left for later

- Flip `BOT_API_WITHDRAW_ENFORCED` once 0630 is verified live (also enables the v2 line).
- Slice 5 (Connect / Reconnect / agree again where reachable). Delete chat and Remove app in the
  panel stay deferred (R3-C1).
