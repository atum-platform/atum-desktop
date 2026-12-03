# Native OpenCode Go on first run

When the built-in OpenCode instance is signed in and advertises Go models, Work reports those model IDs for this Mac. Custom models and other OpenCode catalogs are excluded. Automatic selection uses the existing paid-plan order and selects a matching stable DeepSeek Flash model through the Mac when the earlier plans are unavailable. The primary assistant's selection is written before the other assistants' selections. An existing manual choice or revoked consent is respected.

The Mac relay uses foreground consent. A cloud-only Go connection still uses its existing account-wide model choice. The native provider login stays on the Mac.

Run the desktop typecheck and the focused suites from the workspace root:

```sh
npm run typecheck --workspace apps/desktop
cd apps/desktop
../../node_modules/.bin/vitest run electron/work/surface shared/first-run-pick.test.ts src/app/connections/first-run-store.test.ts
```

Typecheck passed and the focused suites passed 118 tests. The runtime must support the negotiated fourth relay plan before a remote assistant can use it.

The first-run suite also checks that a native Go receipt arriving after an account switch cannot select the model or change consent for the new owner. All 15 cases in the first-run store suite passed.

The onboarding base pinned the development dependency tar at 7.5.21. This branch includes the repository's existing 8.0.2 packaging fix. OSV Scanner v2.3.8 reported no issues scanning uv.lock and package-lock.json. ESLint passed on the changed renderer and Electron files after correcting import order. All 119 focused tests passed.

Native Go header negotiation is scoped to subscription, consent, selection, eligibility and sync requests. Retiring a Mac uses its existing publication-clear request. The sign-out test failed on the previous revision because that request carried the new header. After scoping the header, the sign-out and relay suites passed 42 tests, including a positive header assertion on selection reads.
