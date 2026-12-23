# Model picker: provider states and sign-in in place (2026-12-23)

State: Stage 1 implemented locally, not released. Request: REQ-MODEL-PICKER-REUSE-T3-01.
Paths are relative to `apps/desktop/`.

## Problem

Opening the Claude tab with a subscription connected but no models published showed an
empty pane, with the thinking levels of an unrelated ChatGPT model beside it.

- `src/matrix/shared-agent-model-picker.tsx` always mounted the kit's `ComboboxList`. Its
  scroll area is `height: 100%`, so with no rows it filled the pane and pushed the message
  below the visible card.
- The right column drew the selected model's levels whichever provider was being viewed.
- The rail filter compared the wrong source, a greyed subscription row could carry another
  provider's reason, and the "connect your plan" state was hidden by an unrelated gate.

## What changed

- `model-picker-provider-state.ts` is a pure function from what the app already knows about a
  provider to one state: rows, loading, sign in, sign in again, no models, Work off, Work
  offline, or read failed. `model-picker-provider-state-card.tsx` draws it in the list pane.
- The list is mounted only when it has rows. The vendored kit is unchanged.
- Each action calls something that already exists: the account connect sheet, Work's
  `setWork` / `open` / `retry`, the plan reads, and the OpenCode Go dialog. There is no new IPC.
- `src/app/connections/` separates `reconnect` from `connect`. A reconnect opens the same
  sheet with its own title.
- `model-picker-effort-state.ts` makes the right column follow the viewed tab. With no levels
  to show it keeps its 192px column and says why, so switching tabs never moves the card.
- Rail entries that need attention carry a status and reason in the kit's own tooltip.
- `model-picker-copy.ts` has the approved strings in all five locales, and the OpenRouter
  sign-in text that was hardcoded English now comes from there.

The copy table must stay a module constant named `COPY`. The phone's copy export finds its
strings by that name, so renaming it removes them from the phone.

## Decisions

- An assistant's own restrictions (not allowed, Google connected, encrypted chat) keep their
  existing one-line note. The approved copy does not cover them.
- A plan connected natively is never described as signed out because the registry lags.
- "Turn on Work" also opens Work. The setting alone does not start it.
- If turning on or reconnecting Work fails, the picker shows Work settings' existing failure
  text, which exists in English and Vietnamese only.
- "Use model default" is hidden while the right column is explaining a provider state.

## Known limits

- Reconnect reloads Work's view when Work is already running and only the plan is missing.
- An older host that cannot read plans can show a linked ChatGPT with no known models as
  offline. Without Work on that device, Reconnect only reads again.
- When a plan has no models but the registry still says connected, the connect sheet can report
  success before the browser sign-in finishes.
- The kit's tooltip frame has English, Vietnamese and Traditional Chinese words only. Japanese
  and Simplified Chinese show the translated reason inside an English frame.
- An assistant with no provider to list at all (for example one answering on this Mac before any
  model read) now shows "Couldn't load Atum models" with "Try again" and "Open Connections". This is
  the approved fallback. It replaced the line "No models are available through this assistant's
  connections.", and it can appear when no read actually failed.
- Three older OpenRouter and Atum Free strings are still English because no approved text covers
  them: "Atum Free works only on accounts without Google connected.", "Uses your OpenRouter
  account" and "Reconnect OpenRouter".

Not done here: Stage 2, the wider consolidation onto the kit.

## Verification

- State tables: `model-picker-provider-state.test.ts`, `model-picker-effort-state.test.ts`.
- Copy parity and tone: `model-picker-copy.test.ts`, `vietnamese-copy-guard.test.tsx`.
- Behaviour and layout: `model-picker.test.tsx` and `shared-agent-model-picker.test.tsx`. With the
  old layout put back, nine of these tests fail.
- Real Chrome: `src/matrix/model-picker.browser-proof.mjs` opens the picker fixture in light and
  dark, five languages and every state, and checks that the message and action are visible,
  inside the list pane and clickable. All 164 cases passed.

To repeat the browser check, from `apps/desktop/`:

```sh
npx vite --host 127.0.0.1 --port 5237
node src/matrix/model-picker.browser-proof.mjs http://127.0.0.1:5237 <output-dir> [case-label-part]
```
