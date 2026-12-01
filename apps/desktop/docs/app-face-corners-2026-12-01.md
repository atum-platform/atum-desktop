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
