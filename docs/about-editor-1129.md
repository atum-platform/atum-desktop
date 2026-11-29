# About editor for long instructions: build record (2026-11-29)

Owner, 2026-11-29: "the instruction and personality popout are tiny and clunky, nearly impossible to edit.
Bad UI UX". The owner's screenshot showed the agent card's "About {name}" sheet: what it helps with was a
box about 5 lines tall scrolling a 4–5 KB multi-section text, and Personality was a 1–2 line box that
scrolled to the middle of a sentence. Both fields are the agent's core instructions (SOUL.md: what it
helps with or Instructions is the body; Personality is "## Who you are"). Built on
`fix/about-editor-1129` from `origin/main` `38c6330d`.

## Pattern adopted

ChatGPT's custom instructions and GPT editor, and Claude's project instructions, treat instructions as a
document: a tall modal, labelled fields that show the whole text in the normal reading face, Markdown kept
as typed, and no preview. The editor now does the same with the kit's own pieces (the shared `Dialog`,
the card's `atum-input atum-card-field` textarea, `field-sizing-content` as `ship-bar.tsx` and
`clarify-presentation.tsx` already use it). There is no kit preview component, so there is no preview
toggle.

## What changed

| Area | Change | Files |
| --- | --- | --- |
| Sheet | `min(88vh, 64rem)` tall, `max-w-2xl`; the title and footer (footnote + Done) stay put and the body scrolls between them, with a hairline over the footer. Under 640 px wide it is the whole window with square corners. One layout for template, primary and hand-written (Instructions) personas; the old `h-[78vh]` special case goes. | `about-section.tsx`, `styles.css` |
| Fields | Both grow to their whole text (`field-sizing-content`), so nothing hides inside a small box. What it helps with takes the free height when short (min `min(18rem, 40vh)`); Personality is at least about four lines, even when short. The minimums are in `styles.css`, since the card field's own rule sets `min-height: 0` and outranks a utility class. A little more line height and padding for long text. | `about-section.tsx`, `styles.css` |
| Focus | Edit opens on what it helps with at the top, as a document opens (it used to put the caret at the end, scrolling past the headings). The Personality row opens on the personality, scrolled into view, caret at the end. | `about-section.tsx` |
| Save rules | Unchanged: leaving a field or ⌘Return saves (Return for the one-paragraph personality), Esc in a field puts back what was saved, Done or any close keeps what was typed, one edit is one write and one Undo. | — |
| Reopen fix | Reopening the sheet right after Done showed the old text: the reopened field is focused, and a focused field ignored the save still on its way, so the next edit was refused as "changed while you were editing". A newer saved value now shows unless the field holds unsaved typing (draft differs from what was last saved, the same condition `fix/soul-seed-1129` uses; applied to the conflict refresh too). | `about-section.tsx` |
| Instructions mode | Merged `fix/soul-seed-1129` (`5a0892ab`), which opens a persona with prose before its sections (a legacy seed) in the full Instructions editor so nothing is hidden. That mode uses the same roomy sheet. | merge |

Decision: Personality stays one paragraph (newlines become spaces, Return saves), as before. It is the
"## Who you are" section, and a typed heading there would split the persona; it now shows several lines.

## Verification

- `src/matrix/assistant-card/assistant-card.test.tsx`, "the About editor with long instructions": a long
  multi-section text stays exactly as typed, whole, saves on Done and reads back the same; Personality has
  several lines and keeps a long paragraph; reopened before the save lands, the field shows the saved text
  and the next edit saves without a conflict (fails on the old code); unsaved typing survives a newer
  saved value. Card suites plus persona tests after the merge (`src/matrix/assistant-card/`, `src/matrix/app.test.tsx`, `shared/matrix-assistant-persona.test.ts`, `shared/matrix-assistant-about.test.ts`): 687 passed.
- `src/matrix/assistant-card/about-editor.browser-proof.mjs` (real Chromium against the playground, light
  and dark, 1470×920 and 560×820): the sheet is at least 80% of the window height and full width when
  narrow; neither field hides text (scrollHeight ≤ clientHeight); Personality shows ≥ 3 lines, short or long; no
  monospace face; Done saves both; closing with Esc keeps the edit and a quick reopen shows it. On
  `origin/main` it reports 22 misses (sheet 359 px tall, what it helps with hiding 861 px, Personality
  1.8 lines); on this branch, none.
- Known, separate: on `origin/main` the playground fails to load in `vite` dev because
  `shared/browser/policy.ts` imports `node:net` into renderer code (via `shared/browser/update-restore.ts`
  from `workbench.tsx`). The proof ran with a local, uncommitted alias shimming `node:net`.
