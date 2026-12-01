# App faces: no coloured corners, Apple's continuous-corner squircle (2026-12-01)

## 1. Orange corners on Moon's avatar

Owner, 2026-12-01 (installed desktop 0.20.57): "on Moon avatar has these weird orange corners? We
didn't use to have it". Moon's art is a navy squircle with an orange crescent and its own clear
(transparent) rounded corners (`/specialists/moon-bot-v7.png`, canonical `moon2-app`
`public/icon-512.png`; both measured: corner pixel alpha 0, first opaque pixel on the diagonal at
about 6.7% of the side).

### Root cause

`ab4eaf2c` (2026-11-29, "apps are squircles everywhere") painted each app's catalog accent under
its artwork so that round art "still reads as a squircle":

- `src/matrix/presence-view.tsx` put the accent on the member face (`backgroundColor: accent`);
  `1465ca75` (2026-11-30, the Kit squircle) moved it to `--atum-face-accent`, painted under the
  masked photo by `src/styles.css`
  (`.atum-person-face[data-face='app'][style*='--atum-face-accent'] > [data-person-avatar-image] > img:first-child { background: var(--atum-face-accent) }`).
  This is the roster row the owner saw (`roster-conversations.tsx` → `MatrixMemberAvatar` with
  `accent={app.accent}`, `face="app"`).
- `src/app/atum/app-catalog-presentation.tsx` `AppCatalogAvatar` set `backgroundColor: app.accent`
  on the `<img>` itself (the same commit), used when the bot's Matrix photo is not loaded yet.

Moon's accent is orange. Wherever the art is transparent or anti-aliased inside the squircle mask
(its own corner curve and its soft edge pixels), the accent shows through: an orange rim at the
four corners. Before 11-29 nothing was painted under app art, which is why it "didn't use to" show.
The served image is fine (clear corners, no orange margin): not an asset or platform defect.

### Fix

Artwork brings its own ground. Nothing is painted under an app's image, in either path:

- `styles.css`: the `img:first-child` accent rule is removed. The initial that stands in for
  missing art (`:first-child:not(img)`) keeps the accent, unchanged.
- `AppCatalogAvatar`: the `<img>` carries no accent; the art-less tile keeps its accent gradient.

Kind data only, no app slugs: every app whose art has clear corners gets the same result. The
squircle mask, sizes, rings and the presence notch are unchanged.

Consequence to know: art drawn as a circle on clear corners (Andy's catalog art,
`andy-avatar.svg` / `andy-bot.png`) now shows as that circle inside the squircle instead of a
circle on an accent squircle, as it did before 11-29 and as the phone draws it. The proper fix is
the asset (the full-bleed `andy-bot-v2.png`), already listed as a follow-up in
`discover-rows-app-faces-2026-11-29.md`.

### Verification

| Check | Result |
| --- | --- |
| `vitest` `app-catalog-presentation.test.tsx` (new: no accent under art, initial tile keeps it) and `avatar-face.test.tsx` | pass |
| `vitest` roster-conversations, orientation-cards, store, presence (18 files, 300 tests) | pass |
| `tsc -p . --noEmit`, `eslint` on changed files | pass |
| Real Chrome (Vite playground, node:net shimmed), Moon's real PNG in a member face at 20/28/36/64 px, light and dark: computed `img` background | before `rgb(216, 97, 47)`, after transparent |
| Same, corner crop at 64 px | before: orange rim on the corner curve; after: none (about 300 px differ per strip at 4x, all on the corner curves) |

## 2. The precise iPhone squircle

Owner, 2026-12-01: "in general i feel like these squircles are not exactly 'iphone app squircles' -
looks slightly off to me. Do you have the precise squircle iphone uses?"

### What it was

Since `1465ca75` (11-30) every desktop app squircle is one Kit token, `--ak-appicon-mask`, from
`packages/atum-kit/tokens.json` `shape.appIconPath`. Its description said "Apple's continuous-corner
icon outline, traced", but the 101-point polyline is a superellipse, |x|^5 + |y|^5 = 1 (every point
fits n = 5 to within 0.0004; n = 4 and n = 6 miss by about 0.14). A superellipse has no straight
edges: its sides bow from corner to corner, which is why it read slightly off. (The older
`corner-shape: squircle` the brief mentions was already gone from main.)

iOS app icons are Apple's continuous corner: a rounded square with straight edges whose corners ease
into a circular arc. SwiftUI draws it as `RoundedRectangle(cornerRadius:style: .continuous)`; Figma's
corner smoothing 0.6 is its iOS setting.

### Now

- `packages/atum-kit/scripts/squircle.mjs`: a dependency-free generator adapted from figma-squircle
  (MIT, Tien Pham, credited in the file), absolute cubic/arc path data, radius clamped to half the side
  and smoothing to [0, 1] and then to what fits the edge.
- `tokens.json` `shape` declares two numbers instead of a traced path: `appIconCornerRatio` 0.2237 (the
  phone's ratio) and `appIconCornerSmoothing` 0.6. `scripts/build.mjs` draws `--ak-appicon-mask` from
  them; `dist/atum-kit.css` and `approved-0.1.css` (the owner's request) carry the new outline.
- One shared helper, as before: every app face, `.ak-appicon`, Store tiles, the launcher's More tile,
  settings source leads and the app panel tile use `--ak-appicon-mask`. The shape scales linearly with
  size at this ratio, so one 100x100 mask stretched to each element is exact at 16 px and at 512 px.
  Sizes, rings, hairlines and the presence notch are unchanged.
- Team Space people squircles: not on `origin/main` at 1675822c (people are circles there). When they
  land they should use `--ak-appicon-mask` and get this shape with no further change.

Before/after: same squircle at 16, 20, 24, 28, 56 and 180 px in Chrome. The new outline is a hair
fuller along the straight edges and a hair tighter at the very corner; at roster sizes the difference
is under a pixel, and at icon sizes the edges are visibly flat instead of bowed.

### Phone

`atum-mobile-client` (read at 236b9184) already draws Apple's shape:
`ios/Sources/AtumChat/AvatarShape.swift` `AvatarShapePolicy.appCornerRadiusRatio = 0.2237`,
`ios/App/DesignSystem/AtumAvatar.swift:90-93` `RoundedRectangle(..., style: .continuous)`, and
`ios/App/DesignSystem/AtumKit.swift:668-675` `AtumAppIconShape` with `.continuous`. No phone change.
SwiftUI's continuous corner and Figma's smoothing 0.6 are close but not identical curves (SwiftUI's
corner starts about 1.53 radii from the corner, Figma's 1.6); at avatar sizes the gap is well under a
pixel.

### Verification

| Check | Result |
| --- | --- |
| Kit `vitest` (4 files, 25 tests), including new `test/squircle.test.ts`: symmetric across both axes and the diagonal at 16/20/24/100/512; flat edges and arcs on the inscribed circle; radius and smoothing clamped; same shape at every size, inside its box; clean path data; the mask equals the generator's output and the desktop ratio equals the phone's | pass |
| `node scripts/build.mjs --check`, `sync-t3-design.mjs --check`, Kit `tsc`, `eslint` on changed files | pass |
| Chrome render, old vs new, plain and with Moon's art, 16 to 180 px, plus an overlay | as described above |
