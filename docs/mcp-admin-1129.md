# MCP servers for a cloud assistant (November 29)

**Ask.** Owner, 11-29: "is Work mode on par with Hermes in what it needs to do?" The parity audit ranked MCP
administration P1 gap #3. The fix it named: graft the stock catalog, install, probe, logs and per-tool filters into
assistant-scoped Desktop Settings, and link to it from Work. This branch starts from the Settings revamp train
(`train/desktop-1129c`, slices 1–4).

## What a person sees

- **Settings › Advanced.** When the chosen assistant's Hermes runs on its cloud computer (`runtime: 'hermes'`), an
  **MCP servers** row appears under For developers. It opens that assistant's MCP page in place, with one row back to
  Advanced. The page is the existing Matrix MCP page (`src/matrix-pages/mcp-settings.tsx`) with a cloud client:
  - its servers, each with Test, Remove and an on/off switch;
  - the Nous-approved catalog, with install (and declared keys);
  - adding a custom stdio server, or an HTTP server with no auth or a bearer token;
  - a probe line: tool/prompt/resource counts or Hermes' own redacted failure line, plus the server's last stderr line
    (hover shows the last six);
  - one switch per discovered tool (`tools.include` / `tools.exclude`, the `hermes mcp configure` semantics). Switching
    a tool keeps the probe list open.
- One line says changes apply after a reload (`/reload-mcp` in the assistant's chat), the same rule stock Hermes has.
  The cloud page has no Reload or browser sign-in buttons, and adding a server offers no OAuth choice.
- **Settings › Work** gets one **MCP servers** row ("Outside tools <assistant> can use in Work."). It opens the same
  page for the primary cloud assistant. `requestAssistantMcpSettings(principal?)` in `settings-requests.ts` is the
  entry any screen can use.

## How it works

Nothing new stores MCP config: every action is Hermes' own handler in the assistant's home.

- Hermes core, public first: `PUT /api/mcp/servers/{name}/tools` (`hermes_cli/web_routers/mcp.py`,
  `toggle_tool_filter`).
  - It switches one discovered tool. An include list stays an include list. Otherwise literal excludes are added or
    dropped. Globs are kept, and a tool a glob decides answers 409.
  - The probe answer now marks each tool `enabled`, using the same predicate discovery uses (`_make_tool_filter`).
- Main (`electron/matrix/agent-mcp.ts`). The window sends a principal and one closed request
  (`snapshot | test | remove | enabled | tool | install | add`). Main checks the principal is one of the owner's
  hosted assistants. It turns the request into a closed `mcp_admin` command and posts it on the existing owner route,
  Shell `/api/host/agent-control`, the same route the Routines panel uses.
  - It maps the answer to the page's existing `MatrixMcpSnapshot` / `MatrixMcpResult` shapes, reusing the Mac page's
    validators and row parsers from `pages-mcp.ts`.
  - It allows one configuration change per assistant at a time; reads and probes never queue behind it.
  - Its diagnostics carry only the operation and an error code.
- The Shell and the G14 host (atum-platform and atum-app, their own logs) run the agent's Hermes MCP handlers in its
  container, in its own home.

## Decisions

- **The cloud route, not the Mac page transport.** Every assistant lives in the cloud. The Mac page drives a Hermes on
  this Mac and is absent for cloud assistants (`workplaceDeveloperPages`). The host agent-control route is the existing
  owner path into the agent's own Hermes.
- **Errors and log lines show on the Settings path only.** The Mac page deliberately drops probe errors and tool names,
  because its renderer is the stricter-trust pages surface; that dormant path is unchanged. The Settings window is the
  main window, and Hermes redacts both values before they leave the container (`redact_mcp_probe_text`).
- **No confirmation dialogs.** Stock Hermes removes and toggles without one, these are the owner's own reversible
  choices, and the owner's rule is default automatic.
- **OAuth sign-in for a cloud assistant is deferred.** Hermes' flow needs a live callback worker in the container.
  Installing an OAuth catalog entry writes its config, and Test says sign-in is needed.

## Verification

- `npx vitest run electron/matrix/agent-mcp.test.ts src/matrix/assistant-mcp-settings.test.tsx
  src/matrix/settings-slice3.test.tsx` (behaviour). The wider touched set (Settings revamp, slices 2–3, index,
  matrix-pages, design contract, routines, i18n) passed: 1135 tests in 32 files.
- `npm run typecheck` in `apps/desktop`. eslint on the changed files: no new errors.
- `scripts/run_tests.sh tests/hermes_cli/test_web_server_mcp_matrix.py tests/hermes_cli/test_mcp_config.py
  tests/hermes_cli/test_mcp_catalog.py tests/hermes_cli/test_web_server.py`: 318 passed.
- Screenshots: playground `?mcp=1` (`src/matrix/playground/mcp-fixtures.ts`), light and dark.
  - The dev playground still needs a local `node:net` alias, as in the Discover note.

## Release order

G14 host controller and source (atum-app), then Shell (atum-platform), then this Desktop. Then re-pin the agent image
to the public commit that has the per-tool route. Until the image moves, a tool switch answers "did not change".
