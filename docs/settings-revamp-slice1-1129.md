# One Settings window, slice 1 (November 29)

Owner request SETTINGS-REVAMP-1127. Plan of record:
`docs/plans/2026-11-27-settings-revamp.md` on the atum-app branch `docs/settings-revamp`.
The owner approved the mockups on November 27 and raised no questions.

**Open the avatar to change Atum. Open a screen's gear to change that screen.
Open an assistant's face to change that assistant.**

## What this slice ships

| Area | Before | Now |
| --- | --- | --- |
| Settings window | Six pages. Account also held Privacy and Protons. This Mac was mapped onto Connections, so its controls were never drawn (the plan calls this a reachability defect). | One window with the full index: **App** (General, Account, Appearance, Notifications, Connections, Devices & Macs, Privacy & security, Billing & Protons, Help, Advanced), then **Screens** (Chat, Work, Team Space, Drive, Store). One section at a time, under a `Settings / App` or `Settings / Screens` breadcrumb. |
| Avatar, ⌘, and the palette's Settings | Opened the last section used. | Always open General with the full index. On a narrow window that is the index itself. |
| Chat gear | Opened the last section used. | Settings › Screens › Chat. |
| Drive gear | Opened General. | Settings › Screens › Drive. |
| Store gear | Opened Protons. | Settings › Screens › Store. |
| Team Space gear | Opened the company overview directly. | Settings › Screens › Team Space. That section lists the selected company's own settings tabs (People, Workspace, AI, Billing, as the member's role allows). Each tab opens the company's native settings in Team Space. The company menu's "Company settings" still opens them directly. |
| Assistant face | Opened the assistant's panel (Now, Files, Controls). | Unchanged; it already matches mockup st-15. Chat › Assistants links to the same card and keeps no copy in Settings. |

### Where each section's controls come from

Every control is an existing component that moved to a new home. Nothing was rewritten or dropped.

- **General**: version and updates first, per the owner's amendment and desktop #162. Then Language and Open at login (On this Mac).
- **Account**: profile and handle, Edit profile, Sign out, Delete account.
- **Appearance**: System, Light or Dark, and text size.
- **Notifications**: delivery and sound, what reaches you, and quiet hours.
- **Connections**: AI plans, home tools, Google, video consent, browser import, apps, and knowledge sources. The owner's "tools everywhere" amendment keeps all of these at App level.
- **Devices & Macs**: this Mac's status, Work on this Mac, keep awake, and the device controls (active Stop and standing grants). Work's switch lives here so it stays reachable after Work leaves the rail (mockup st-05).
- **Privacy & security**: signed-in devices, discovery, chat storage, memory disclosure, activity, location, blocked people, and the recovery key.
- **Billing & Protons**: the personal wallet with balance, top-up and history.
- **Help**: usage sharing and feedback, contact, and legal.
- **Advanced**: unchanged. It holds the assistant chooser, model setup, repair, technical identity, and developer pages.
- **Chat**: muted chats, each linking to its chat, or "No muted chats". Then a Notification preferences link and the Assistants index.
- **Work**: Threads & composer, Appearance, Shortcuts, and More Work settings. Each one opens T3's own page inside Work.
  - When Work is off on this Mac, the section shows one row that links to Devices & Macs.
  - When Work isn't installed, it shows one quiet row.
- **Team Space**: the selected company and its tabs, as described above. Without a company, it shows "No team space yet" and an Open Team Space link.
- **Drive**: View and Group by. They use the same Mac-local atoms (`io.atum.drive.layout`, `io.atum.drive.group`) as the Drive toolbar.
- **Store**: Purchased items (opens the Store's shelf) and Billing & Protons.

### Old entry points keep working

Every old pane id is still accepted as an alias. The table and its test are in `src/matrix/settings-index.ts`.

| Old id | New section |
| --- | --- |
| `account` | Account |
| `assistants` | Chat (the Assistants index) |
| `protons` | Billing & Protons |
| `general` | General |
| `connections`, `apps`, `subscriptions` | Connections |
| `devices`, `cloud` | Devices & Macs |
| `privacy` | Privacy & security (recovery and device review land here) |
| `help` | Help |
| `advanced`, `assistant` | Advanced |

The phone export still reads the shared `MATRIX_SETTINGS_DESTINATIONS` copy, so that file is untouched. The new words are in `src/matrix/settings-index-copy.ts`, in all five locales.

### Work hand-off

The Work section names a page from a closed list: `general`, `chat`, `appearance` or `keybindings`. Main turns the name into T3's `/settings/<page>` route on the Work view's own origin. It is a new `openSettings` request in `shared/matrix-work.ts`, handled by `WorkSurface.openSettingsPage`. The renderer never sends a path or URL, and the parser rejects extra fields. T3 keeps its own history, so its Back returns to where the view was.

## Design decisions

- **Versions in General, Help kept.** The mockups drew a separate "Versions & updates" section. The owner later asked for versions in General, and #162 already put them there. The remaining help items (feedback, contact, legal) stay in Help, so the old `help` links still land somewhere real.
- **The nav's identity block is gone.** The mockups show only the "Settings" title above the index. Your name and handle lead the Account section instead.
- **The Team Space gear asks for its section through a request.** Team Space is drawn outside the window's tree, so it sets a nanostore request (`src/matrix/settings-requests.ts`). The window takes each request once.
- **No section relies on browser storage.** Drive's two values keep their existing Mac-local keys. Nothing new is persisted.

## What remains (plan slices 2 to 5)

| Item | Plan slice | Why it is not in slice 1 |
| --- | --- | --- |
| The native Work gear (inside T3's sidebar) opens Settings › Work, and T3's native Back returns to the Atum section | 4 | The change belongs in the Work fork (`atum-work`). It is a contract change, not desktop code. |
| Keep the open Work thread when a Work settings page opens. Today the view loads the page, and T3 history Back returns. | 4 | Needs T3's in-app router handoff instead of a page load. |
| Split Connections into sub-pages (AI plans, Apps & data, Knowledge sources) and move "Your Macs" rows from Connections to Devices & Macs | 2 | Nothing is lost today: Connections still draws every row. The split moves rows between components. |
| The Atum models provider page (mockup st-04) | 2 | Needs the real-model-names catalog contract. |
| Billing history parity for the Hermes renderer (`/settings?tab=atum:usage`) and the Hermes legacy tab aliases | 3 | Different renderer, not mounted in the Matrix window. |
| Runtime details disclosure naming the assistant before diagnostics (mockup st-16) | 3 | Advanced keeps its existing assistant chooser. |
| Settings search aliases ("Subscriptions", "Your Macs", "Protons", "About") | 2 | No Settings search exists in the Matrix window yet. |
| Migration rehearsal across renderers and Vietnamese and narrow layout sign-off | 5 | Runs after the sections settle. |

## Verification

See "Local checks" below.
