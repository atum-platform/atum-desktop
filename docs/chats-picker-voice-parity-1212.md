# Chats model picker parity and one composer mic (2026-12-12)

Owner request (via Platform/Desktop captain, 2026-12-12): Desktop Chats picker parity with T3 upstream
`ed478ae0aec490af4c534626da8bae829f3bc966` (web `ModelPickerContent.tsx`, `ProviderModelPicker.tsx`, mobile-nitro
`ModelPicker.tsx`), and one voice-note mic in the Chats composer, with the separate dictation mic retired.

Branch `t3/desktop-chat-picker-voice-parity`, from `origin/main` `3d442d98` (#348 merged). Scope: the Chats composer,
picker, their tests and metadata only. Computer, Preferences, release files, providers and user session models are not
touched.

## Sources

T3 Code (MIT, Copyright (c) 2026 T3 Tools Inc.) at `ed478ae0`, read from the local `atum-work` clone:

| Upstream | What Chats takes |
| --- | --- |
| `packages/provider-core/src/modelShortName.ts`, `packages/client-runtime/src/providerClients.ts` (`resolveModelShortName`, driver `modelFamilies`) | Taken as is into `apps/desktop/src/matrix/model-short-name.ts`. The vendored Work picker kit does not export it, so it is copied rather than rewritten. |
| `apps/web/src/components/chat/providerIconUtils.ts` `getTriggerDisplayModelName` | The chip's name beside the provider mark: `shortChipLabel` shortens each `·` part of the label ("Claude Sonnet 5.5 · High" beside Claude's mark reads "Sonnet 5.5 · High"). The accessible name keeps the full name. A chip showing a warning has no mark, so it keeps the full name. |
| `ProviderModelPicker.tsx` `DockedPickerContext` `modelLabel` | The effort column's heading uses the same short name, with the full name in its `title`. |
| `ModelPickerContent.tsx` search `onKeyDown` ArrowRight, `ProviderModelPicker.tsx` `focusEffort` | Right arrow with the caret at the end of the search, or on a row: if the highlighted row is not the selected model, it is picked first through the same `onChoose` as a click, so consent, eligibility and saved effort all apply. Focus then moves to that model's levels once they render and unlock. A highlighted row that cannot be picked changes nothing. Hovering or arrowing onto a row never writes anything. `shared-agent-model-picker.tsx`. |
| `ModelPickerContent.tsx` `legacySection`, mobile `ModelPicker.tsx` `isOlder` | `foldLegacyRows` (`model-picker-sections.ts`): in one provider's list, rows marked `legacy` that are not favourites go last, behind a trailing "Show more" / "Show fewer". The current model always shows. Search and Favorites stay flat, so search reaches every listed row and nothing is cut to a top N. |
| Docked effort column (selected model's levels whatever tab is showing) | `model-picker.tsx`: the column follows the selected model, a pick in flight included, on any rail tab, in favourites and in search. It no longer disappears while another provider's list is open. Levels stay locked while a pick is written, as before. |

`apps/desktop/third-party/app-components.json` (`t3code-model-picker`) names the new file and commit.

## Pending metadata: `legacy` is not populated yet

No catalog Chats reads carries T3's `isLegacy`:

- the platform plan read (`work.subscription.state`, `electron/work/surface/plan-contract.ts:106`) is `.strict()`, has
  no such field and caps a plan at 16 models (`:124`, `:170`), and Desktop's native plan parse caps at 16 too
  (`plan-capabilities.ts:12`);
- `MatrixModelRoute`, `WorkPlanModel` and `MatrixAgentHomeModelOption` have no such field.

`legacy` is therefore a display-only field on `PickerRoute`. It is never sent anywhere, and nothing sets it until
Platform ships versioned metadata. The outbound subscription report (`platform.ts` `reportSubscription`) and every
wire shape are unchanged. Raising the 16-model cap and adding the flag are Platform contract work that the Desktop
captain has requested. Once they land, the plan rows in `model-picker.tsx` set `legacy` from the new field, and the
fold is already built and tested.

## One composer mic

- `MatrixVoiceDictation` (`voice.tsx`) and its tests are removed. Read aloud stays.
- The voice-note mic (`MatrixVoiceStart`) is the composer's only mic. It records, then the ledge reviews, plays and
  sends (`voice-note/composer.tsx`, unchanged). It now stays beside Send while a draft is typed. The draft waits in the
  hidden box and comes back unchanged after a send or discard. Send stays the round button and stays enabled with a
  draft.
- It shows only in rooms that take voice notes (`voiceRoom`: people chats and cloud assistants), so a local Mac
  assistant, whose voice-note attachments `main.ts` refuses, has no mic and therefore no dead one. Nothing records
  there, and no recording is turned into text without the person knowing. Speech to text there is the OS keyboard's
  own dictation, which types into the box as before.
- Stop (cloud stop, Hermes cancel) still replaces Send while a reply runs. Copy is unchanged.
- No "Action Button" capture path exists in Desktop (a grep of `apps/desktop` and `docs` finds only unrelated UI);
  nothing there changed.

## Copy

Neon locked (2026-12-12): EN `showOlderModels` "Show more", `hideOlderModels` "Show fewer"; VI "Xem thêm", "Thu gọn".
ja/zh/zh-Hant reuse existing app strings ("さらに表示"/"表示を減らす", "加载更多"/"收起", "載入更多"/"收合"). Neon may want
to lock those as well.

## Verification (2026-12-12)

| Check | Result |
| --- | --- |
| `npx tsc --noEmit -p apps/desktop` | clean |
| eslint, changed files | 0 errors; `model-picker.tsx` / `app.tsx` warnings at or below the `origin/main` count |
| vitest: `app.test.tsx`, `model-picker*.test.*`, `shared-agent-model-picker`, `model-short-name`, `voice`, `voice-note`, `src/app/chat/composer`, composer-plus, composer-dock, work-consent-card, `src/matrix/pet`, overlay-inventory, matrix-pet-composition, third-party-notices (38 files) | 1045 passed, 2 failed, neither caused by this change. (1) `third-party-notices` noVNC lockfile case: `package_not_installed: apps/desktop/node_modules/react-router-dom` in the shared deps, the same cause recorded in `docs/chats-composer-graft-1212.md`. (2) `app.test.tsx` "keeps an unnamed Team Space sender…": an 11 s timeout under load; it passes alone and passed in the previous full run. |
| Browser proof `composer-footer.browser-proof.mjs` (`chat-model-picker`, 280/400/700 px × EN/VI × light/dark) | 12 of 12 pass: no dictation mic, voice-note mic and chip inside the composer and topmost with and without a draft, Send enabled with a draft, picker opens by keyboard and click, Escape returns focus |

New tests: short names (upstream's cases plus Sonnet 5.5 and the chip label); the fold (current kept, favourites never
folded, search flat over 40 legacy rows); the kit host's Show more / Show fewer, short heading, and search right arrow
(highlight alone picks nothing); the right arrow in the full picker (no write on highlight, a pick on right, then focus
on the picked model's levels once sync confirms); the column staying on Atum's tab; the app's local-assistant no-mic
case, the people-chat mic beside a draft, and the cloud-assistant mic, Send and Stop.

## Decisions and follow-ups

- Atum's icon covers several model families. Its catalog keeps published names such as GPT-6 Luna across the chip,
  picker rows and effort heading. Native provider icons use T3's short labels. Search and routing still use original data.
- **The legacy toggle is a button, not a combobox item.** The kit does not export `ComboboxItem`, so arrow keys do
  not reach it; Tab does.
- **Focus after a right-arrow pick** waits until the picked model is selected and its levels unlock (at most about six
  seconds, the picker's pick hold). It stops if the person moves focus within the card first.
- Now unused and left in place to keep this diff narrow: the dictation strings in `src/i18n/*`
  (`voiceDictation`, `stopDictation`, `transcribingDictation`, `notifications.voice`), the `voice.transcribe` bridge,
  and `ComposerFeedback` (`composer-surface.tsx`, a generic slot with no caller now).
- Platform: versioned `isLegacy` plus the full eligible list on the plan read (owner row with the captain).

## Integration on 246737ea

The focused UI run passed 188 tests across picker, shared host, short labels,
sections and voice. Updated the row and effort assertions for Atum and ChatGPT.
Renderer type checking identified an overly narrow filter type in the legacy
test helper. It now takes the picker's actual filter type, which allows a
Favorites view without a provider. No catalog fields or route IDs changed.

## Review corrections

Two regressions reproduced on 51716b1d. Search from Favorites or the Atum
tab missed eligible ChatGPT rows, and a model shortcut could interrupt a
pending plan effort save. Search now ignores browse filters until cleared.
The same busy condition applies at the row and selection handler, so clicks,
keyboard shortcuts and retries wait for the write. Number shortcuts follow
the visible route IDs after folding.

The two reproductions now pass. All 189 focused tests passed, renderer
type checking passed and lint reported warnings only. The selection test
also verifies the next model pick succeeds after the effort save completes.

## Shared picker scope

The broader picker run exposed two incorrect assumptions. Move and Advanced
retain provider-scoped search, so only the Chats caller clears its browse
filter during a query. A shelf row with the Anthropic mark now checks for the
short Opus label and keeps the existing maker and pricing assertions. All
238 tests across the 11 picker, label and voice files passed. Renderer types
passed. This remains a source checkpoint pending independent clearance.
