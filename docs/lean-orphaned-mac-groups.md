# Retired Mac group code, 2 January 2027

The desktop no longer calls its original local group router. Remove
`groups/floor`, `groups/chain`, `groups/correction` and
`room-participation/relevance`, plus their exclusive tests and proof.
The hiring descriptor proof, group leases, policy reads, budget,
recent-message handling and the shared participation API remain in use.

Search for `prepareGroupFloor`, `prepareGroupChain`, `GroupRoomQueue`,
`selectGroupRoutingAgents` and the four paths in production sources,
tests, scripts and workflows. No remaining callers were found. Run the
focused suite from `apps/desktop` with `ATUM_SYNC_PYTHON` pointing to
Python 3.14.

```sh
node ../../node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 \
  electron/matrix/desktop-proofs.test.ts electron/matrix/groups/ \
  electron/matrix/invocation.test.ts electron/matrix/local-authority.test.ts \
  shared/room-participation/ src/matrix/group-chain-publish.test.ts \
  src/matrix/group-settled.test.ts src/matrix/room-policy.test.ts
```

This suite passed 260 tests. Together with the runtime checks, including
the opt-in archive probe, 320 passed.
