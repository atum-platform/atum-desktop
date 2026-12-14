# Left-sidebar chrome layout (REQ-DESKTOP-SIDEBAR-CHROME-LAYOUT-01)

Owner UI/UX ruling, 2026-12-14 12:58 ICT: the top of the roster was too cramped. Every desktop screen's left
panel now uses the same chrome:

- **Top search row** (`MatrixPanelSearchRow`, `[data-atum-panel-search-row]`; Team Space's
  `[data-matrix-company-sidebar-search]`): only the search field (with its inline filter where the screen has one)
  and the catch-all `+` New button. Discover/Store has no `+` because nothing is created there.
- **Bottom foot** (`.atum-panel-foot`, Kit shell): the screen's secondary actions on the left and the screen's
  preferences (`MatrixScreenPreferencesButton`, sliders, `data-atum-screen-preferences`) anchored bottom-right.
  The button uses `ms-auto!` because the Kit's unlayered `.ak-iconbtn` margin reset overrides plain `ms-auto`.

| Screen | Top row | Foot, left | Foot, right |
| --- | --- | --- | --- |
| Chats (`app.tsx`) | Search (+ Filter), `+` | Contacts book (`PersonalContactsButton`), Add contacts icon (`data-atum-roster-add-contacts`, when the alias directory is reachable) | Sliders (`data-atum-roster-settings`) |
| Drive (`drive.tsx`) | Search, `+` | Storage meter (when known) | Sliders (`data-matrix-drive-settings`) |
| Team Space (`company-workspace.tsx`) | Search, `+` | Company switcher, Activity, Add people | Sliders (`data-team-space-settings`, with a selected company) |
| Discover (`store/store-sidebar.tsx`) | Search | Top up (when offered) | Sliders (`data-matrix-store-settings`) |

Each foot renders whenever it has at least one control, so the sliders always sit bottom-right even with no
secondary action (Drive without a quota, Store without Top up). Chats' former text "Add contacts" foot action is
now an icon button with the same localized label as its tooltip and accessible name; it stays in the `+` menu too.
No new strings were added.

Verification: `app.test.tsx` asserts on all four screens that the search row holds only search/filter/`+`, and that
the foot ends with the one sliders button (`ms-auto`); the Contacts suite asserts Contacts, Add contacts, then
sliders in the Chats foot, and that none of them are on the search row.

During review, a Chromium fixture with the compiled desktop CSS measured the sliders at the 8 px end gutter
in a 220 px foot with no left controls, with both Chats buttons, and with a long company name and both Team Space
actions. The plain utility had left 180 px of space after the lone button.
