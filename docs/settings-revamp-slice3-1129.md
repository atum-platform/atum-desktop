# One Settings window, slice 3 (November 29)

Owner request SETTINGS-REVAMP-1127. Plan of record: `docs/plans/2026-11-27-settings-revamp.md` on the atum-app branch
`docs/settings-revamp`. Slice 1: `docs/settings-revamp-slice1-1129.md`. Slice 2: `docs/settings-revamp-slice2-1129.md`.
The owner approved the plan and mockups on November 27 and said on November 29 to push forward on all fronts.

Plan row 3: *Team Space, Drive, Store and assistant card entrances; scoped Hermes pages and deep links.* Acceptance: both
entrances open identical controls; change the Drive layout and reopen; two companies and roles; two assistants; a read-only
member; no purchases; an unavailable legacy editor; archived chat restoration.

## What changed

| Area | Change |
| --- | --- |
| Team Space | The section shows the member's **role** beside the company ("Owner", "Admin", "Member", mockup st-12), then the tabs that role opens. The summary now outlives the Team Space screen, so the avatar's Settings › Team Space shows the same company and tabs as the gear. Team Space re-reads authority when a tab opens it. When no company is selected yet, the section lists the account's **memberships** from the navigation-only directory cache. Each one opens Team Space on that company. No membership still shows one "No team space yet" state. |
| Drive | View and Group by are unchanged: the same Mac-local atoms as the toolbar, kept across reopen and restart. New: one **Google Drive** link ("Your Google files, in Connections.") that lands on Connections › Google. This is the link slice 2 deferred. Atum Drive's own sync and its reconnect stay in Drive. |
| Discover | The section is named **Discover** (the rail rename from the train) in all five locales. It still holds two links, Purchased items and Billing & Protons, and shows no balance. Typing the old "Store" in the palette finds it. |
| Assistant card | The card's "…" menu gains **Advanced settings**. It opens Settings › Advanced with that assistant chosen: the same runtime pages the avatar reaches by picking it there. It shows only when the assistant has runtime pages on this Mac. A card in a sheet closes first, so two modals never stack. |
| Advanced | The developer pages now name their assistant ("Lan's pages", mockup st-16). A request naming an assistant this account doesn't have changes nothing; it never targets another assistant. |
| Search | The palette also finds Team Space ("Company settings"), Drive ("Group by", "Google Drive") and Discover ("Store", "Purchased items"). |
| Hermes renderer: archived chats | **Archived chats** is in the everyday navigation (plan: "Chat › Archived chats"), not behind Advanced. The old `?tab=sessions` link opens it, and Unarchive restores a chat as before. |
| Hermes renderer: scoped pages | A profile's own pages (its config sections except Appearance, Providers, API keys, Plugins) say **"For the *name* profile"** once there is more than one profile. Archived chats list every profile and Appearance is renderer-wide, so they carry no label. |
| Hermes renderer: unavailable editor | A `?tab=` this renderer has no editor for (an older or newer link) now says **"This setting isn't here"**, with one line and **Open Settings**. Before, it silently showed the default page as if it were the destination. The old `tab=mcp` redirect to Capabilities is unchanged. |

## How each entrance reaches the same controls

- **Team Space, Drive, Discover**: the gear asks for the section by id; the avatar opens General and the index picks the
  section. Both render the one section component. A test draws each section through both entrances and compares every
  control and link.
- **Assistant**: `requestAssistantSettings(principal)` (`src/matrix/settings-requests.ts`) sets a one-time subject and asks for
  Advanced. Advanced's existing chooser takes the subject when that assistant has pages. The avatar path picks the same
  assistant in the same chooser.

## Decisions

- **Summary kept after Team Space closes.** It holds navigation only (company name, role, tab ids), fenced by account key.
  It is cleared when no company is selected or the company is unavailable. Authority is re-read on entry, as the plan asks.
- **Memberships use the directory cache.** It already persists navigation-only company rows per account. Picking one writes
  the existing "last company" key, which Team Space already reads when it opens.
- **The directory's role has no "owner".** It knows `admin` and `member`, so an owner shows as Admin in the membership list.
  The selected company's chip uses Team Space's full role (owner, admin or member).
- **Google Drive link always shown.** The Google connection state lives inside its own component. Lifting that out only to
  hide the link would add plumbing. One link, one line, landing on the row that holds the switch and its repair.
- **The card's Advanced item needs runtime pages.** Account-level repair and identity are already in Settings › Advanced from
  the avatar. The card offers only what is scoped to that assistant.
- **Archived chats keep the default project directory row.** The plan moves that row to Advanced › Runtime › Workspace. It
  stays on the same page for now, so nothing moves twice; it belongs to the Hermes runtime pass.
- **Profile label only with two or more profiles.** With one profile the scope cannot be mistaken.

## Checks (local)

See the commit message for the final table.

## Evidence

Screenshots are in the lane's evidence folder (kept outside the repo, `settings-revamp-s3-1129/`): each screen section
through its gear and through the avatar, the Drive › Google Drive link, the card's "…" menu and its Advanced settings
landing, and Advanced from the avatar. Light and dark, 1440 × 900 @2x. `shoot.mjs` there reproduces them against the design
playground. The playground needs a scratch Vite config that aliases `node:net` to a stub (the known issue from slice 1). That
config was deleted after use; no repo change was made for it. The Hermes renderer has no playground, so its three changes
are covered by behaviour tests only.

## What remains

| Item | Slice |
| --- | --- |
| Native Work route handoff, shared appearance bridge, native provider/model entry | 4 |
| Atum models provider page (mockup st-04) | 4 (needs the real-model-names catalog contract) |
| Default project directory into Advanced › Runtime › Workspace (Hermes renderer) | 4 or 5, with the runtime pages |
| Migration rehearsal, Vietnamese and narrow sign-off, installed proof | 5 |
