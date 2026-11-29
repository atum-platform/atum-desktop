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
  `src/matrix/model-names.ts`), each one with the agent whose own offer gave it, and keeps
  them in `localStorage` (`atum.matrix.model-names.v2`, keyed by account, then agent), so a
  cold start shows the last real names. The picker, the assistant card and main's cloud
  placement rows resolve a name in this order: the agent's own offer row, then the name
  the agent's own last offer gave, then the last name any offer in this account gave, then a
  neutral word. Another agent's older offer never outranks the agent's own.
- **Names are validated** (`matrixPlainModelName`, `matrixShowableModelName`,
  `isRetiredModelMoniker` in `shared/matrix-models.ts`). A `providerModel` reference must be
  1–4 `/`-separated segments, each starting with a letter or digit, followed only by id
  characters. A malformed reference (`openai/---`, an empty segment, a space) gets no name.
  So does any reference or name that carries a retired moniker after folding case,
  diacritics and separators (`atum-managed/nguyet-thuc`, `NHAT_THUC`, "Bình Minh 1.1").
  The same check guards every name learned from an offer, restored from storage, or kept as
  a chip label. Since r3 it also guards an OpenRouter shelf row's name and maker
  (`matrixShelfModelView`: a moniker display name falls back to the plain name of its
  `providerModel`, else the row is not drawn), every readable name `matrixModelDisplayName`
  derives (a moniker display name is ignored; an alias id like `nguyet-thuc` reads "Atum"), a
  connection on an Atum alias (`matrixConnectedModelLabel`), this Mac's external model labels
  (`externalModelLabel`, checked before and after its ASCII grammar) and another Mac's
  destination labels in the placement view. The fold lives in
  `shared/matrix-model-display-name.ts` and is re-exported from `matrix-models.ts`. A valid but unfamiliar provider keeps the normal display form
  (`acme/zeta-3.5-pro` → "Zeta 3.5 Pro").
- **Names belong to one account.** `bindMatrixModelNamesAccount` clears the process-wide
  registry when the account changes or signs out. Main calls it from
  `MatrixCloudModelChoices.activate`, where the offer cache already clears. The window
  calls it through `bindModelNamesAccount`, beside `bindAgentPlansAccount`, with the
  snapshot's identity. Nothing is read or written before an account is bound. The unscoped
  v1 keys are deleted on the first bind and never read.
- **The announced flagship row ("Thái Cực") is removed.** It had no served model and so no
  plain name. It was never selectable, so selection behaviour doesn't change.
- **The legacy shell** (`model-status-label.ts`, `atum-managed-model-access.ts`, the
  protected-workspace pill and menu) uses the same learned names. The retired `binh-minh`
  alias runs as the everyday model (policy map → GPT-6 Luna), so an ordinary session names it
  as the everyday model. Only the explicitly Google-protected workspace reads "Gemini": its pill
  and menu say so themselves, and the managed-model banner takes `workspaceProtected` from the
  status stack (r3 P3).
- **The ACP inventory** (`acp_adapter/model_labels.py`) reads no live offer. It names the
  two aliases as the vendored policy map serves them ("GPT-6 Luna", "GPT-6.1 Sol"). The
  retired `binh-minh` reads as the everyday model ("GPT-6 Luna"), and no fallback label that
  carries a moniker is ever returned (`is_retired_moniker`, "Atum" instead).
  `shared/work-model-labels.test.ts` pins those names to
  `packages/device-protocol/fixtures/model-choice-v1.5/fixtures/policy-map.json`.

## No default-model blip

Before this change, a cloud agent's chip showed the everyday model's moniker until the
offer (or the agent's Mac-plan selection) was read, then switched to the real model.
Now:

- Main sends `cloudModelPending: true` on a cloud agent until its first offer read
  answers, with an offer or without one (`MatrixCloudModelChoices.answered`). A first
  read that finds no offer republishes too, so the loading state always ends.
- The chip has three states: **pending**, **failed** and **confirmed**.
  - **Pending:** the offer read (`cloudModelPending`) or the Mac-plan selection read is
    still outstanding and no pick is in flight. The chip and the assistant card's Model row
    show the agent's last confirmed model. That's the chip label kept per account and agent
    in `atum.matrix.agent-model-labels.v2`. Without one, they show "Loading model…". This
    holds even when the placement (`agent-home/2.5`) or the destination snapshot arrives
    first. Their Atum row is a fallback (main lists the line-up aliases before an offer is
    read), not the selection, so it never ends the wait (r2 P1).
  - **Failed:** the read answered without an offer (`cloudModelPending` cleared, no
    `cloudModel`) and no destination snapshot names the alias (`cloudChoiceFailed`). The
    chip keeps the last confirmed label, or else shows the neutral "Atum". It never stays on
    "Loading model…" and never guesses the everyday model from a warm name cache (r2 P2). A
    plan or connection that is known still names itself.
    The failed state applies only while the cloud answers. An agent that this Mac answers
    for (`here: 'this_mac'`, an answering `macRole`) names its own model.
  - **Confirmed:** an offer is held, or the destination snapshot holds a SAVED choice for the
    answering destination. Main marks those rows `saved: true` and the view `hereSaved: true`;
    a snapshot with no saved choice (`choices: []`) still projects the recommendation as
    `current`/`here`, but that synthesized default confirms nothing (r3 P2): the composer treats
    it as failed, the card's cloud row keeps the last confirmed label or reads neutral, and the
    picker never keeps it (`destinationDefaultConfirmed`). Only when confirmed is the chip's
    label kept as the last confirmed one. A loading word, the neutral word and
    a placeholder are never kept.
- A list row whose name isn't known reads "Loading model…" only while the deciding reads
  are pending. After that it reads "Atum". The card's cloud row works the same way: its
  alias comes from its own destination snapshot, so a failed offer read leaves it named or
  neutral, never loading.

## Copy

- New key `model-picker-copy.modelLoading` (en, vi, ja, zh, zh-hant). Round 2 adds no key.
  The neutral word is the existing untranslated product name `MATRIX_MODEL_NAME_PENDING`
  ("Atum").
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

- A Mac-only person who has never had a cloud offer read sees "Atum" for Atum's rows until
  one is read. Main keeps names in memory only. The window's copy survives a restart.
- Main's registry is account-scoped but not agent-scoped. Main-side labels without an
  agent (the frozen ASCII catalog label, a Mac destination's Atum row, the legacy shell)
  use the last name any offer in the account gave. Cloud placement rows use the agent's own
  offer first.

## Renderer branding guard

`scripts/renderer-brand.mjs` used to flag a Vite chunk whose random 8-character content
hash happened to spell a brand token (`./highlighted-body-OFNGDK62-DlgPT-T3.js` failed
hosted CI on #186). A literal that is exactly a hashed asset path (`.js`, `.mjs`, `.css`,
or the `.map` of one), and an HTML `src` or `href` attribute whose whole quoted value is
such a path (inside a start tag), is now checked without its hash. Visible HTML text and
every other attribute are scanned untouched (r3 P5: `<p>./example-hermes-x.js </p>` fails). The asset's own name is still checked (`./hermes-chat-AbCd1234.js` still
fails), and so is every other string. See `scripts/renderer-brand.test.mjs`.

## Review rounds

- r1 (cross-family, HOLD): P1 placement bypassed the loading guard; P2 a failed first read
  could load forever or guess; P3 `providerModel` could carry a retired name; P4 learned
  names survived an account switch; P5 an older agent offer could overwrite a fresh name.
  All five are fixed in r2, each with a regression test named `r2 P<n>` in
  `model-picker.test.tsx`, `model-destinations-row.test.tsx`, `model-names.test.ts`,
  `shared/matrix-models.test.ts`, `cloud-model-choice.test.ts` and
  `agent-home-placement/view.test.ts`.

- r2 targeted review (HOLD): P1 shelf names bypassed moniker validation; P2 a synthesized
  destination default could pass as confirmed and be saved over the last label; P3 `binh-minh`
  read "Gemini" in ordinary shell sessions; P4 the thinking column printed the raw placement
  label instead of the agent's resolved name; P5 the branding guard stripped hash-shaped text
  from visible HTML. All five are fixed in r3, each with a regression test named `r3 P<n>`
  (`shared/matrix-shelf-models.test.ts`, `cloud-model-choice.test.ts`,
  `model-destinations.test.ts`, `model-picker.test.tsx`, `model-destinations-row.test.tsx`,
  `model-status-label.test.ts`, `atum-managed-model-access.test.ts`,
  `managed-model-banner.test.tsx`, `renderer-brand.test.mjs`,
  `tests/acp_adapter/test_atum_model_lineup.py`). The r3 sweep's extra guards (above) carry
  tests named `sweep:`. The thinking column and a placed home's rows now share one name
  (`homeOptionName` in `model-picker.tsx`): one of Atum's aliases by this agent's own offer or
  own last name first, any other label only when it is a plain name.

## Merge with main (#190, `222288e6`)

Main retired the monikers on its own (`3d9aef42`, `9dedfce7`) with built-in names:
"GPT-6 Luna", "GPT-6.1 Terra", and an announced "Sonnet 5.5" flagship row. This branch
keeps its own mechanism, served names from `providerModel` with no built-in name and no
announced row. The vendored policy map serves `nhat-thuc` as `openai/gpt-6.1-sol`, so
"GPT-6.1 Terra" would be a guess. Main's other behaviour is kept:

- **`chipUnknown`** (`a3b27bb8`, owner 2026-11-29): until Work's providers answer and the
  agent's plan read lands, the chip and the card's cloud row show a pulse and name nothing.
  When it holds it wins. Otherwise this branch's pending, failed and confirmed states apply.
  A label is never kept as "last confirmed" while it holds.
- **Placement labels:** main's warning that another Mac's older build may still send a
  moniker as `modelLabel` is applied. A placement label is shown only when
  `matrixShowableModelName` accepts it.
- **Kept as main had them:** the accent-folding test names in `model-picker-sections.test.ts`
  and the `binh-minh` de-duplication in `atum-model-menu.tsx`.

The #195 merge (`a8c4f0c4`) keeps main’s rule that an unlinked plan has no rail entry and
lists only the two served Atum models. The snapshot handler binds app faces and learns
model names before rendering.

## Verification

See the PR body for the exact commands and exit codes: the typecheck (boundary, three
tsconfigs), lint, the affected vitest files, the ACP pytest and `public_guard.py`.

For the #195 merge, all 505 focused Vitest tests passed. The supplemental Matrix app
test failure and the ESLint import-type error also reproduced on `origin/main`.
