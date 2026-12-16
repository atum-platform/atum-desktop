# Team Space company bot: clickable profile (2026-12-16)

`REQ-TEAMSPACE-BOT-PROFILE-HEADER-CLICK-01`. The owner asked on 2026-12-16 09:19 ICT: *"trợ lý skinexa? I thought we decided the name is Evelyn. And I can't click on her profile like on Slack?"*
This follows the named-bot work in [`team-space-named-bot-d2-ui-1214.md`](team-space-named-bot-d2-ui-1214.md).
It adds no new wire contract, IPC call or copy key.

## What changed

| Surface | Where | Behaviour |
|---|---|---|
| Profile sheet | `apps/desktop/src/matrix/team-space/company-bot-profile-sheet.tsx` | `$companyBotProfile` holds `{ accountKey, companyId, roomId? }`. `CompanyBotProfileHost` is mounted once in `app.tsx`, next to `AssistantCardHost`. It uses the assistant card's shell (`atum-sheet atum-assistant-card` dialog, with "Done" at the top right) and mounts the existing `CompanyBotSettings`, so members see the profile read-only and owners edit it there. The sheet is keyed by `teamSpaceKey(account, company)`. It closes when the account changes or the person leaves the room it was opened from. `company-workspace.tsx` also closes it when the selected company changes. In a text field, Esc leaves the field first; a second Esc closes the sheet. |
| Open button | same file, `CompanyBotProfileButton` | A semantic `<button type="button">`. Its accessible name uses the assistant card's `sheetLabel(name)` in all 5 locales, for example "Evelyn info" or "Thông tin Evelyn". |
| Private chat header | `app.tsx`, header identity | When `isCompanyPrivateCosClaim(room)` is true, the face and name are wrapped in that button (`data-matrix-private-cos-profile`), with the same `atum-header-identity` affordance as the personal assistant header. `PrivateCosMenu` is unchanged. When this chat is open outside Team Space, the title also uses the bot's name, never `room.name`. |
| Timeline | `app.tsx`, `MatrixEventMessageBubble` | Channels and threads match the sender against the company AI view scoped to this account and company. Private chats require the current joined room's exact bound agent ID. Own messages, catalog bots and personal agents keep their usual controls. The face (pointer only, `tabIndex=-1`) and name (`data-matrix-company-bot-sender`, reachable by keyboard) open the sheet. `useCompanyBotLabel` shows the served name until the profile answers. |
| Channel overview | `team-space/channel-overview.tsx` | The bot's face and "Following #channel" line are a button (`data-team-space-chief-profile`) when `onOpenChief` is passed. "Ask" is still a separate button. |

## Why "Trợ lý SKINEXA" showed

- The header and sidebar row already showed the canonical name once `atum.company-bot-profile/1` answered. "Trợ lý {company}" is the documented fallback (C-01) shown until the profile loads or after a read fails.
- The private chat's timeline was the one place that ignored the profile: it named the bot by its Matrix member display name. That name is now replaced by the profile's name.
- If a live client still shows the fallback after the profile loads, the profile read is failing. Check `readCompanyBotProfile` for that account; the renderer has no other source for "Evelyn".

## Decisions

- The sheet reuses the assistant card's sheet instead of the right-hand detail pane. That pane is scoped to company channels, while the private chat and thread panels open over different layouts. One modal sheet gives the same result from every entry point.
- The menu (`…`) has no "Profile" item, because no reviewed 5-locale label exists for it yet. The header itself is the entry point, as in Slack.
- The channel overview keeps its letter avatar. Replacing it with the bot portrait is a possible follow-up, outside this request.

## Verification

- Single-pass review found that plain Matrix channel posts and thread replies lacked a profile link and live sender name. Both regression cases failed on the builder's code and passed after separating sender identity from answer rendering. A projected answer alone cannot open the profile while the company agent is unknown. The app tests also cover unrelated senders, and the dialog tests check outside dismissal and focus and draft preservation on the first Escape.
- `team-space/company-bot-profile-sheet.test.tsx`: member read-only, owner editor, Done, Esc and Esc in a field, the 5-locale label (vi), closing on a room or account switch, and switching to another company's bot.
- `app.test.tsx` (describe "Company AI honesty…"): the header, private chat message sender and sidebar row show "Evelyn" rather than the stale room or member name. The header button and the bot's message open the sheet, the person's own message does not, Esc closes the sheet, and leaving the room closes it. A Chief of Staff reply in a channel thread opens the same sheet, and the person's root message does not.
- `team-space/channel-overview.test.tsx`: the face and line open the profile, "Ask" stays separate, and nothing is clickable without `onOpenChief`.
