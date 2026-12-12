# Desktop: screen Preferences wear sliders, left of the plus (2026-12-12)

Owner request (via Platform, 2026-12-12). Each screen's own Preferences button now uses Phosphor `SlidersHorizontal`.
The gear means the account's global Settings only. Placement correction from the same day: wherever a header row
has both controls, sliders sit immediately left of `+`, and `+` stays rightmost (Search → sliders → +).

## What changed

| Screen | Before | After | Opens |
| --- | --- | --- | --- |
| Chats | gear in the panel foot | Search (Filter inside) → **sliders** → + | Settings › Screens › Chat |
| Atum Drive | gear in the panel foot | Search → **sliders** → + | Settings › Screens › Drive |
| Discover | gear in the panel foot | Search → **sliders** (Discover has no plus) | Settings › Screens › Discover |
| Team space | gear in the panel foot, next to Add people | Search → **sliders** → + | Settings › Team Space |

- One shared header button, `MatrixScreenPreferencesButton` (`apps/desktop/src/matrix/panel-search.tsx`), styled like
  the plus and the filter (28 px `ak-iconbtn`, `Tip`, `aria-label`).
- The foot copies are gone, so each screen has exactly one Preferences control. A foot now renders only when it still
  has content: Add friends (Chats), storage (Drive), Top up (Discover). Team Space keeps its company switcher and
  Add people.
- Unchanged: accessible names (`Settings`, from existing copy), the `data-atum-roster-settings`,
  `data-matrix-drive-settings`, `data-matrix-store-settings` and `data-team-space-settings` hooks, every target pane,
  the Chats filter menu (Funnel: All, Unread, Favourites, …, plus "Search in"), the avatar menu's
  **Settings** (gear, General) and ⌘,. No new copy was added.

## Not changed (deliberately)

- Work: its Preferences control is drawn by the separate Work runtime and repo. The Platform coordinator owns that.
- Gears that are not screen Preferences stay gears: the account menu's Settings, Team Space's company menu
  "Company settings" (company administration), a group room's settings, and the pet's settings.

## Verification

- New full-app test in `apps/desktop/src/matrix/app.test.tsx`: "puts each screen's sliders preferences left of its
  plus and keeps the gear for global Settings". Through the real rail and buttons it:
  - checks each screen's row order and that the icon is sliders;
  - checks there is no second Preferences button and no gear on any of those panels;
  - opens the Chats filter menu and finds Unread and Favourites;
  - clicks each sliders button and checks that Settings opens on the right section;
  - checks that the avatar's Settings is still the gear and opens General.
- `vitest --project ui` on `src/matrix/app.test.tsx` plus the drive, store, team-space, company-workspace,
  roster-filter and panel-search tests; `tsc --noEmit -p apps/desktop/tsconfig.json`; ESLint on the changed files
  (no new warnings).

The existing Chats filter sits inside Search, with its own trigger outside the input label. The two adjacent header actions are Preferences and New. The Work branch uses the same arrangement.
