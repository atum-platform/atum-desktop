# Assistant voice notes

Cloud assistant chats with Hermes voice transcription use the same Ogg/Opus recording and playback as people chats. Send checks the assistant’s current Matrix profile for `io.atum.voice_transcription_provider`. If this provider needs the sender’s permission, the composer shows “Transcribe with <provider>?”. OK grants permission and sends the draft. Not now dismisses the prompt and leaves the draft playable. An unavailable provider leaves the draft in the composer.

Consent is private to the signed-in Matrix user and syncs through account data. Each assistant and provider pair has its own event type, `io.atum.voice_transcription_consent.<sha256>`. The suffix hashes the UTF-8 bytes of the compact JSON array `[assistantMatrixUserId, provider]`. The content is `{"allowed":true}`. A sent voice message carries the approved provider ID in `io.atum.voice_transcription_provider` so the receiving gateway can enforce the same choice.

Desktop knows a provider only when it is listed in `MATRIX_VOICE_TRANSCRIPTION_NAMES` (`apps/desktop/shared/matrix-rich-content.ts`): `deepinfra`, `elevenlabs`, `groq`, `local`, `mistral`, `nous`, `openai`, `openrouter` and `xai`. `voice-note/copy.ts` repeats the names for the phone export, and `copy.test.ts` keeps the two equal. Any other value, including one a newer server starts advertising, is unavailable: Send reads and writes no consent and keeps the draft. Each listed provider has its own grant. A grant for one provider never stands in for another, and confirming a provider the assistant no longer advertises asks again for the advertised one without writing anything. `openrouter` was added on 2026-12-12 because live assistant profiles advertise it (`docs/voice-transcription-openrouter-1212.md`).

The composer and SDK regression tests exercise the inline prompt, deferred send, repeat send, and a provider change between the prompt and OK.

## Inline transcript reader

Desktop reads the frozen `atum.voice-transcript/1` contract for REQ-VOICE-CAPTURE-STREAMLINE-01. It combines SDK reference relations with loaded events after decryption and selects the newest valid notice for a same-room main-timeline audio message. Ties use descending event ID order. Ready text stays literal inside the sender’s voice bubble. Plain audio uses a display-only file card when there is a transcript or failure caption. Its existing download and invocation restrictions remain in place.

An original `io.atum.voice_transcript` marker suppresses even malformed, orphaned and future notices. Carrier edits cannot replace visible text, and thread mentions cannot trigger auto-follow or an agent response. The roster and thread views subtract known unread carrier pushes from SDK counts without changing read receipts. Unloaded history remains represented by the SDK totals. Opaque ciphertext can only be classified once the SDK obtains clear content.

Regression coverage includes SDK-only references, missing-key recovery for both events without reselecting the room, mixed visible and hidden unread counts, malformed edits and thread mentions, invocation read-back, and the plain-audio card. The reader was checked against all 26 Platform fixtures at pack digest `5a8d7349c1a7a4bc7de2a9b713b2526c143add0cb76b01c9894ca9cc800ad851`. This is a local review checkpoint. Release and live verification remain with the coordinating session.
