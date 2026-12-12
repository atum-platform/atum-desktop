# Integrated-app appearance parity: look-pack v1.3 `panel_appearance` (2026-12-12)

The owner (via Mobile) asked for Desktop's integrated-app panel to match Mobile's appearance rules.

- **Light** dresses Atum's own chrome in its light theme (dark ink). **Dark** uses its dark theme (light ink).
- **Automatic** follows the outer Atum appearance.
- **Precedence:** a page's explicit choice wins over the app's explicit choice, which wins over the legacy look.
- A page's Automatic overrides an app fixed to light or dark. A missing or invalid page value inherits the app's.

Platform froze the field as additive look-pack v1.3, under the unchanged `atum.look-pack/1` profile and `X-Atum-Look-Pack: 1` negotiation. The frozen spec and fixtures are at atum-platform commit `4d6125dfae914aa12b0b39b17528913eb50020ce`, `spec/look-pack/v1.3/`. This lane adds the consumer side only: no producer activation and no new wire contract.

## Wire shape (Platform's, consumed as is)

`apps[].look.panel_appearance` (catalog) and `descriptor.look.panel_appearance` (workspace), a top-level sibling of `panel`:

```json
{"default":"dark","routes":{"reports":"light","chat":"automatic"}}
```

## What changed

| File | Change |
|---|---|
| `apps/desktop/shared/look-pack.ts` | `decodePanelAppearance` mirrors Platform's `packages/protocol` reader (rules below). The decoded value is a null-prototype route map, so a route id is never looked up on the object prototype. |
| `apps/desktop/src/matrix/app-bots/panel-look.ts` | `resolveAppPanelLook(app, outer, { routeId, workspaceLook })`. Precedence: the exact launched route id, then a valid default, then the legacy look (byte-for-byte unchanged when there is no declaration). See "How the resolver dresses a declared appearance" below. |
| `apps/desktop/src/matrix/app-bots/panel.tsx` | The appearance is resolved each render from the current route (`currentRoute.id`, never a URL match), so switching pages, Back to the pages and outer-appearance changes restyle on the same render. The card takes `ak-<appearance>` and new `data-app-panel-appearance*` and `data-app-panel-backing` hooks. Bar menus inside the card are portalled with `ak-<appearance> app-panel-menu`. |
| `apps/desktop/src/matrix/app-bots/panel.css` | The Atum-owned card backing. The host-ground and ink tokens for page states. The portalled menus' material: the T3 menu-glass recipe is re-declared on the menu, because the shell resolves `--t3-dropdown-glass` once on `<body>` in the window's theme. The menus keep the window menus' type. |
| `apps/desktop/shared/__fixtures__/look-pack-v1.3/` | Platform's ten files, byte-identical, plus `PROVENANCE.md`. |

**Decoder rules** (`decodePanelAppearance`):

- A bad route value or route id is dropped, and that route inherits the default.
- A bad default is dropped, and the routes still apply.
- A route map with more than 128 entries is dropped whole.
- A value that is not an object, or that leaves nothing valid, is no declaration.
- Additive members are stripped.
- The field is ignored for non-app (gallery) publishers.

**How the resolver dresses a declared appearance:**

- **Pack ground:** painted only when its tone matches the appearance. A ground of the other tone gives way to Atum's own card.
- **Web page base:** a valid page base is kept for the native view's first paint, whatever its tone. Without one, under a window of the other tone, Atum's ground for the appearance (`APP_VIEW_FALLBACK_GROUND`) paints it instead.
- **Host states:** loading, offline and error states read in the appearance's ink on `hostGround`. That is the page base when its tone matches, otherwise Atum's ground. So Platform's page-base case shows a dark control backing above a white page.
- **Card backing:** `backing` is set when there is no usable ground and the appearance is not the window's. Atum then paints `--ak-surface`.

## Decisions

- **Cache and stale menu reads.** The catalog's verified look in the snapshot is the cached look, held by main per account and replaced whole on every catalog read. It is authoritative whenever it speaks, including `null` for a look that was removed or failed. A workspace or menu read from an older pack, even one still in flight, can never put an older appearance back.
  - Main's `workspaceCache`/`readKey` (slug, app_id, version) is deliberately left untouched: no auth or routing change, and no extra fetch.
  - Only a catalog that never carried a look (catalog v1) defers to the workspace descriptor already read for the menu.
  - The panel is keyed by account, device and room in `workbench.tsx`, so an account change remounts it and drops its menu.
- **Sole-tab merged host row stays in the window's theme.** It lives in the shell's title band beside the window controls (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01). Its menus stay in the window theme too. The declared appearance dresses the card below it. Everywhere else, the bar heads the card and follows the appearance, menus included. **This is the one point to confirm with the owner.**
- **No app-slug branches, no web theme forcing, no new copy, no extra requests.** The renderer never injects CSS into, or probes, the guest page.

## Verification

- **Fixture pins.** All nine `PINNED-SHA256` entries match. All ten vendored files were compared byte-for-byte against commit `4d6125dfae914aa12b0b39b17528913eb50020ce`.
- **Fixture runs, new reader.** All 12 `navigation.json` steps and all 11 `fallback.json` cases give the expected value.
- **Fixture runs, prior reader** (`origin/main` `246737ea`, run from a scratch copy). It decodes all three published packs, drops the sibling, and renders the legacy panel:
  - legacy and page-base: paper page `#FFFFFF`;
  - no-art: the plain Kit panel.
- **Focused tests:**
  - `shared/look-pack-appearance.test.ts` (7): decoder.
  - `src/matrix/app-bots/panel-appearance.test.ts` (17): resolver, the Platform fixtures, legacy-reader parity, gallery publisher.
  - `src/matrix/app-bots/panel-appearance-render.test.tsx` (6): rendered panel. Covers home, page and Back on the first frame; the cached-menu switch; portalled menus; page base with host ground; page Automatic under a fixed app with outer changes; stale or removed look; the sole-tab row.
  - Run alongside the existing suites: all app-bots and app-view UI tests (303) and the look-pack, app-catalog and app-workspace electron tests (114) pass.
- **Static checks.**
  - `npm run typecheck` passes, including the client-boundary check.
  - ESLint reports no errors on the touched files. The only warnings left were there before this change.
- **Rendered proof.** Real Chrome with the real Kit and app CSS, using a throwaway fixture page (deleted).
  - Card and ink correct in each case: no-art home dark under light, page `home` light under dark, and `reports` dark under light.
  - Light menu on white glass under a dark window; dark menu under a light window.
  - Page-base `home`: dark backing with a readable error, while the native view still gets `#FFFFFF`.
  - Legacy pack unchanged.
  - This proof caught one bug before commit: portalled menus kept the window's glass. Fixed in `panel.css`.
- **Public guard** (`scripts/public_guard.py --base origin/main`) passes. Its 12-digit-number heuristic (pattern 6) matched the all-zero tail segments of the synthetic UUIDs in the three `*.published.json` fixtures. They are added to `scripts/public-boundary.json` `reviewed_blobs` by exact SHA-256, the same values as Platform's pins. No other file needed review.
- **Not run:** the full CI parity pre-push. Hosted CI was not run either (this lane is not allowed to push).
- **Playground is broken on `origin/main`.** `matrix-playground.html` throws, because `shared/browser/policy.ts` imports `node:net` into client code. So the existing `app-panel.browser-proof.mjs` cannot run until that is fixed. This change did not cause it.

## Follow-ups

- **Owner confirmation:** whether the sole-tab merged host row should also take the declared appearance, which would need its own opaque title-band backing.
- **Optional:** give the in-card bar's menus the legacy pack-ground tone too. Today legacy menus stay in the window theme, which is unchanged behaviour.

## Review corrections

A same-account revalidation now keeps the guest mounted only when all non-look
descriptor fields compare equal. Other refreshes retain the normal loading and
withdrawal path. A look-only refresh skips a second gallery read. The existing
manifest request also negotiates look-pack v1, so the workspace fallback can
obtain the descriptor when an older catalog omits it.

Declared page colors remain the guest first paint. Native states use the Kit
ground for that appearance even on a matching tone, because muted ink on a
midtone such as #777777 did not meet contrast requirements.

Before the correction, the refresh published loading and the manifest lacked
the header. All 372 tests passed after correction across account-domain,
app-workspace, panel-appearance and panel-appearance-render. Revalidation
published only ready snapshots through pack replacement and removal. The
rendered panel retained one open and one menu read. The merged title band
remains window-owned. No producer or release changes.

## Catalog v2 correction

The initial revalidation test held the descriptor accent fixed. Catalog v2
projects the look's light accent onto the descriptor, so an accented pack
still caused a transient loading snapshot. Reproduced on a065a1c6 with v2
while v1 remained green. The comparison now ignores both presentation fields
and still compares every authority field. Both catalog versions cover changing
the accent and removing the pack. All 373 focused tests passed. The client
boundary, renderer and consumer typechecks passed. Electron type checking
passed after listing the two imported fixtures in its composite project.
ESLint reported warnings only. Independent approval of this correction is
still needed before merge.
