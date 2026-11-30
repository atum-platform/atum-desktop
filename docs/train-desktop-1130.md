# November 30 desktop test train

Base is desktop main at `690a6fbddc`. Each requested branch is folded into the train in order with its own merge commit. This is a local assembly for the next test build.

- Assistant history (`cd60556e`). The selected assistant room backfills a hidden timeline through the existing scrollback path. The merge preserves pending outbound messages in the snapshot projection and excludes them during history focus, as on main.
- Roster place icon (`fb6f474a`). The location icon appears in the bottom-right metadata slot of assistant rows across chat and Work.
- Discover option A (`9b232bde`). Discover uses catalog rows and app detail sheets.
- Approval routing (`22afffb2`). The Work host retains its existing Settings navigation and tests alongside exact thread/run approval routing and its test. Both routes use the signed-in owner view check.
- Work attachments (`e03517fa`). The desktop Work question bridge carries supported attachment metadata and the connector handles it.
- MCP admin (`2f1be158`). Settings includes assistant-level MCP administration and the desktop and Hermes bridge paths for it.
