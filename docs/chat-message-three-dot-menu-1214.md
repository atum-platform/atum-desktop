# Desktop chat: one plain "…" beside each message, no hover bar · December 14, 2026

Owner request (2026-12-14, screenshot of their own `hi 9:15 AM` bubble with the bordered
`[ 😀 | ↩️ | ↪️ | ··· ]` pill beside it): "let's remove this hover behavior from desktop chat -
should just be the normal 3 dot menu that user can click, next to the bubble - not a whole popover
like this. I think we already have that 3 dot menu?"

UI fix and a local review fix on `fix/chat-message-three-dot-menu-1214`. Not pushed, and no PR or
CI from this lane. State: **built, not live**.

## What changed

- **The hover bar is gone.** `MatrixMessageToolbar` had a bordered, shadowed pill with React,
  Reply, Forward and Reply in thread buttons plus the "…", hidden until hover (`opacity-0
  pointer-events-none`). It is deleted, along with `ReplyButton`, `ForwardButton`, `ThreadButton`,
  `MatrixReactionPicker` and its private `ReactionPickerContent`.
- **One bare "…" per message, always there.** The new `MatrixMessageMore`
  (`apps/desktop/src/matrix/message-actions.tsx`) wraps the existing `MatrixMessageMenu` trigger
  (`atum-icon-btn size-7`: muted at rest, ink and hover fill on hover or while open). It has no box,
  border, shadow or hover gating. It sits inside the bubble's own flex row:
  - your bubble: to its left, level with its middle (`align="center"`, `self-center`);
  - someone else's bubble: to its right, level with its middle;
  - an assistant or agent answer: to its right, level with its first line (`align="start"`);
  - Team Space (flat Slack rows): at the row's end, level with the first line.
    `slack-layout.css` swaps the old floating-bar offset (`top: -1rem`) for a 3px lift to the
    22px line, plus a 0.5rem gap.
- **Nothing was lost from the bar.** `MatrixMessageMenuItems` now has **Reply** (`copy.reply`) and
  **Reply in thread** (`matrixThreadCopy(locale).replyInThread`), right after the reaction row and
  before Copy. The "…" and the right-click `MatrixMessageContextMenu` both render this one list,
  so they stay identical. The reaction row also ends in **More reactions**
  (`emojiCopy.moreReactions`, Slack's add-reaction glyph). It opens the full `MatrixEmojiPicker` in
  a popover anchored to the "…". Closing a menu does not take focus back while the picker opens.
  Closing the picker returns focus to the "…". No new strings: every label is an existing key.
- **Answers.** `MatrixAnswerToolbar` is now `MatrixAnswerMenu`. It still owns the read-aloud state,
  so closing the menu never stops audio. A read-aloud failure is now reported up
  (`onReadAloudFailure`), and the message draws the same `NoticeBand` under the answer as before.

## Verification (from `apps/desktop`)

See the commit's verification table in the handoff. The suites listed below were run on the
committed tree.

New or changed tests:

- `message-actions.test.tsx`: the "…" is one bare `atum-icon-btn`, with no `opacity-0`,
  `pointer-events-none`, `border` or `shadow-md` and no `[data-matrix-message-toolbar]`. Reply and
  Reply in thread come first in the "…", ahead of Copy and Forward, and work from both the "…" and
  a right-click. A message whose only option is Reply still gets a "…". Forward works from both
  menus. More reactions opens the full picker at the "…", and choosing your own reaction takes it
  back.
- `emoji-picker.test.tsx`: the full picker is reached through the message menu's More reactions.
- `app.test.tsx`: own, incoming and answer bubbles each have one `[data-matrix-message-more]` in the
  bubble row (`center` for people, `start` for answers). Reply, Reply in thread, React and Forward
  run from the menu, and Forward for a photo but not a video is checked through the menu.
- `team-space-slack-layout.test.tsx`: flat rows have no toolbar. The own row's "…" is `start`, at
  the row's end, with exactly one button. The stylesheet keeps the new rule and drops the old
  selector.

## Review fix for composer focus

In a Chromium component check with the desktop stylesheet, selecting Reply, Reply in thread or
Edit could focus the composer and then return focus to the three-dot button. Radix restores the
previous focus asynchronously. Both menus now cancel that restoration when the chosen action
hands focus to a composer. More reactions mounts the picker from the same close callback so the
closing menu releases focus before search opens. Ordinary menu dismissal retains Radix defaults.

The new focus tests failed on both surfaces before the fix. All 35 menu and emoji tests passed
afterward. The Chromium check also verified typing a search and selecting an emoji with Enter
from both menus, then returning focus to the three-dot button.

## Environment note

This worktree's root `node_modules` links to the shared-deps checkout, but `apps/desktop/node_modules`
was missing, so `@assistant-ui/react-streamdown` and `@nous-research/ui` did not resolve and
`app.test.tsx` could not load. Linking `apps/desktop/node_modules` to
`shared-deps/apps/desktop/node_modules`, as the other worktrees do, fixed it. The link is gitignored.
