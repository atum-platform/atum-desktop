# Desktop Wave 10 reliability review

REQ-NATIVE-SEAM-CUSTOM-CUT-01 covers the desktop changes from `43250d5a6a` through `9c093ac6b4`. This checkpoint keeps the application at 0.20.98.

## Runtime and persistence

- Start the macOS host probes concurrently with runtime selection. Wait before starting the synchronous device and sandbox consumers. Release failed boot and temporary-directory probes for retry. Check the bundled manifest, revision and payload before invoking the async runtime probe and await it before accepting the runtime.
- Read mutable Work markers and account paths directly. Complete legacy manifest cleanup before exposing Work. The packaged runtime presence check can still be cached.
- Use the existing durable writer for synchronous state boundaries. An unawaited write allowed an immediate reopen to see the previous state, and a later failure could undo a newer mutation. The writer uses an exclusive private temporary file, file sync, rename and best-effort directory sync. There is no outstanding state queue at shutdown. These writes can block the main thread on slow storage.
- Batch diagnostic output until the next event-loop turn or the 64 KiB threshold. A synchronous append leaves no outstanding batch for shutdown to race. Recheck file size at rotation and retry on later batches after a filesystem error. Diagnostics remain best effort.
- Validate the original Google request keys before any object reconstruction. Retain nullable optional inputs. Recognize the current macOS missing-domain and missing-key messages only for the expected preferences domain and key.

## Renderer and verification

Keep estimates while a virtual list is hidden, account for content above shared scrollers, and retain keyboard targets, active descendants and drag sources across window changes. Stop roster refresh when shutdown proceeds so a declined quit leaves refresh active.

The affected Electron, shared and renderer tests cover probe ordering and retry, immediate reopen, failed checkpoints, log flushing, Google input compatibility, native preferences, real macOS Seatbelt execution and 100-row list navigation. Renderer tests use a simulated DOM. Live drag interactions and a quantitative 10x performance target still require an instrumented desktop run. Recheck the client boundary, all desktop TypeScript projects, changed-file lint, public guard, candidate build and private overlay paths on the assembled revision.
