# Chat history scroll anchor · December 12, 2026

REQ-CHAT-HISTORY-JUMP-01. A desktop user saw the transcript jump once in
Skinexa on 0.20.75. Nothing proves which path caused that incident. This
change fixes a race in the history loader that reproduces the symptom.

## The race

`ThreadMessageList` (`apps/desktop/src/components/assistant-ui/thread/list.tsx`)
fetches an older page when the reader nears the top of a room. It saved the
distance from the scroll position to the transcript's bottom, then restored
that distance at the next layout pass. That pass was often a live message
arriving below the reader rather than the page. Example: the reader is at
scrollTop 20 in a 1000px transcript, an 80px message appends, and then the
400px page prepends. The append spent the restore and moved the view to 100.
The page then landed with nothing left to restore, so the view stayed at 100
instead of 420.

## The fix

- Save the rows on screen and each row's offset from the viewport top. The
  rows are the group nodes, keyed by group ID, which React keeps across a
  prepend. Restore the first row still connected to the DOM. Only content
  above that row can move it, so an append below it changes nothing. If
  Chromium's native anchoring (`overflow-anchor: auto` once the reader has
  scrolled up, `src/styles.css`) has already corrected the position, there is
  nothing left to correct.
- While a page is in flight, a layout pass that does not prepend that page
  keeps the saved rows. This uses the existing `transcriptPagePrepended`.
- If the reader keeps scrolling while the page loads, the saved rows are
  re-captured from the existing rAF-throttled scroll handler.
- Sometimes the window opens on a reply whose user message is still on the
  server. When the page brings that message, the reply's row is re-keyed into
  the new turn and unmounted. The next saved row covers this case.
- No other behavior changed. `use-stick-to-bottom` still owns following at the
  bottom. The bounded render budget, the room-change reset, and retiring the
  anchor after a filtered or failed page all work as before.

The from-bottom helpers `transcriptPrependAnchor` and `transcriptScrollTop`
were removed. `transcriptAnchor` and `restoreTranscriptAnchor` replace them.

## Verification

`list.lifecycle.test.tsx` renders the real component under an assistant-ui
external-store runtime with `use-stick-to-bottom`. A layout model gives
jsdom row heights, scroll geometry and fake animation frames. Eight cases:

| Case | Before | After |
| --- | --- | --- |
| Append while the page is in flight (stays at 20), then the prepend | 100 / 100 | 20 / 420 |
| One snapshot that prepends and appends | 500 | 420 |
| Reader scrolls from 20 to 150 during the load | 420 | 550 |
| Page crosses the 300-part render budget | 100 | 420 |
| Prepend re-keys the visible reply into a new turn | 420 (single-row anchor: 20) | 420 |
| Filtered or failed page, then a retry | pass | pass |
| Room change with a page in flight | pass | pass |
| Following at the bottom on append | pass | pass |

"Before" is the original `list.tsx` with only the row marker added. All five
regression cases failed there and pass now.

From `apps/desktop`:

- Vitest UI project on `src/components/assistant-ui/thread/` and
  `src/matrix/composer-dock.test.tsx`: 55 tests passed.
- ESLint on `src/components/assistant-ui/thread/`: clean.
- `tsc -p . --noEmit`: no errors in the changed files.

Dependencies came from the main checkout's `node_modules`, linked read-only
and removed afterward. In that environment, `@assistant-ui/react-streamdown`
does not resolve. Three markdown test files and nine tsc errors in untouched
markdown/highlighter files fail on that import. They are unrelated to this
change.

## Integration verification

The isolated change on Desktop 3f350719 excludes the calls branch. With
the shared Desktop dependencies, 137 tests passed across 14 suites,
including the three Markdown files, the thread lifecycle and composer,
outgoing echo, snapshot and follow tests. The full Desktop typecheck,
client boundary and thread lint passed.

An offline Chrome harness bundled the real thread list, assistant runtime
and scroll library with fixed-height synthetic messages. It used a 500 px
viewport, ten 100 px rows, an 80 px append and a 400 px prepend. Each case
ran with CSS scroll anchoring set to auto and none. The parent and candidate
used the same harness.

| Sequence | Parent auto | Parent none | Fixed in both |
| --- | --- | --- | --- |
| Append then prepend | 20 → 100 → 500 | 20 → 100 → 100 | 20 → 20 → 420 |
| Combined update | 20 → 500 | 20 → 500 | 20 → 420 |
| Append, scroll to 150, prepend | 20 → 100 → 150 → 550 | 20 → 100 → 150 → 150 | 20 → 20 → 150 → 550 |

The numbers are scrollTop values in pixels. The test used synthetic
content and simplified styles. Installed Electron behavior and the cause
of the original report remain unverified.

## Review follow-up

The first review found two ways to lose position. The scroll listener now
captures the visible rows immediately while a page is pending. A prepend
can commit before an animation frame, and a live append can cancel the
frame. Only a session change clears the pagination state. The linked app
can change its loading callback within a session without losing the
pending page or issuing a duplicate request.

All three new lifecycle checks failed on b4d1c461. Two restored 420 px
instead of 550 px before the frame. The third started a second load on
callback replacement. All 11 lifecycle tests now pass. The wider run
passed 140 tests in 14 suites, full Desktop typecheck, boundary and lint.

The offline Chrome comparison now includes a prepend during a scroll
event with and without a live append, plus a same-room callback change.
All 12 candidate cases passed. Chrome reproduced the old callback loss
with anchoring off. Its scheduling did not reproduce the old same-frame
failure, which the deterministic lifecycle tests cover. When regrouping
removes every captured row, restoration still depends on browser behavior.

## Late linked-app history

A linked app can publish a cursor after Matrix has reached its oldest
message. The previous fix kept pagination state across changes to the
loader callback, including a stale exhausted result. The conversation now
passes the app's existing hasMore and cursor availability as a boolean.
When the reader reaches the top again, that signal permits a load even
after a false result. It leaves the in-flight guard and room reset intact.
The cursor stays in the existing app history hook.

Two regression cases failed on 156c65e2. Both now pass, including a cursor
published before the Matrix request returns false and one published later.
The checks also cover duplicate suppression, position after prepend and
stopping once both sources have no more pages. The focused run passed
149 tests in 15 suites, plus nine selected full-app tests. All 16 offline
Chrome scenarios passed. The two new orderings held the scroll position
at 410 px after a 400 px prepend, with native anchoring on and off.
This path concerns the legacy linked transport. It does not establish
which transport or event caused the original Skinexa report.
