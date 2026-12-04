# Desktop provider-owned intake for #1012

Desktop base `9544dca566d1b70ec1f0fecc8fc4742f080773cd`. Platform contract
`4f8b33eccfac9d817899e5075cfe7b669a9dcc3b` at `spec/app-intake-direct/v1`.
Desktop test vectors use independent synthetic UUIDs. The contract comparison
maps each fixture ID by role before comparing the full parsed JSON.

## Behavior

- The authenticated catalog selects native setup. The existing setup card reads
  the current setup state, shows the disclosure before explicit acceptance, and
  uses the existing Connect and confirm flow. A ready form has a Continue action.
  A completed provider profile opens the canonical chat without prompting for
  answers.
- Electron main checks the current account, app version, consent, initiation
  and authenticated manifest before issuing an authority. It sends only the
  scoped bearer to the exact registered HTTPS provider origin and fixed intake
  path. It refuses redirects and excludes the Atum API hostname.
- The native intake dialog renders provider labels, options and required flags.
  Schema changes and relinks discard stale answers and require another explicit
  submission. The renderer receives field metadata and a draft identifier.
- Each attempt reads provider status using the current grant. The provider can
  reconcile a save after an ambiguous response or grant expiry. Atum receives
  only intake metadata and the receipt. On `room_pending`, Desktop uses the
  existing canonical Start flow with an independent UUID, then redeems the
  same receipt. The existing encrypted store retains that UUID for the intake
  session across ambiguous results and room binding continuation. A terminal
  Start refusal clears it so a later user retry gets a fresh UUID. Desktop
  refuses an unverifiable room.
- Apps without a declaration retain their existing path. Before each legacy
  write Desktop checks the current authenticated catalog for the draft's version
  and an absent direct profile. The renderer discards drafts on catalog version,
  profile, account and room changes. A catalog refresh that observes a
  completed link preserves settled setup, and unlinking rechecks setup.

## Verification and integration

- The four focused native suites passed 372 tests using synthetic traffic.
  Coverage includes the pinned Moon and alternate schemas, separation of
  credentials, the independent Start UUID, receipt replay and stale legacy
  drafts with zero answer dispatches. The preload suite passed 34 tests again
  after binding the intake request to the displayed account and device.
- Electron and renderer type checking passed during implementation. The 55
  setup-card tests, 12 dialog tests and 17 form-rule tests passed. All seven
  selected MatrixApp roster scenarios passed after the catalog refresh fix,
  including the novel provider, Andy and Skinexa.
- Release integration still needs installed-client acceptance with the deployed
  platform and provider endpoints, including the canonical room verifier.
  The coordinator owns registration rollout.

## Review fixes

- An intake dialog starts an Electron lifetime scoped to its authenticated
  window, app, and room. Closing or navigating away cancels that lifetime.
  Main rechecks the lifetime and room before sending answers, including after
  the provider status read or the legacy catalog refresh.
- The ready status projects a key derived from the platform's link initiation.
  A changed key clears the completed setup state and composer readiness. The
  visible chat rechecks on focus and periodically so it can observe relinking
  even when the catalog still says linked.
- Canonical Start keeps the same request ID after a candidate refusal and
  continues without offering that candidate. The attempt retains the refusal
  across an ambiguous recovery. The SDK verifies the returned room even if it
  is already selected.
- The fixture comparison builds its one-to-one map from these paths in both
  documents: `authority_request.app_version_id`, `authority_request.initiation_id`,
  `authority_response.binding.session_id`, `provider_verification.installation_id`,
  `alternate_form.binding.app_version_id`, `alternate_form.binding.session_id`,
  `room_pending_recovery.first_start.requestId`, and
  `room_pending_recovery.new_start.requestId`. It substitutes those values
  throughout the parsed platform fixture and compares the result with the
  parsed Desktop fixture. All other values and repeated references match.
  The roster tests for Andy and Skinexa also use synthetic identities.

The local fix builds on assembled commit `3c25ddb7`. The assembled commit
remains in the local branch's ancestry. The trusted base guard checks a fresh
commit of the corrected tree over the publication base, matching the
coordinator's assembly procedure.

### Review verification

- The focused Electron transport and catalog suites passed 378 tests. The
  final filtered renderer run passed 143 tests across four files. Coverage
  includes cancellation with zero answer POSTs, two ready links in one room,
  completion interrupted by a relink during refresh, and canonical recovery
  after a rejected candidate.
- Electron, renderer and consumer-browser type checks and the client boundary
  check passed. The parsed fixture comparison passed after mapping all eight
  UUIDs. The policy file matches the base version.
- The trusted checker from the publication base, using Gitleaks 8.30.1, passed
  the corrected tree on a single fresh commit over that base. The coordinator
  owns publication of that tree and installed-client acceptance.

## Follow-up review on 90e84a48

- Canonical Start saves the exact rejected room IDs and the newly created room
  with the request UUID for the active intake session. The SDK result is
  journaled before the binding request. A reopened attempt offers that same
  room after ambiguous binding replies. A new binding replaces the journal,
  and terminal unavailability releases it for a fresh Start attempt.
- Direct intake confirms completion against the authoritative ready link and
  the latest status read, including when the catalog already looks ready or
  setup has previously refreshed. An outstanding status read keeps the
  composer gated until it confirms the same link. Legacy intake retains its
  catalog and refresh behavior.

### Follow-up verification

- All 379 focused native tests passed, including replay of the same room after
  repeated binding failures and a fresh attempt after a binding change.
- Electron, renderer and consumer-browser type checks, the client boundary
  check and focused lint passed. Direct execution of the completion callbacks
  passed with a superseding read pending and with a current confirmation.
- All 59 setup-card tests and seven selected MatrixApp roster scenarios
  passed. The completion regressions observe every composer readiness change
  while a newer read is pending in both the catalog-ready and refresh paths.
- The trusted checker from the publication base validates the corrected tree
  with the assembled commit as its parent. The policy matches the base file.
