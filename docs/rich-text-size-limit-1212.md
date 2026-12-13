# Matrix message projection without renderer parser imports

The headless message projection and rich text renderer both enforce a
65,536-byte UTF-8 limit on person HTML. They now use the same predicate
in src/matrix/rich-text/limits.ts. The renderer continues exporting the
constant and retains its independent bot limits. No wire or UI change.

The projection previously imported the renderer for a constant. A local
Node 22 ESM bundle with esbuild packages external retained remark-math,
remark-parse, unified and unist-util-visit-parents in both message and
engine-child. After this change the two graphs use limits.ts and omit the
renderer. A separate local source graph check across all 15 controller
entries at Platform 6e931bc7d found no external imports of those packages.
The check combined local public sources and the required private source
files in a disposable directory. It did not assemble or publish a release.

From apps/desktop, the message and rich-text suites passed 187 tests,
including UTF-8 boundary cases. npm run typecheck passed with the client
boundary check. ESLint on the three files reported warnings only.

The next Platform pin must verify the assembled controller and pruned
dependency tree before retiring the four temporary direct dependencies.
This change leaves the current private pin and lockfile untouched.
