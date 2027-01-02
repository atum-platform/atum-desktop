# Smaller Mac runtime, 2 January 2027

Prune unbuilt TUI and web sources from the packaged copy. Keep the two
gateway and clipboard helpers, web fonts, bundled documentation and
model seed. Omit CI, test and container inputs and preview-only Google
API versions. Stable schemas remain available offline. Changes apply
after source composition and before probing, compilation and signing.
The archive has no bytecode caches. Compilation still produces the
relocatable caches needed by the signed runtime.

For comparison, copy a Mac runtime's `python` and `hermes-agent` to a
temporary directory with `cp -cRp`. Never prune the installed bundle.
Run `pruneNonRuntimeSource` and `pruneGooglePreviewDiscoveryDocuments`
on those copies. Sum file sizes and allocated blocks by walking regular
files with lstat, excluding symlinks, before and after.

The local arm64 fixture lost 1,280 files, 17,941,682 logical bytes and
20,828,160 allocated bytes. This measures the two staged directories
before re-signing. It does not measure installer size or free space.
The isolated import probe resolved 11 runtime modules and all three
setup methods. With network access disabled, Python 3.14.7 built static
Discovery clients using anonymous credentials for Gmail, Calendar,
Drive, Docs, Sheets, People, Chat and Compute. The staged client
removed only `compute.preview.json` from 381 schemas.

For the full source probe, set `ATUM_SLIM_RUNTIME_PYTHON` to the path
of a packaged Python with the runtime dependencies. From `apps/desktop`
run the following command with Node 24 after installing locked dependencies.

```sh
node ../../node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 \
  scripts/slim-runtime.test.mjs scripts/stage-bundled-runtime.test.mjs \
  scripts/audit-runtime-licenses.test.mjs
```

## Combined check with the invitation fix

The desktop and packaging paths were unchanged by the invitation fix.
The combined macOS run passed 320 tests in 15 files. Use the command above
with the packaged interpreter, add the following paths and keep one worker.
Set `ATUM_SYNC_PYTHON` to a local Python 3.14 and block outbound requests.

```sh
electron/matrix/desktop-proofs.test.ts shared/room-participation/ \
electron/matrix/groups/ electron/matrix/{invocation,local-authority}.test.ts \
src/matrix/{group-chain-publish,group-settled,room-policy}.test.ts
```
