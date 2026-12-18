# Team Space: logo-derived workspace accent, desktop slice T-D (2026-12-18)

Slice T of the Team Space plan (`plan-teamspace-slack-ux-named-bot-20261210.md` §6). The Platform half (T-P) shipped as atum-platform#1315 (`GET`/`PUT /api/matrix/v1/companies/{companyId}/theme`). This slice is the desktop client. The first release has one derived accent and a Reset. The 13 copy keys come from the locked Neon table `copy-company-workspace-theme-v1-20261218.md`, verbatim in 5 locales.

## What changed

| Surface | Where | Behaviour |
|---|---|---|
| Wire schemas | `apps/desktop/shared/matrix-company-team-space.ts` | Strict mirrors of the Platform zod schemas: bounded OKLCH swatches, the set/reset request, and the six `#RRGGBB` keys per mode. `tokens` is non-null only when `state === 'derived'`. Two closed actions: `workspace-theme` (a read) and `workspace-theme-write`. The write is *ephemeral*: it is not journaled, because both revisions are compare-and-set, so an answer that is lost is re-read instead of replayed. |
| Transport | `apps/desktop/electron/matrix/company-team-space.ts`, `company.ts` | `GET`/`PUT {company}/theme`. A `PUT` body is exactly the frozen request: no URL, CSS, property names or tokens. The answer must name the same company. A write answer must also carry the expected `avatarRevision` and `expectedThemeRevision + 1`. Statuses map to typed errors: 403 → `denied`, 409 → `conflict`, 404 on an older server → `missing`. `/me` is unchanged. |
| Extraction | `apps/desktop/src/matrix/team-space/workspace-theme.ts` | `extractLogoSwatches` is pure. It takes a 64×64 RGBA buffer and drops pixels with alpha < 128, OKLCH L > 0.93, L < 0.15 or C < 0.04. If under 3 % of opaque pixels remain, it returns `[]`. Otherwise it sorts pixels into 24 hue bins of 15°, weighted `C·(1−|L−0.6|)`, and returns up to 4 ranked swatches, each finite and bounded. `logoSwatches(url)` draws the logo the renderer already shows onto a canvas. |
| Cache and races | `useWorkspaceTheme` and `directory-store.ts` | The settled account snapshot replaces the theme cache on sign-out or account change, including when Team Space is closed. A logo match can start a write only while its session and company are active. Reads belong to the current selection and cannot roll back either revision. A conflict or lost write response triggers a fresh read. |
| Rendering | `company-workspace.tsx`, `team-space-sidebar.module.css` | `workspaceThemeStyle(theme, useIsDark())` sets inline variables on the `[data-matrix-company-workspace]` root only: `--atum-accent`/`--dt-primary`, `--atum-on-accent`/`--dt-primary-foreground`, `--atum-row-selected` (accentSoft), `--ak-focus`/`--dt-ring` (focusRing), `--atum-roster-bg` (sidebarWash), and `--atum-team-accent-text` (the selected row's icon). Neutral and off set nothing. It never writes to `document.documentElement` or `body`. Personal, Account, app Settings and portaled menus stay neutral. |
| Settings | `team-space/company-theme-settings.tsx`, under Company logo in `company-avatar-settings.tsx` | Owners and admins only, behind the same `abilities.editPolicy` gate as the logo. The panel shows the state (`themeDerived`/`themeNeutral`/`themeOff`), **Match company logo** and **Reset to neutral**. Matching reads the saved logo, never an unsaved pick. A logo with no distinct color still saves, so the server keeps the workspace neutral, and the panel shows `themeNoColor`. Refusals show `themeForbidden`, `themeConflict` (which also re-reads) or `themeFailed`. A settled logo save re-reads the theme, so the next write carries the new `avatarRevision`. If the server has no theme route, nothing is shown. |

## Decisions

- The theme goes through the existing closed company bridge (`bridge.request`). It does not use a new IPC method, so main still validates every request and answer. `TeamSpaceRoute`/`CompanyRoute` gained `PUT`. The wire header names the avatar family (1.7); the Shell ignores it on this route.
- `requestTeamSpace`'s schema table accepts `null`, meaning the answer carries no `schemaVersion` key, because the theme's frozen wire has none.
- The seed picks `selection: 0` (the top-ranked swatch). A swatch picker is outside the first release.
- The OKLab constants match the vendored MIT T3 `themePalette.ts:612`. No color library was added.
- The vendored fixture is pinned by sha256 in `scripts/public-boundary.json` `reviewed_blobs`, because its synthetic UUID's all-digit last group trips the guard's 12-digit pattern. The test also checks the pin.
- On a logo save, the theme is re-read rather than derived automatically. The server already falls back to neutral when the logo changes, and Match is one click.

## Verification

- Regression tests reproduced an old accent returning after sign-out and a delayed read undoing Reset on screen. Both cases now pass, along with switching company during logo decoding, recovering a lost write response and switching appearance while mounted.
- A sandboxed Electron renderer at `atum-matrix://ui/matrix.html` with the Matrix UI content security policy read 64×64 pixels from PNG, JPEG and WebP data URLs. Each color sample returned one swatch and each gray sample returned none.
- `electron/matrix/company-workspace-theme.test.ts` uses a byte-identical frozen pack, `__fixtures__/team-space/company-workspace-theme-v1.json` (sha256 `f3f6e2a4…356afa`, atum-platform `a0424be86`). It covers the exact GET/PUT routes and set/reset bodies; derived, neutral and off parity; 403, 409 and 404; rejection of client tokens, URLs and out-of-range or NaN seeds; and fail-closed handling of a malformed hex, an extra key, tokens on off, null tokens on derived, another company, and a stale write answer.
- `src/matrix/team-space/workspace-theme.test.tsx` covers the following:
  - Extraction ranking and bounds, and the monochrome, light, dark and translucent cases (`[]`).
  - The 3 % threshold.
  - Light and dark token switching.
  - Company A → Personal → Company B with A's answer delayed.
  - An account switch clearing tokens and dropping a late answer.
  - 404 and a malformed answer, both shown as neutral.
  - The write's revisions and requestId, 403 → forbidden, and 409 → re-read.
  - The settings copy for saved, reset, no color, 403, 409 and failure.
  - Owner versus member write controls.
  - Root-only scoping: `documentElement` and `body` are untouched.
- Deferred to T-M (iOS render) and later: the swatch picker, and the painted-pair contrast tests. The Shell derives the tokens, so those tests live in T-P.
