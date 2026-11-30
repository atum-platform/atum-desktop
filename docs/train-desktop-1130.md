# November 30 desktop test train

Base is desktop main at `690a6fbddc`. Each requested branch is folded into the train in order with its own merge commit. This is a local assembly for the next test build.

- Assistant history (`cd60556e`). The selected assistant room backfills a hidden timeline through the existing scrollback path. The merge preserves pending outbound messages in the snapshot projection and excludes them during history focus, as on main.
- Roster place icon (`fb6f474a`). The location icon appears in the bottom-right metadata slot of assistant rows across chat and Work.
- Discover option A (`9b232bde`). Discover uses catalog rows and app detail sheets.
- Approval routing (`22afffb2`). The Work host retains its existing Settings navigation and tests alongside exact thread/run approval routing and its test. Both routes use the signed-in owner view check.
- Work attachments (`e03517fa`). The desktop Work question bridge carries supported attachment metadata and the connector handles it.
- MCP admin (`2f1be158`). Settings includes assistant-level MCP administration and the desktop and Hermes bridge paths for it.

## Verification

| Check | Result |
| --- | --- |
| Matrix conversations and timeline history | 113 passed. After selecting an assistant room, an empty, state-only, or cleared working-line tail with a backward cursor restores the transcript and preview through the existing Matrix SDK scrollback. The new-room case stops at creation. |
| Roster rows and place icon | 102 passed. |
| Discover catalog, app list and Store | 151 passed. |
| Work approvals and attachments | 100 passed across the renderer, surface, host, and connector. |
| MCP settings and desktop bridge | 41 passed. |
| Hermes MCP endpoint | 9 passed against isolated profile homes. |
| Matrix app integration | Import blocked by the absent `@audio/encode-opus` dependency in the shared tree. |
| Desktop TypeScript | Client boundary and consumer-browser project passed. Renderer and Electron projects are blocked by missing shared dependencies `@audio/encode-opus`, `effect`, and `@effect/platform-node`. |

The shared dependency tree predates this checkout's lockfile. The train keeps
the six branches because the missing imports are already present on main and
the focused suites for the incoming changes passed. The Work approvals route
needs a guest with the exact approval command. Attachment handoff needs the
matching Work and App implementations. Remote MCP administration needs the
Shell and host routes and an assistant image with the new per-tool endpoint.
