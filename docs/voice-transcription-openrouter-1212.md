# Voice transcription: OpenRouter is a known provider (2026-12-12)

## Why

Live assistant profiles advertise `io.atum.voice_transcription_provider = "openrouter"`. Desktop's provider list
(`MATRIX_VOICE_TRANSCRIPTION_NAMES`, `apps/desktop/shared/matrix-rich-content.ts`) and the phone's both left it out.
So `matrixVoiceTranscriptionProvider("openrouter")` returned `undefined` and `matrixVoiceConsent()` returned
`transcriptionUnavailable` before it asked for consent. On desktop the voice note stayed in the composer as
"Voice transcription is unavailable." On the phone, the same missing value left a voice capture retrying before it
uploaded (P1 incident, phone 1.0.19). This change fixes desktop and gives the phone the copy it needs. The phone's
own enum fix belongs to the mobile repo.

## What changed

- `apps/desktop/shared/matrix-rich-content.ts`: `openrouter: 'OpenRouter'` joins `MATRIX_VOICE_TRANSCRIPTION_NAMES`.
  The type `MatrixVoiceTranscriptionProvider`, the IPC allowlist (`electron/matrix/ipc-policy.ts`,
  `parseMatrixCommand` `attach`), the consent check (`src/matrix/voice-note/consent.ts`) and the composer
  (`voice-note/composer.tsx`) all read this one table, so none of them needed a code change.
- `apps/desktop/src/matrix/voice-note/copy.ts`: the phone-export copy of the names adds `openrouter: 'OpenRouter'`.
  The `Record<MatrixVoiceTranscriptionProvider, string>` type would not compile without it.
- Consent is unchanged. OpenRouter gets its own account-data grant, for the pair `[assistant, "openrouter"]`. A grant
  for `openai`, `local`, `groq` or any other provider never satisfies it. Confirming a provider the profile no longer
  advertises returns `transcriptionRequired` for the advertised one and writes nothing. An unknown value (for example
  `future_unknown`) is still `transcriptionUnavailable`, with no account-data read or write.
- Durable behaviour note: `docs/assistant-voice-notes.md`.

### Checked and left alone

- `electron/matrix/voice.ts` and `pages-voice-settings.ts` (Hermes `stt.provider`/`tts.provider` settings) accept any
  identifier Hermes reports. They have no provider allowlist, so OpenRouter needs nothing there.
- `src/matrix/sdk.ts` passes the consent's provider into the sent event as is. `electron/matrix/main.ts` only checks
  whether a provider is present.
- **Publisher.** Nothing in this repository publishes `io.atum.voice_transcription_provider`. The platform sets it on
  the assistant's profile. Hermes' built-in STT names (`agent/transcription_registry.py` `_BUILTIN_NAMES`) are
  `local`, `local_command`, `groq`, `openai`, `mistral`, `xai`, `elevenlabs` and `deepinfra`. Plugin-registered
  providers can add other names, which is how `openrouter` arrives. `local_command` is also missing from desktop's
  list. Nothing here shows it being advertised, so it was not added. If the platform ever advertises it, it needs the
  same change.

## Tests (synthetic only)

| File | What it proves |
|---|---|
| `src/matrix/voice-note/consent.test.ts` (new) | `openrouter` is known and named OpenRouter. Unfamiliar values stay unknown: `future_unknown`, `OpenRouter`, `open_router`, a trailing space, `''`, `__proto__`, `toString`, non-strings. Grants for `openai`/`local`/`groq`/`nous` on the same assistant, and an OpenRouter grant on another assistant, still give `transcriptionRequired` (one GET, of the OpenRouter key only). A grant without an explicit `allowed: true` asks again. Confirming OpenRouter PUTs exactly the `[assistant, "openrouter"]` key, computed independently with `node:crypto`, and leaves the other grants alone. A mismatched `openai`/`local`/`groq` confirmation gives `transcriptionRequired` for `openrouter` with no request at all. `future_unknown` is unavailable with zero account-data calls, even with a stored grant for it. |
| `src/matrix/sdk-plain-rooms.test.ts` | Through the real SDK command path: an OpenRouter assistant with existing OpenAI, local and Groq grants is not uploaded until OpenRouter itself is confirmed. An `openai` confirmation is refused without a write. The sent event carries `openrouter`. One PUT, to the OpenRouter key. `future_unknown` is then unavailable, with no account-data request. |
| `electron/matrix/ipc-policy.test.ts` | The renderer boundary passes `transcriptionProvider: "openrouter"` on a voice note. It still refuses unknown and wrongly cased ids, `__proto__`, non-strings, and a provider on a non-voice file. |
| `src/matrix/voice-note/copy.test.ts` | The parity test now covers nine providers, plus an explicit `OpenRouter` / "Transcribe with OpenRouter?" check. |
| `src/matrix/voice-note/composer.test.tsx` | "Transcribe with OpenRouter?" then OK sends `transcriptionProvider: "openrouter"`. An unknown provider in a `transcriptionRequired` reply shows no consent line and keeps the playable draft. |

Negative control: with only the two source lines reverted, 11 of the new tests fail. With them, all pass.

## Mobile design export

Branch base: desktop `origin/main` `3f350719`, whose dist is wave 4 phone catch-up's (`51ddca80`, manifest
`193b3c38…`, 4468 strings).

### What the phone gets

- **Added 1 key:** `src.matrix.voice-note.copy.copies.transcriptionProvider.provider=openrouter`, "OpenRouter" in en,
  vi, ja, zh and zh-Hant (a product name, as for the other eight). Contract: one `choice` argument, non-nullable,
  values `local, openai, groq, mistral, elevenlabs, xai, openrouter, deepinfra, nous` (TypeScript's union order).
- **Contract refreshed, words unchanged, 8 keys:** `…transcriptionProvider.provider={deepinfra, elevenlabs, groq,
  local, mistral, nous, openai, xai}`. Each one's `choice` values gain `openrouter`. Their catalog entries are
  byte-identical.
- Nothing removed or reworded. `exactValues`, `copy-inventory.json`, `phone-copy-map.json`, glyphs and every other
  resource are unchanged. Catalog 4468 → 4469, 50 members.
- **For the phone repin:**
  - Manifest SHA-256: `16557d582ae5f37e962f9f7c5112ee155db0549d6617775448f4b8bd11a82645` (was `193b3c38…`).
  - `Localizable.xcstrings`: `c3ff05005775653efaf1d563c61d544402e9da8eae51821186042573f601f2de` (was `b9d5748b…`).
  - `copy-contract.json`: `3f1c8353aa1110a1526c77b0c8e881425ad71328f19e919cd6194f765c26c0c2` (was `f59aa96d…`).
  - `copy-inventory.json` `f1dfc3d8…` and `phone-copy-map.json` `291f16ba…` are unchanged.
  - The phone adds `openrouter` to its `VoiceNoteProvider` raw values. It reads the name through
    `V.transcriptionProvider` with the id as the choice argument, as for the other eight.
  - Merge order: any export wave that lands first changes the same three files. Re-run this spec's splice on the new
    main (don't hand-merge) and record the new manifest. Atum-app's wave 5a (`aac3615bdba`) is not on desktop main
    yet, and it must re-splice after this change, or this after it.

### Producer run (reproduction)

The producer is private (atum-app). This lane was scoped to the desktop worktree, so its inputs were not committed
there. The producer diff is saved outside the repo, in the incident's T3 session-memory folder
(`voice-capture-2210-1212/voice-openrouter-1212-producer.patch`, sha256 `e58648e3…`). It applies to atum-app
`chore/mobile-export-wave4-catchup-keys` `505701f4880` with `git apply`. Its contents:

- `phone-export-keys.json` and `phone-chat-keys.json`: +1 key each (`…provider=openrouter`, `["choice"]`).
- `test/phone-export-keys.test.mjs`: wave 4r's name pin includes OpenRouter. A new test pins the spec, the nine
  ids, each key's choice values, and OpenRouter's words in five locales against desktop's source.
- `wave-voice-openrouter-1212/spec.json`: 1 added, 0 refreshed, 8 `refreshContract`, 0 removed.
- `wave-voice-openrouter-1212/splice.mjs`: the catch-up's splice plus a contract-only refresh. A refreshed key must
  keep byte-identical words and exact values. Afterwards every contract entry shared with the producer must equal
  the producer's.

Steps:

1. **The producer can't run on desktop main as it is.** At `505701f4880`, it stops on two unrelated changes on
   desktop main since Dec 1: `Copy import outside pure inventory: apps/desktop/shared/desktop-locale.ts`, then
   `Multi-number formatter requires an explicit converter: src.matrix.bot-comms-copy.botCommsCopies.noteCount`.
   Fixing that producer drift is its own export wave.
2. So it ran on the tree it last exported, desktop `51ddca80` (an ancestor of main), with this branch's two-line
   source diff applied. `MATRIX_VOICE_TRANSCRIPTION_NAMES` and `voice-note/copy.ts` are byte-identical between
   `51ddca80` and `3f350719`, apart from this change. Scratch root: `git archive 51ddca80` of `apps/desktop`,
   `packages/atum-kit`, `packages/model-client`, root `package.json` and `eslint.config.shared.mjs`, plus atum-app
   `505701f4880`'s `packages/mobile-design-exports` without `dist`. `node_modules` was borrowed by symlink from an
   installed desktop checkout, and nothing was installed. The eleven usual throwaway `circle` glyph aliases were
   used for this run only; `glyphs.json` is not spliced.
3. Baseline, without the source diff or the producer patch: `export.mjs` 0, `--check` 0. The catch-up's splice with
   an empty spec leaves desktop main's dist byte-identical (4468 strings, 50 members).
4. With the source diff, before the producer patch: `export.mjs` 0. Tests 62/63, failing only on wave 4r's
   eight-name pin.
5. With the producer patch: `export.mjs` 0, `--check` 0, `node --test --test-concurrency=1 test/*.test.mjs` 64/64.
6. `node wave-voice-openrouter-1212/splice.mjs <root> <dist> wave-voice-openrouter-1212/spec.json` printed
   `{"added":1,"refreshed":0,"contractRefreshed":8,"removed":0,"resources":0,"strings":4469,"members":50}`. Two trial
   copies and this dist are byte-identical. A semantic diff of the old and new catalog and contract shows exactly the
   keys above.
