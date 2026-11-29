# Side panel layout fix (2026-11-29)

Owner report on test build 0.20.55: "weird broken layout for panels? current desktop, all agents". With an
assistant's panel open beside a chat, the chat sat in the right half of the window, the panel's tab bar and
card sat at the bottom left under an empty space, and the chat's card was gone.

## Cause

`[data-atum-main-split]` (`apps/desktop/src/app/atum/shell-frame.tsx`) is a two-column grid: chat, then panel.
Its card and column rules in `apps/desktop/src/styles.css` target the split's `> :first-child`, including
`position: relative` while a split panel is visible.

Since "keep Work visible beneath shell overlays" (d1f77cd9, 2026-11-28), `apps/desktop/src/matrix/app.tsx` keeps
Work's guest mounted, hidden (`invisible absolute`), while a chat is open, and it rendered that hidden Work
section *before* the chat. Once Work had started, the hidden section became the split's first child. The
first-child rule made it `relative`, so it took the first grid cell. The chat moved into the second column,
and the panel wrapped into a second row under the empty cell. The chat lost its card because the card rule
painted the hidden section instead. The bug did not depend on width: it showed whenever the panel shared the
row. Narrow windows use the overlay drawer and were not affected.

## Fix

The retained Work section now renders after the chat, so the split's first child is always the visible pane.
React inserts the chat before the existing Work node rather than moving it, so the Work guest (a `<webview>`)
is not reparented or reloaded when the chat appears. The CSS is unchanged.

## Verification

- `src/matrix/app.test.tsx`: "keeps the chat in the first column and the panel in the second while Work's guest
  stays mounted". It fails on the old order and passes with the fix.
- Playground: `?workGuest` (`src/matrix/playground/work-fixtures.ts`) mounts a stand-in Work guest, as the
  installed app does after Work starts. For example:
  `matrix-playground.html?scenario=chat&work=ready&workGuest&page=chat&card=other`. Before the fix, at 1280 and
  1440 the split had two rows (hidden Work section, chat, then panel wrapped below). After the fix it has one
  row: chat in column 1 and panel in column 2. At 900 and 1000 the panel is the overlay drawer, both before
  and after the fix.
- Typecheck, lint, `src/matrix`, `src/app/work`, `src/app/atum` (523 files) and the renderer brand gate pass.
