# Team Space company base computer · settings UI (23 December 2026)

REQ-TEAMSPACE-SIMPLE-BASE-01, slice S3, part 2. The section sits on the `atum.company-base-mac/1` controller, preload bridge and locked copy from part 1.

## Where it is

Company settings → AI, directly under the company bot and AI status. The AI tab is the one every member can open, so owners and admins get the controls and members get a read-only status. The code is `apps/desktop/src/matrix/team-space/company-base-mac-section.tsx`. All words come from `companyBaseMacCopy(locale)`.

## Behaviour

- **Not offered.** The section disappears on `capability_off`, `rollout_held`, HTTP 404 or HTTP 426. This also applies to a mutation or the refresh following a conflict. The wait is drawn only after 400 ms.
- **Ready means ready.** The green dot needs `ready`, `heartbeatFresh` and not `expired`. Anything else on an active Mac is amber, with the fallback explained.
- **Confirmation.** Switching from another Mac and turning off both ask first. The dialog pins the epoch it described. Turning on from off, or renewing an expired connection on this Mac, does not ask.
- **Refusals.** After a conflict, a change of standing or a lost answer, the section reads the state again and keeps the refusal beside it. It never resends a change by itself. A lost refresh keeps the last answer; a definite refusal drops it with its controls.
- **Switching.** The pane is keyed by account and company. Leaving it drops the open dialog and any request in flight.

## Known limits

- `resolveEnvironment` in `electron/matrix/main.ts` returns `null` until Work attaches the isolated company runtime. Set and switch stay disabled until the Mac has an active enrollment, a signer and a runtime for this company. The lookup must be read-only. A missing or failed lookup leaves status and clear available. Only set asks for signatures. Keep rollout held until Work attaches.
- The state is read on opening, after an action and on Refresh status. It does not poll.

## Verification

`company-base-mac-section.test.tsx` covers the states, dialogs, every refusal code, conflicts, late answers and Vietnamese. `company-workspace.test.tsx` covers the placement and the hidden case. The section was also rendered against the real stylesheet in light, dark and Vietnamese with fixture data. It has not been run against a live server.

The S3 review checked a Desktop request with generated test keys against the Platform protocol and signature verifiers at `cefa1ad4d3b5`. The signed payload uses Platform's `bodyDigest` field. The controller tests cover unavailable environments and confirm that status and clear request neither signature. The changed paths do not intersect the private overlay lock. Four existing type import errors in the shared bridge were corrected for the changed-file ESLint check.
