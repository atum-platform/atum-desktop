# Canonical desktop build

The desktop product is Atum Matrix Candidate. Run commands from the repository
root after the root workspace install, with a supported Node release (CI uses 24).

```sh
npm run build --workspace apps/desktop
npm run dev --workspace apps/desktop
npm run pack --workspace apps/desktop
```

`build` and the compatibility alias `matrix:build` emit `dist-matrix` using
`scripts/build-matrix-candidate.mjs`. The app manifest starts `matrix-main.mjs`.
`dev`/`start` rebuild and launch that same directory with
`--matrix-config=matrix-public-config.json`, the checked-in public service config.
No operator config is required for a clean development checkout. This connects
to public Atum services; it does not supply credentials. For a separate service,
build and run `electron dist-matrix --matrix-config=/absolute/path/dev-config.json`
from `apps/desktop`. `npm run preview --workspace apps/desktop` serves the built
`dist-matrix` renderer (without the Electron capability bridge).
There is no alternate legacy Electron target or hot-reload authority. For fixture UI iteration, run Vite from
the desktop workspace and open `/matrix-playground.html`. Playground source is
retained but excluded from the shipped renderer.

The build includes Matrix chat, management pages, pet overlay, SDK, all Matrix
preloads and the Work sidecar preload. Its module manifests reject legacy
authority imports. macOS builds compile the native helpers; Linux CI verifies
the JavaScript/renderer bundles without packaging or signing.

`pack` (`matrix:pack`) creates a local directory with `matrix-builder.json`.
`package` (`dist`) uses `matrix-release-builder.json`, requires signing, and
never publishes. It does not replace the private release coordinator: signed
release, notarization, provenance and update-feed publication remain private.
The private coordinator injects its own afterSign hook and calls its private
build driver against the assembled public tree. The public release config has
no missing private afterSign path. Both configs claim `atum://` for native login.

Both packaging commands target Apple silicon Macs running macOS Ventura 13.5
or later. Electron Builder writes `mac.minimumSystemVersion` to the app's
`LSMinimumSystemVersion`. Hermes PM uses the Node binary pinned in
[`pm/lock.json`](../../../pm/lock.json) for managed commands such as `npx`
when launching MCP servers. That binary requires 13.5. The separate Node
runtime in [`browser-runtime.json`](../browser-runtime.json) also runs Local
Brain. When changing either pin, check the `minos` of the verified Apple
silicon binary with `xcrun vtool -show-build <path-to-node>`.

Private driver source preflight requires these public files:

- `apps/desktop/package.json` and the root `package-lock.json`, with aligned versions;
- `apps/desktop/matrix-release-builder.json`, requiring signing and DMG + ZIP;
- `apps/desktop/scripts/stage-atum-app-window.mjs`;
- `apps/desktop/scripts/stage-atum-keys.mjs`;
- `apps/desktop/scripts/stage-atum-device-key.mjs`;
- `apps/desktop/scripts/stage-atum-disclaim-launcher.mjs`;
- `apps/desktop/scripts/matrix-after-pack.mjs` and its transitive helpers.

The public build entry is restored at `apps/desktop/scripts/build-matrix-candidate.mjs`.
The private coordinator also validates its source lock, overlay, native inputs,
release notes, disk floors, exact revision checks and signing inputs. Changing
this repository does not refresh that private lock or certify release eligibility.

## Sentry diagnostics and source maps

The Matrix renderer reports allowlisted bundle positions. When Chromium omits
the exception stack, an owned script position from the window error event can
still be reported. Window errors without an exception and non-Error promise
rejections have distinct diagnostic types. Error messages and rejection values
stay in the renderer.

The release coordinator uploads the exact `dist-matrix` JavaScript and maps
under `atum-matrix-desktop@<app version>+<full build-stamp commit>`. The client
leaves `dist` unset, and the upload has no `--dist` argument. Use
`--url-prefix app:///` so names such as `app:///matrix-main.mjs` and
`app:///assets/<chunk>.js` match the allowlisted event frames. A stackless
event has no coordinates to symbolicate.

For release verification, wait for Sentry to process the artifact bundle and
confirm a sanitized test event from the same build maps from a generated
coordinate to a source coordinate before promotion.

The dependency inventory is reproducible with:

```sh
node apps/desktop/scripts/legacy-dependency-closure.mjs matrix-closure.json
```

It starts at Matrix HTML/native entries and retained scripts, then conservatively
protects surviving presentation/type imports. The legacy `index.html` → `src/main.tsx`
renderer and its chat/session/DM-workspace trees were deleted in M-C6
(`docs/mc6-desktop-retire-dead-chat-trees-1210.md` at the repository root); the
remaining unreachable legacy renderer modules are listed there as follow-up. Test-only Matrix fixtures and the
recovery/update suites remain. Candidates are inventoried, never auto-deleted.
Legacy Electron E2E/performance/installer harnesses were removed with their
retired target; the existing Matrix playground proof scripts remain. Signed
install, upgrade, hardware recovery and installed-client HTTP route usage are
separate acceptance work, not inferred from this source closure.
