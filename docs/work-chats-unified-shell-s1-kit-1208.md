# One shell sheet for Chats and Work, S1 Kit + desktop half (2026-12-08)

`REQ-WORK-CHATS-UNIFIED-SHELL-01`, slice `S1` (Kit + desktop). Plan: Fable V2 with Astra's binding amendments
(`plan-work-chats-unified-shell-fable-20261207.md`, sections 5 and 6). S0 (atum-work#58) shipped in Desktop
0.20.66 / Work 0.1.33.

## What changed

Chats and Atum Work now have one generated source for their shell chrome. Before this, atum-work copied the
values by hand, which is how the two drifted (R1 in the plan).

- **Kit** (`packages/atum-kit`):
  - `tokens.json` has a new `shell` group: panel shades, edges, row fills, vibrancy tints, control states and
    layout constants. The values were moved from `apps/desktop/src/styles.css` unchanged and written exactly
    as the desktop wrote them.
  - `shell.css` (hand-maintained) holds `.atum-icon-btn`, `.atum-row` (including its open-menu state) and
    `.atum-panel-foot`, moved verbatim from `styles.css`. It also holds the T3 bridge for Atum Work.
  - `scripts/build.mjs` writes two files:
    - `dist/atum-shell.css`: the `--ak-shell-*` blocks plus `shell.css`.
    - `dist/atum-shell.json`: contract `version` 1, `layout` (rail 52, roster 268, gap 8, inset 8,
      radius 14, header 48, chat measure `38.75rem`, right panel `clamp(16rem, 30vw, 26rem)`), the material
      vocabulary, the bridge scope, and the sheet's SHA-256 and byte count, so atum-work can vendor it byte
      for byte.
  - `approved-0.1.css` has a Shell section with the moved values, marked as not a new approval.
- **Desktop** (`apps/desktop`):
  - `styles.css` imports `atum-shell.css` right after `atum-kit.css`.
  - Every moved `--atum-*` declaration stays in place as an alias. For example,
    `--atum-roster-bg: var(--ak-shell-roster-bg)`.
  - Dark values come from the Kit's `.dark` block, so the dark ramp no longer restates them.
  - The three component rule sets were deleted from `styles.css`.
- **Work preload**:
  - `window.atumWork.shell = { version, material }` is static and frozen (`electron/work/sidecar/shell-contract.ts`).
  - `material` is `'sidebar'` on macOS, which is the value the desktop writes to `html[data-atum-vibrancy]`.
    Everywhere else it is `'opaque'`.
  - Main computes it with `matrixWindowVibrancy()`, the same helper that sets the window's vibrancy. It reaches
    the guest as one `additionalArguments` launch flag, which main owns in `allowAttach`.
  - No new channel and no new command; the closed command list is unchanged.

## Materials and the T3 bridge

| State | `--ak-shell-frame-tint` / `roster-tint` | `--ak-shell-roster-inner` |
| --- | --- | --- |
| No vibrancy | opaque shade (`var(--ak-shell-*-bg)`) | opaque roster shade |
| `html[data-atum-vibrancy]` (light, `.dark`) | Kit tints (same numbers as theme `frame` / `panel`) | `transparent` |
| `prefers-reduced-transparency: reduce` | opaque shade again | opaque roster shade |

The bridge applies only under `:root[data-atum-mode]`. Only Atum Work's Atum build sets that attribute;
standalone T3 and the desktop never do, and a test checks that every bridge rule stays inside that scope.
Under the bridge:

- Work gets the desktop's `--atum-*` names that the shell rules read. The main card's ring is the inset one
  (V15, deliberate).
- The `panels` sidebar card paints `--ak-shell-roster-tint`.
- Nested `--sidebar` and the stage fade resolve to `--ak-shell-roster-inner`, so the nested `bg-sidebar` uses
  do not double-tint under vibrancy.
- The search field, row hover and row selection take the same fills as Chats' roster.

## Keeping Chats exactly as it was

1. **Aliases stay in place.** Each moved `--atum-*` keeps its position and selector, so cascade order does not
   change. Its computed value is the same string as before. `src/app/atum/kit-shell.test.ts` freezes the
   pre-move literals from HEAD `01058169`, in both appearances and under vibrancy.
2. **One cascade hazard, fixed.**
   - The components now sit above `*:focus-visible { border-radius: inherit }` (styles.css), which used to
     lose to them on order. Keyboard focus would have squared the corners of icon buttons, rows and the
     panel-foot action.
   - Fix: `border-radius: inherit` moved into
     `*:focus-visible:not(:where(.atum-icon-btn, .atum-row, .atum-panel-foot-action))`. The `:where()` keeps
     its specificity at (0,1,0), so no other element changes.
   - A full scan of every equal-specificity, same-property rule between the import and the old positions
     found nothing else that can match these elements.
3. **Real-browser parity.**
   - Chromium headless (Playwright) loaded HEAD's `styles.css` + `atum-kit.css` and this branch's
     `styles.css` + `atum-kit.css` + `atum-shell.css`. Tailwind's own imports were dropped from both; they
     are layered and identical.
   - The fixture covered the shell DOM: roster rows in every state, icon buttons in every state, the panel
     foot, the drawer, the chat sheet, an `.ak-dark` island, the right card, dialogs, popovers, the pet
     surface, and elements outside the shell.
   - It compared every computed property, custom properties included, at rest, on hover and on keyboard
     focus. Modes: light and dark × vibrancy on and off × Reduce Transparency on and off.
   - Result: **0 differences in 764,412 checks**, including 184 `:focus-visible` states.
   - Sensitivity check: the same harness on a variant without the focus fix reports 128 differences.

## Verification

- `npm --workspace packages/atum-kit run check` (build `--check`, T3 sync check, typecheck, 49 tests, including the new
  `test/shell.test.ts`).
- `npm --workspace apps/desktop run typecheck` (boundary + three tsc projects).
- Focused vitest: `kit-shell.test.ts`, `design-contract.test.ts`, `panel-layout.test.tsx`, `styles.focus.test.ts`,
  `work-screen.test.tsx`, `vibrancy.test.ts`, `appearance.test.tsx`, `preload.test.ts`, `shell-contract.test.ts`,
  `electron-view.test.ts`, `window.test.ts`, `main-work.test.ts`.

## Not done here (next slices)

- **S1-Work (atum-work):**
  - Vendor `atum-shell.css` and `atum-shell.json` with a digest check by generalising `pet-kit.mjs`.
  - Import the sheet in the Atum build and set `html[data-atum-vibrancy]` from `window.atumWork.shell.material`.
  - Delete the hand-copied `:root` panel block, and swap the gated sites to the Kit classes.
  - Settle the plan's risk: nested sticky or fading sidebar elements that need an opaque ground use
    `--ak-shell-roster-bg`.
  - Astra P1·S1: verify inside the real `<webview transparent>` with live appearance switches and Reduce
    Transparency.
- **S2:**
  - The parity gate on the pinned Work client.
  - Bind the sheet digest and geometry check to the staged archive (`stage-work-runtime.mjs`).
- The playground and the Matrix renderer were not run interactively. Parity rests on the computed-style
  harness above, not on screenshots of the installed app.
