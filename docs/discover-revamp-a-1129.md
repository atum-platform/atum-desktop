# Discover revamp A: the Settings grammar (2026-11-29)

Owner, 2026-11-29: "A for Discover". This builds direction A from the Discover design note
(mockups a-01 home, a-02/a-04 narrow, a-03 Apps shelf, a-05 app sheet). It builds on the quick
fix in `apps/desktop/docs/discover-rows-app-faces-2026-11-29.md` (one action column, squircle app faces).

## What changed

- **One grammar with Settings.** Each Discover page has a display title with one line under it
  (`DiscoverHead`), small section labels and Kit groups of rows. The sections are Settings' own
  `SettingsSection`, and the rows are `ak-row atum-settings-row` (`src/matrix/store/discover-row.tsx`).
  A row is a face shaped by kind (apps squircle, assistants round, skills neutral tiles), a name, one
  line and at most one action on the right edge.
- **The Discover home** (the `featured` shelf) has three short sections: Apps, Assistants and
  Skills. Each shows at most three rows and has a "See all" that opens the shelf. A kind with nothing
  to show is left out. Pets keep their own shelf.
- **The Apps shelf sorts by state.** "In your chats" (Open), "Add to Atum" (Add), "Coming soon" (no
  button) and, rarely, "Not available right now" (no button). Nothing is dimmed: the section label is
  the reason. On the home, a row with no action shows a quiet word in its place.
- **Item shelves** (Assistants, Skills, Pets) use the same sorting: "Ready to use" (Open),
  "Available" (Get or a price) and "Coming soon" (the beta gate; no button, nothing greyed).
- **The "…" menu moved into the app's sheet** (`discover-app-sheet.tsx`). The sheet has the face
  and line, one primary button ("Open chat" or "Add to Atum"; none while the app is coming), "What
  {app} does" rows, then the Show in sidebar switch, New chat, New shared conversation, Remove from
  chats (`AppSheetOptions` in `src/matrix/apps.tsx`) and "Made by".
- **Prices appear only on buttons.** A monthly hire says "/ mo" on its button. No browse shelf shows
  a balance. The balance stays inside the top-up only, as before.
- **Sidebar:** Discover, Apps, Assistants, Skills, Pets, then a hairline, then **Yours** (formerly
  Purchased). Search reads "Search apps and skills". Vietnamese now calls the home "Khám phá", not
  "Cửa hàng".
- **Narrow:** when the store sidebar is folded (compact window or hidden sidebar), the shelves show
  as one row of chips under the title (`shelfChips`, set in `app.tsx` from `compact || !sidebarShowing`).

## Catalog-driven, no per-app code

`src/matrix/store/discover-sections.ts` holds every decision as pure functions over catalog data:

- `discoverAppState`: `roster_state: coming_soon` gives Coming soon. An app with no way in
  (no official chat, screen, addressed chat or link) is "not available". Otherwise it is In your chats
  or Add.
- `discoverAppInYourChats`: an app is in the person's chats when its account is linked, its official
  chat exists and was not deleted (`isAppBotRoom`, not `hidden`), or it shows in the sidebar
  (`appRoster`).
- `discoverAppSections`, `discoverItemSections`, `discoverHomeRows`, `discoverHomeApps`: state
  order, catalog order inside each section, three rows on the home.

The sheet's "what it does" rows come from `description`, `bot.groups` / `supported_modes`,
`matrix_room_context: addressed_only` and `link.mode: external_account`. "Made by" comes from the
verification tier or affiliation. All new words are in `discover-copy.ts` (five locales).

## Decisions taken in the lane

- **A bot app is always openable** (`discoverAppOpenable`). Its setup lives in its chat, so a bot
  that isn't in the person's chats is "Add to Atum", never greyed. The old card disabled Open for a
  surface-less, never-linked bot. Main still refuses with a named failure band if the bot can't be
  reached.
- **The row opens the sheet; the button acts.** Clicking the row (or Enter/Space when it has
  focus) opens the sheet. The action button stops propagation. Item buttons still open the item
  sheet, because buying needs the assistant choice and consent there.
- **Busy feedback kept:** a pending Open reads "Opening chat…" and takes no second click, as before.
- **The Hub hint moved off the row.** A Hub skill's row shows its summary (one line). Get hands off
  to the Skills Hub from the sheet, as before.
- **Purchased is a section label inside Yours**, so "Check Purchased in a minute" stays true.
- `StoreCard` is unchanged because the company marketplace still uses it.

## Verification

| Check | Result |
| --- | --- |
| Behaviour tests: `discover-sections.test.ts` (new), `store.test.tsx` (sections, state sort, one action per row, sheet, home with See all, chips, no balance, prices on buttons), `apps.test.tsx` (row Open/Add, sheet options), `hatch-card.test.tsx` | Pass |
| Typecheck | Only the known missing `@assistant-ui/react-streamdown` errors (and the shiki error that cascades from it). Consumer and electron projects are clean |
| ESLint on changed files | 0 errors |
| `src/matrix` + discover panel suites | All pass, except files that can't load without streamdown (known). Those were also run with a scratch-only streamdown stub, against a clean checkout of the base as well. The only failure unique to this branch was the Store row Open test, now updated. The 52 Discover/Store/rail tests in `app.test.tsx` pass |
| Renderer brand gate (the three renderer builds of `build-matrix-candidate.mjs` with forbidden-root checks, then `renderer-brand.mjs`; scratch streamdown stub) | "Atum branding verified in all three desktop renderers" |
| Playground screenshots: home, Apps, app sheet and Skills, light and dark, 1440 and 760 wide | In the owner's research folder `discover-a-built-1129`. Every row action ends on one right edge |

The playground needs a throwaway Vite config that aliases `node:net` and the uninstalled
`@assistant-ui/react-streamdown` to scratch shims. That config is not committed.
