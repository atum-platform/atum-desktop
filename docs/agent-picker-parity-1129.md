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
