# Atum Kit 0.1

The shared token and component layer for desktop, web and phone. The owner
approved these values after the 2026-10 UI audit; `approved-0.1.css` is that
stylesheet, verbatim, and the tests fail if a generated value drifts from it.

- `tokens.json`: the only source of `--ak-*` values. Semantic colour roles
  (light and dark), type roles, space, radii, control heights, icon sizes,
  motion, glass, plus a `phone` group for phone-only deltas.
- `components.css`: the hand-maintained `.ak-*` component rules. It must not
  declare tokens.
- `icons.json`: the Phosphor icons the kit exposes, from the pinned
  `@phosphor-icons/core` 2.1.1 (MIT). `src/icon.tsx` renders one by name
  (`<AkIcon name="compass" weight="fill" size="lg" />`) with `.ak-icon` sizing
  and `fill: currentColor`.
- `shell.css`: the hand-maintained shell chrome Chats (the desktop) and Atum Work
  share: `.atum-icon-btn`, `.atum-row`, `.atum-panel-foot`, and the T3 bridge
  for Atum Work (scoped to `:root[data-atum-mode]`). It must not declare tokens;
  its values are `tokens.json` `shell`.
- `dist/` (generated, committed): `atum-kit.css` (token blocks + components),
  `atum-kit-tokens.json` (the phone projection, shipped through
  `packages/mobile-design-exports`), `phosphor-icons.json`, and the shell pair:
  `atum-shell.css` (`--ak-shell-*` blocks + `shell.css`) and `atum-shell.json`
  (contract `version`, layout constants, the material vocabulary, and the sheet's
  SHA-256 and byte length).

### The shell sheet (REQ-WORK-CHATS-UNIFIED-SHELL-01 S1)

One generated stylesheet paints the shell chrome in both Chats and Atum Work, so the two cannot drift by
hand. The desktop imports `dist/atum-shell.css` right after `atum-kit.css` and reads its tokens through the
old `--atum-*` names (aliases in `apps/desktop/src/styles.css`, which computes exactly the strings it declared
before the move; `apps/desktop/src/app/atum/kit-shell.test.ts` freezes them). atum-work vendors
`atum-shell.css` and `atum-shell.json` byte for byte and checks the digest (follow-up slice S1-Work).

- Materials: opaque shades by default; under `html[data-atum-vibrancy]` the frame and the roster card are
  tints over the macOS material; `prefers-reduced-transparency: reduce` turns every tint back into its
  opaque shade. Light on `:root`, dark on `.dark`, mirroring the desktop's own material scopes.
- T3 bridge: only the Atum Work build sets `data-atum-mode` on its root. There the bridge defines the
  `--atum-*` names the shell rules read and points T3's `panels` sidebar at the shell materials: the list
  card paints `--ak-shell-roster-tint`, nested `bg-sidebar` paints `--ak-shell-roster-inner` (transparent
  under vibrancy, the opaque shade otherwise), and the search field, row hover and selection take the same
  fills as Chats' roster.
- Work learns the window material from `window.atumWork.shell = { version, material }` (the desktop's Work
  preload) and sets the same `html[data-atum-vibrancy]` attribute.
- `approved-0.1.css` holds the moved values (its Shell section); `test/shell.test.ts` fails if the sheet
  drifts from them, if a bridge rule escapes its scope, or if the output is not byte-for-byte stable.

- `src/composer/` (`@atum/kit/composer`): the shared composer (owner 2026-12-12, option B), grafted from T3 Code
  v0.1.11 with each seam named in its file: `ComposerControl` (T3's control chip, class recipe verbatim),
  `ComposerFooter` (ChatComposer's footer row: attach, project, controls, primary actions; a size container so the
  model chip sheds its mark, then truncates, at narrow widths) and `ComposerModelPickerTrigger` (ProviderModelPicker's
  chip; the host owns the popover). Tailwind classes in T3's colour names; the desktop maps them to T3's
  `--app-theme-*` variables inside the footer and adds the folder as a Tailwind source. `test/composer.test.tsx`
  checks the recipe against the vendored upstream files. Inventory and plan: `docs/chats-composer-graft-1212.md`.

- `t3/`: T3 Code's design layer (MIT), vendored byte for byte from tag v0.1.11 by
  `scripts/sync-t3-design.mjs` (`npm run --workspace @atum/kit sync:t3`), the base of the Kit since
  2026-11-24. `scripts/t3-theme.mjs` turns the Kit's palette into a T3 theme file
  (`dist/atum-t3-theme.json`, Work's theme) and the T3 `--app-theme-*`, `--control-radius` and
  `--glass-*` variables in `dist/atum-kit.css`. See `t3/THIRD-PARTY.md`.

Regenerate with `npm run --workspace @atum/kit build`; never edit `dist/`.
`npm run --workspace @atum/kit check` fails when `dist/` is stale, then runs
the typecheck and tests.

Theme scope: light tokens on `:root` and `.ak-light`; dark tokens on
`.ak-dark` and on the desktop's `.dark` root class (set by `applyTheme`).
`color-scheme` is set only by `.ak-light` and `.ak-dark`, so the desktop's own
inline `color-scheme` is untouched. Every class is `ak-` prefixed, so loading
the kit (desktop `src/styles.css`, and through it the web app) changes no
existing surface; surfaces adopt it in their own changes.

To change an approved value, update `approved-0.1.css` with the owner's new
approval in the same change as `tokens.json`.
