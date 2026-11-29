# Model monikers retired: plain model names everywhere (29 Nov)

The owner retired the "Nguyệt Thực" line of model monikers on 28 Nov. That covers its
versioned forms ("Nguyệt Thực 1.3"), the sibling monikers in the same family ("Nhật Thực",
"Thái Cực", "Bình Minh") and their use in every locale. If desktop shows one anywhere,
that's a bug. The aliases (`nguyet-thuc`, `nhat-thuc`, `binh-minh`, `thai-cuc`) stay as
wire ids only: model selection, the gateway, the vendored protocol packs and the
playground export fixture are unchanged.

## What a model is called now

- **Atum's own aliases have no built-in display name.** `MATRIX_MODEL_LINEUP`
  (`apps/desktop/shared/matrix-models.ts`) holds only `{ id, tagline }`. A row's name is the
  plain name of the model the server serves for that alias, taken from the model-choice
  offer's `providerModel` (`openai/gpt-6-luna` → "GPT-6 Luna", `matrixPlainModelName`).
  The offer's `displayName` for these rows still carries the moniker, so it is never shown.
- **Main** parses that name in `parseMatrixCloudModelOffer`. It adds it to the window view
  (`MatrixCloudModelChoiceView.models[].name`) and learns it in the process-wide registry
  (`rememberMatrixModelNames`). Main-side labels (`agent-home-placement/view.ts`, the frozen
  ASCII catalog label `matrixManagedModelLabel`) use the learned name, or the neutral
  `"Atum"` until one is known.
- **The window** learns the names from every snapshot (`learnSnapshotModelNames` in
  `src/matrix/model-names.ts`) and keeps them in `localStorage`
  (`atum.matrix.model-names.v1`), so a cold start shows the last real names. The picker
  prefers this agent's own offer row, then the learned name, then "Loading model…"
  (`modelLoading`, five locales).
- **The announced flagship row ("Thái Cực") is removed.** It had no served model and so no
  plain name. It was never selectable, so selection behaviour doesn't change.
- **The legacy shell** (`model-status-label.ts`, `atum-managed-model-access.ts`, the
  protected-workspace pill and menu) uses the same learned names. `binh-minh`, the
  protected Google route, reads "Gemini".
- **The ACP inventory** (`acp_adapter/model_labels.py`) reads no live offer. It names the
  two aliases as the vendored policy map serves them ("GPT-6 Luna", "GPT-6.1 Sol").
  `shared/work-model-labels.test.ts` pins those names to
  `packages/device-protocol/fixtures/model-choice-v1.5/fixtures/policy-map.json`.

## No default-model blip

Before this change, a cloud agent's chip showed the everyday model's moniker until the
offer (or the agent's Mac-plan selection) was read, then switched to the real model.
Now:

- Main sends `cloudModelPending: true` on a cloud agent until its first offer read
  answers, with an offer or without one (`MatrixCloudModelChoices.answered`). A first
  read that finds no offer republishes too, so the loading state always ends.
- While the offer or the Mac-plan selection read is pending, and no pick is in flight, the
  chip and the assistant card's Model row show the agent's last known model. That's the
  chip label kept per agent in `atum.matrix.agent-model-labels.v1`. Without one, they show
  "Loading model…". They never show the everyday model as a guess.

## Copy

- New key `model-picker-copy.modelLoading` (en, vi, ja, zh, zh-hant).
- `shelfCostlyDetail` no longer names a moniker. It now says "Uses more Protons than
  Atum's own models", with the equivalent in each locale.
- `code-switch.json` drops the "Bình Minh 1.1" term.
- Phone export: no exported key or string carried a moniker. `dist/fixtures/playground.json`
  carries alias ids only. So there's no new export wave, and the manifest digest is
  unchanged. `modelLoading` is desktop-only until a phone wave asks for it.

## Left as is, deliberately

- The vendored platform packs under `packages/device-protocol/fixtures/**` are
  byte-identical pins. They still carry the server's moniker `displayName`. The platform's
  policy map is the server-side source. Retiring it there is a platform change, and
  desktop ignores the field either way.
- Dated design and port notes under `docs/` keep their history.
- "Bình Minh" in `src/app/dm/dm-mentions.test.ts` is a person's name in a mention test.
- The launch "eclipse" animation and its `eclipseTile` token are visual design, not a
  model name.

## Known limits

- A Mac-only person who has never had a cloud offer read sees "Atum" or "Loading model…"
  for Atum's rows until one is read. Main keeps names in memory only. The window's copy
  survives a restart.

## Verification

See the PR body for the exact commands and exit codes: the typecheck (boundary, three
tsconfigs), lint, the affected vitest files, the ACP pytest and `public_guard.py`.
