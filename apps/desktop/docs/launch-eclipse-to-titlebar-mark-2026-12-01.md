# Launch eclipse lands on the title bar's Atum mark (2026-12-01)

Owner, 1 Dec 2026: "the loading animation, it ends with the eclipse minimizing towards the
titlebar. It used to be that the logo was the avatar of the primary agent, so that's where it
goes. But now we have a permanent atum mark on the left side of the title bar - so it should go
there."

## Before

- The launch eclipse (`src/matrix/launch-eclipse/`) flew to `[data-matrix-header-mark] > *`:
  the face of the chat header, which `matrix/app.tsx` tagged only when the open chat was the
  primary assistant's. In any other chat, or with no chat header, there was no mark and the
  eclipse faded where it was.
- It landed as the brand mark inside a dark round face (the old avatar tile). The title bar now
  wears a bare glyph (`AtumGlyph` in `AtumBrandLockup`, `components/brand-mark.tsx`: ring and
  dot in `currentColor`, no tile), so that disc would have shown as an extra dark circle.
- The CSS fallback hero (no WebGL, `launch-hero.tsx`) measured the same header face.

## After

- **Target.** `launch-eclipse/landing.ts` owns the target: `TITLEBAR_MARK`
  (`[data-atum-titlebar-mark] [data-atum-glyph]`, which every title bar renders through
  `AtumWindowControlsSurface`). `visibleMarkRect` measures the real on-screen rect. When several
  title bars are mounted, it picks the one laid out inside the window (leftmost, then topmost)
  and skips zero-size, off-screen or `visibility: hidden` copies. `landingPoint` turns that
  rect into the eclipse's centre and size, so the landing is correct at any window size, in
  compact layouts and in either appearance.
- **Measured through the flight.** `eclipse-canvas.tsx` measures as the flight begins and again
  on every frame of the flight, so a window resized mid-flight still lands on the mark.
- **Fallback.** If no mark is on screen as the flight begins (layout not settled, or a screen
  with no title bar), the eclipse fades where it is for the whole flight. It never flies late
  or to a wrong spot. If the mark disappears mid-flight, the eclipse keeps its last measured
  place.
- **Reduced motion.** `landingPoint` returns no target and the engine moves nothing, so the
  result is a simple fade in place. The startup screen's reduced path never measures a flight.
- **Bare landing (no double mark, no flash).** `EclipsePoint.bare` makes the engine land without
  forming the round face (`frame.face` 0). The renderer's new `uCut` uniform cuts the moon out,
  so the last frame is only the ring and the dot, the shape of the title-bar glyph. The glyph is
  hidden while the eclipse flies (`:root[data-atum-launch-mark='hidden']`, styles.css). A bare
  landing holds until 120 ms before the window's reveal, then dissolves with the lifting night:
  spring stiffness 140, under 5% left when the 300 ms reveal ends and the canvas unmounts. The
  glyph fades in underneath over the same 300 ms. In dark mode the eclipse's bone (#EFEEEA)
  matches the glyph's ink. In light mode it cross-dissolves into the dark glyph as the night
  lifts.
- **Unchanged (story retired 2026-12-08, NF-1).** The first-launch story (`welcome-story.tsx`) still lands on the sign-in's
  round `BrandMark` with the face landing and its 300 ms timing.
- **Removed dead code.** The `data-matrix-header-mark` wrapper in `matrix/app.tsx` and its CSS
  rules (nothing else used them), and `pointOf` in `eclipse-canvas.tsx`. The CSS fallback hero's
  `measureFlight` now uses the same `visibleMarkRect`/`TITLEBAR_MARK`.
- `PHONE-PORT.md` now describes the new landing for the iPhone port.

## Verification

| Check | Result |
| --- | --- |
| `vitest run --project ui src/matrix/launch-eclipse` (landing, engine, story) | 25 passed |
| `vitest run --project ui src/matrix/startup-screen.test.tsx src/app/atum/titlebar-consistency.test.tsx` | 52 passed |
| `tsc -p tsconfig.json --noEmit` | clean |
| ESLint on the touched files | 0 errors |

New behaviour tests: `landing.test.ts` (uses the mark's rect; follows it at another window size;
picks the visible title bar among several; no target when the mark isn't laid out or isn't
mounted; no target with reduced motion) and `engine.test.ts` (bare landing: no face, moon cut
out, on the mark; dissolves with the reveal; reduced motion fades in place even with a target).

No screenshot: the end state is visible only in a real WebGL launch of a built app. There was
too little disk free on the build Mac for a build this round. The owner should check it on the
next local test build, in light and dark mode, at a normal and a narrow window.
