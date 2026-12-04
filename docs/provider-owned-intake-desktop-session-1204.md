# Desktop provider-owned intake for #1012

Desktop base `9544dca566d1b70ec1f0fecc8fc4742f080773cd`. Platform contract
`4f8b33eccfac9d817899e5075cfe7b669a9dcc3b` at `spec/app-intake-direct/v1`.
The patch includes an exact copy of the synthetic exchange fixtures.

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

Public-source review identified synthetic numeric UUID suffixes in two tests and
the byte-identical platform fixture. Their exact blobs are recorded in the
repository's public boundary inventory. The secret scan remains required.
