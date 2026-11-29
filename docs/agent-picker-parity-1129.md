# Agent picker parity with Work (2026-11-29): built, not live

Owner, 2026-11-29: "As much as appropriate we should have parity (maybe even reuse the same artifact)
for model pickers everywhere (agent, work, chat etc.)". Also: only enabled or auto-detected providers in
the rail, Atum first under Favorites, and no custom "Quick / Balanced" labels. This is the standing
11-08 decision (one model picker everywhere, T3-style). Work's side is atum-work PR #28
(`fix/picker-parity-1129`, `docs/work-picker-parity-1129.md`).

## Step 1: the agent/chat picker behaves like Work's

- **T3's thinking labels.** The agent picker names a level by the provider's own word, as T3 does:
  Off, Minimal, Low, Medium, High, Extra High, Max (`PROVIDER_EFFORT_LABELS` in
  `src/matrix/model-picker-copy.ts`). The Atum relabel (Quick / Balanced / Thorough, Nhanh / Cân bằng /
  Kỹ) is gone, and so is the `thinking` block of `model-picker-labels.json`. The ids sent never
  changed. Decision: the level words are not translated, because Work shows the provider's English
  descriptor labels in every language and the owner asked for the same words in both pickers. The
  column heading still follows the app's language.
- **The rail lists linked plans only.** A plan this account never linked anywhere
  (`not_connected` in `accountPlanRows`) has no rail entry; the rail's Connect adds it. This is T3's
  rule (the rail lists enabled instances). A linked plan that needs a new sign-in (`needs_attention`)
  keeps its hollow entry, as T3 keeps a signed-out instance as Not ready. The plan this assistant is
  set to stays listed even after the account unlinks it.
- **Atum first, no badge.** The desktop rail already ran Favorites, Atum, then the rest, and Atum draws
  its own mark with no initials. New tests lock both in.
- **Copilot icon: not seeded here.** T3 drops `agentId` for a `source: 'local'` ACP instance
  (atum-work `apps/web/src/providerInstances.ts` `applyProviderInstanceBranding`, and the server sets no
  icon URL for local sources). Switching the seed to `source: 'registry'` would also turn off T3's native
  Copilot browser login (`usesCopilotBrowserLogin` requires the local `copilot --acp` command). So a
  registry id in `electron/work/plan-providers.ts` would change nothing. The fix belongs in Work: map a
  local `copilot` command to the `github-copilot-cli` registry icon (the ACP adapter already detects it
  by command name).

## Verification

- `src/matrix/model-picker*` and `src/app/connections`: 218 tests pass, including four new ones:
  provider words in Vietnamese, a never-linked plan missing from the rail, a `needs_attention` plan kept
  with no badge on Atum, and an unlinked plan kept while it is still the assistant's choice.
- All of `src/matrix`: 6,311 tests pass. Ten files fail to import because the shared deps install
  lacks `@assistant-ui/react-streamdown`; none of them is a picker file.
- Typecheck: clean apart from the same missing module (`markdown-surface.tsx`, `shiki-highlighter.tsx`,
  `markdown-blocks.ts`, `markdown-preprocess.ts`). Lint: no new warnings on changed lines.
- The renderer brand gate's tests and `scripts/atum-branding.test.mjs` pass. The gate itself scans a
  built renderer, and the renderer can't build without that module.

## Follow-ups

- The phone export (`packages/mobile-design-exports`) is a reviewed snapshot. It keeps the old words
  until its next pin bump.
- Step 2 (one shared picker component from atum-work) is below.

## Step 2: one picker component from Work (plan; not built in this run)

The audit's path B (picker-parity-1129, "shared leaf components") was to have atum-work expose T3's
`ModelPickerSidebar`, `ModelListRow`, `ProviderInstanceIcon` and the effort column as one package,
unchanged, with the desktop mapping its data onto them. Measured at atum-work `fix/picker-parity-1129`
(7cf9a8c6c9), the four pieces are not leaves, so "unchanged" doesn't hold:

| Piece | Lines | What it pulls in |
|---|---|---|
| `ModelPickerSidebar` | 234 | `gt-react`, `@base-ui/react/toolbar`, `providerInstances` (readiness and badge rule), `i18n/messages`, tooltip |
| `ModelListRow` | 154 | renders a base-ui `ComboboxItem`, so it only works inside T3's `Combobox` root (`ui/combobox`, 287); `gt-react`, badge, button, kbd |
| `ProviderInstanceIcon` | 198 | `Icons` (544), `AcpRegistryIcon`, `providerDriverMeta`, `ProviderPackageIcon` (every provider package's client icon), client-runtime |
| `ComposerEffortColumn` | part of `ComposerModelEffort` (739) | `useTraitsSelection` (TraitsPicker, app state), `DockedPickerContext` (ProviderModelPicker), `ComposerFooterControls`; only `ColumnRow`, `EffortRows` and `moveBetweenRows` are presentational |

There are three more gaps. T3's GT locales (`apps/web/gt.config.json`) have no `vi` or `zh-hant`, so the
shared chrome ("Favorites", "Search models", "Default", the readiness lines) would be English for
Vietnamese users. The desktop's rows carry things T3's row has no slot for: the Proton price line on
OpenRouter shelf models, Mac icons on plan models, Atum's tagline, a disabled reason, a note with one
action, and the in-list Connect state. And the desktop doesn't depend on `@base-ui/react`, `gt-react` or
effect today.

What this run did instead: step 1 (behaviour parity) and the shared labels file synced byte for byte in
atum-work (`feat/picker-package-1129`). No package code was written. Work's checkout here has no usable
install, so Work-side component code couldn't be tested, and an untested half-package would only add
code nothing uses.

### Slices for the rest (each mergeable on its own)

1. **W1, Work: a presentational effort column.** Move `ColumnRow`, `EffortRows`' rendering and
   `moveBetweenRows` into `ComposerEffortColumnView` with plain props (heading, model, levels with
   label and isDefault, selected, onSelect, locked). `ComposerEffortColumn` stays the stateful wrapper,
   so Work's behaviour and its browser tests are unchanged. Offer it upstream to pingdotgg/t3code so the
   fork patch doesn't grow.
2. **W2, Work: row slots.** `ModelListRow` gains optional `subtitle` and `trailing` slots (the price
   line, Mac icons, a reason). This is an upstream-shaped change too.
3. **W3, Work: `picker-kit` build.** One entry exporting `ModelPickerSidebar`, the `Combobox`
   root/list/input, `ModelListRow`, `ProviderInstanceIcon` and `ComposerEffortColumnView`. Vite library
   mode, `react`/`react-dom` as peers, base-ui, `gt-react`, lucide and the icons bundled, and one CSS file
   compiled through Work's Kit theme (`atum-work/theme`) inside a CSS layer so it can't collide with the
   desktop's Tailwind. A browser test renders every export in a bare React root from fixtures.
4. **W4, Work: picker words in `vi` and `zh-hant`.** Hand-written entries for the roughly 25 picker
   strings, or a `messages` prop the desktop fills from its own copy. Generating them with GT's translate
   service would be paid, so that needs an owner yes.
5. **D1, desktop: pin the kit.** It ships as a built artifact pinned to a Work commit: a tarball URL
   with an integrity hash, or a committed `dist` on a pinned SHA, per the dependency pinning policy.
   Add the T3 MIT notice (already in `third-party/licenses/app/t3code-LICENSE.txt`).
6. **D2, desktop: the adapter.** `model-picker-t3-adapter.ts` maps `PickerFilterSource` to rail
   entries (Atum keeps its own mark through the icon slot; plan providers map to `codex` /
   `claudeAgent` / `antigravity` driver kinds), `PickerRoute` to row props plus slots, and
   `PickerEffortChoice` to the effort view. `model-picker.tsx`'s data logic stays. This deletes
   `model-picker-panel`, `-list`, `-filter`, `-effort-column` and `-provider-mark` (about 980 lines and
   their style tests), and slims `model-picker-spec.json` to the desktop-only card measures.
   `model-picker-labels.json` keeps only Atum's taglines, or moves into the desktop copy.

Size: W1–W4 about 1.5 days, D1–D2 about 2 days, then one cross-family review. Risks: renderer
bundle size (base-ui and `gt-react` enter the desktop renderer), a second React copy if the peer
setup is wrong, and Tailwind class collisions (hence the CSS layer).

Decisions for the coordinator: hand translations or paid GT for `vi`/`zh-hant` (W4); upstream PRs
first or fork patches for W1/W2; tarball or committed `dist` for D1.
