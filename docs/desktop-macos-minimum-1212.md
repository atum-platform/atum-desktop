# Atum Desktop requires macOS Ventura 13.5 on Apple silicon

On 2026-12-12 the owner approved raising the packaged app minimum from 13.0
to 13.5. Both `pack` and `package` now declare that minimum. This leaves
the runtime pins and optional helpers' deployment targets unchanged.

The app carries the Hermes PM lock. For bare `node`, `npm` and `npx` MCP
commands, `tools/mcp_tool_config.py` resolves the PM-managed tools, which
use PM's own Node. The separately bundled browser Node also runs Local Brain.
Checking only that executable misses the higher PM requirement.

## Local evidence

Each Darwin arm64 archive matched its lock's SHA-256. The browser executables
also matched their executable digests. `xcrun vtool -show-build` on each
extracted `bin/node` reported these `LC_BUILD_VERSION` values.

| Source | Node | macOS `minos` |
| --- | --- | --- |
| `pm/lock.json` at `8de032fe` and #351 | 26.12.1 | 13.5 |
| `apps/desktop/browser-runtime.json` at `8de032fe` | 22.22.0 | 11.0 |
| Browser runtime proposed in #351 at `b77b47fd` | 22.23.5 | 11.0 |

The new Vitest cases failed with 13.0 and passed with 13.5. They check the
workspace commands and aliases and run Electron Builder's plist merge for
each config. Seven focused suites passed (79 tests), plus four branding tests.

Before rollout, verify `LSMinimumSystemVersion` in the signed ZIP and DMG
apps, check update eligibility for Macs on 13.0 through 13.4, and align the
download requirements and release notes. No artifacts were built or published
in this source check.
