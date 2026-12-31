# Preparing a document without sending it

A headless host can ask the Matrix SDK to turn one document into the final encrypted event of an encrypted room,
ready for a separate publisher to send once. The SDK uploads the document's ciphertext and encrypts the event. It
never sends the event.

## Command

```ts
{ kind: 'prepareDocument', roomId: string, name: string, bytes: Uint8Array }
// resolves to
{ eventType: 'm.room.encrypted', content: Record<string, unknown> }
```

The result is plain JSON. The publisher sends `content` unchanged as an `m.room.encrypted` event, exactly once.
Sending it twice, or sending a second preparation of the same document, posts the document twice.

The command goes over the existing SDK host queue (`src/matrix/sdk-host-queue.ts`) with the attachment time limit.
It is not a renderer command: the renderer's parser (`electron/matrix/ipc-policy.ts`) has no such kind and refuses it.

## What it reuses

- `prepareMatrixEvent` (`src/matrix/prepare-event.ts`) for the event: the client's own decision to encrypt, its
  crypto backend and its room-key sharing.
- The ordinary attachment path for the file: the native attachment cipher, and the same upload as `attach`
  (`application/octet-stream`, no file name, the attachment upload deadline).
- The event is the one `attach` sends for a file in an encrypted room: `m.file` with `body`, `info` and `file`.

Nothing is hooked into `fetch` or the request layer, and no second client is created.

## Refusals

| Code | When |
| --- | --- |
| `matrix_command_invalid` | The name is empty, blank, over 200 characters, or has a path separator or control character. |
| `matrix_file_invalid` | The bytes are not a `Uint8Array`, or exceed the attachment size limit. |
| `matrix_encrypted_room_required` | The room is not joined, is plain, or cannot be confirmed as encrypted. |
| the pre-send guard's own code | The room's ordinary pre-send guard refuses (for example a peer identity needs review). |
| `matrix_prepare_unsupported` | The client cannot produce ciphertext for the room. It crosses the host seam as `matrix_operation_failed`. |

The SDK checks the same joined, encrypted room before and after each pre-send guard, and again after event encryption.
If membership ends while a guard waits, preparation stops before the next upload or encryption step. If membership
ends during room-key sharing, the caller gets no event to publish. When the room has no synced encryption state,
the crypto store must confirm encryption.

## What leaves the device

- To the media repository: the document's ciphertext, with no name.
- To the caller: megolm ciphertext. The name, the media address and the media key are inside it.

A refusal after the upload leaves an unreferenced ciphertext blob on the media repository. Its key was never
published, so it cannot be read.

## Tests

- `src/matrix/prepare-event.integration.test.ts`: a real Rust-crypto client against the test homeserver. Another
  session sends the prepared bytes, a second device decrypts the event and opens the uploaded ciphertext with the key
  from it. The refusal cases include leaving during either guard, the upload or event encryption.
- `src/matrix/sdk-plain-rooms.test.ts`: the command over the host queue, the nameless upload, parity with the event
  `attach` sends in the same room, and the renderer parser's refusal.

Not covered: a live homeserver's media upload, and the publisher itself, which lives outside this repository.

## Integration check

The SDK change was tested again with the merged connection setup and the locked Node 24
workspace. Run the commands below from `apps/desktop`. They passed all three TypeScript
projects, the client import check and 243 cases in seven files. The latter also ran on a
second Mac. The host command rechecks room membership after encryption. The test simulates
a departure during key sharing and verifies that the caller receives no prepared event.

```bash
npm run typecheck
node ../../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/matrix/{prepare-event.integration,sdk-host-queue,sdk-host-serve,sdk-plain-rooms,media,composer-attachments,text-document-actions}.test.ts
```
