# Team Space › Work, Desktop D1-pane (REQ-SPACE-WORK-SPLIT-01 Phase 2)

Date: 2026-12-14 · Desktop renderer only, on top of D1-host (`baca2e9e`). No main-process, preload, IPC or
Platform change. Rollout stays **off**: `ATUM_COMPANY_WORK_ENABLED` unset makes D1-host report every capability
false and no custody, and Team Space then renders exactly as Phase 1.

## What shipped

| Area | Files | Notes |
|---|---|---|
| Locked copy | `apps/desktop/src/matrix/company-work-copy.ts`, `__fixtures__/company-work-copy-lock-v1.json` | All 279 keys × 5 locales (1,395 strings) from `copy-space-work-split-phase2-v1-20261214`, generated from the lock table rather than typed by hand. Positional `%1$@` / `%1$lld` tokens are filled by `formatCompanyWorkCopy` and the typed `companyWorkFormat` helpers. The lock includes no Allow once or Answer string. |
| Work tab | `company-space-store.ts`, `company-marketplace-store.ts`, `company-space-tabs.tsx`, `company-workspace.tsx` | `CompanySpaceTab` gains `work`. The tab is listed only while `companyWorkTabVisible` holds, and a remembered Work page with no tab opens Chat. |
| Host state | `company-work/store.ts` | Calls `window.atumMatrix.companyWork.hostStatus(companyId)` for each `companySpaceScope`. When this Mac holds that company's custody it also calls the rollout-exempt `cleanupStatus`, then follows `onHostChanged`. With no bridge, a failed read or a non-company id, nothing is stored. |
| Host panel (this Mac) | `company-work/host-panel.tsx` | Covers all ten host modes. Release (`sealHost('release')`), Finish erase (`executeCleanup`, including the superseded notice) and the Personal floor re-accept are live. The re-accept calls `drainPersonalFloor` and then `acceptPersonalFloor` only when the drain completed. The Personal Work locked notice shows while designated. The Designate and Resume dialogs show the custody terms and require the person to tick the attestation, but render only when a designation target exists. |
| Teammate pane | `company-work/teammate-pane.tsx`, `request-card.tsx`, `diff-view.tsx`, `teammate.ts` | Host card (all nine states plus the custody disclosure), thread list with seven states, thread detail with eight states, turn diff capped at 1 MiB, Reply (queue position, text kept on every refusal), Stop with confirmation (run-changed handled), and the request card. The card shows Deny with or without evidence and the Review on host disclosure. It never renders a remote Allow once or Answer control. Attribution: a `null` ref shows Former member; a failed roster read shows Unknown member. |
| Boundary | `apps/desktop/scripts/check-client-boundary.mjs` | `isPersonalWorkSurfaceFile` adds `src/matrix/work-*`, `src/matrix/workbench*`, `src/store/workbench-*`, `shared/matrix-work*` and `shared/work-*` to the existing Personal Work set. Imports are refused in both directions between those files and Company Work (`src/matrix/company-work/**`, `company-work-copy.ts`, `shared/company-work/**`, `electron/work/company/**`). A probe import in each direction was rejected. |

## When the Work tab appears (`company-work/model.ts`)

1. This Mac holds or is erasing **this** company's workspace (custody or active designation). This is rollout-exempt.
2. Personal Work still owes the drain or fresh acceptance after an erase, and the host reports `erased` or the company is entitled.
3. The company is entitled and either a teammate source is wired, or an owner or admin has a designation target.

## Phase 2 `D1-teammate` Bridge (wired, strictly default OFF / `BUILT-NOT-LIVE`)

Both `D1-pane` runtime gaps are now wired end-to-end across main process, preload, and renderer while preserving 100% default-OFF Phase 1 invisibility:

| Area | Files | Notes |
|---|---|---|
| Wire schemas & IPC | `apps/desktop/shared/company-work/protocol.ts`, `apps/desktop/shared/company-work/ipc.ts` | Mirrors frozen `spec/company-work/v1` Platform teammate & Door wire schemas (`summary`, `assertion`, `tickets`, `threads`, `thread_detail`, `diff`, `reply`, `deny`, `stop`) and strict IPC request parsers. Binding Gate `G-ACP` (`HOLD AllowOnce`): `allowOnce` and `answer` do not exist on the bridge or IPC and fail closed (`403 kind_not_enabled`). |
| Teammate client | `apps/desktop/electron/work/company/teammate-client.ts`, `apps/desktop/electron/work/company/ipc.ts` | Checks `ATUM_COMPANY_WORK_ENABLED` and `Atum-Company-Work: 1` capability before any network call (`capability_off` when off). Mints short-lived signed read assertions (`MintRequest`), queries Door `/atum/company/v1/*`, enforces the 1 MiB diff cap (`body_too_large`), issues signed `Reply` / `Deny` / `Stop` tickets with `clientRequestId` idempotency, maps all Platform/Door/network refusals to `CompanyWorkTeammateErrorCode`, and falls back to `{ names: null }` (`Unknown member`) on roster lookup errors. |
| Designation target | `apps/desktop/electron/work/company/designation-target.ts` | Main-process resolver returning `{ workProjectId, workspaceDigest, rootDigest }` from verified custody/pending sync context (for resume) or eligible local Work SQLite projects (for first designation) without importing Personal Work modules or exposing raw paths. Returns `null` when rollout is off, Mac is unenrolled, custody conflicts, or no local project exists. |
| Preload & workspace | `apps/desktop/electron/matrix/ui-preload.ts`, `apps/desktop/electron/matrix/main-work.ts`, `apps/desktop/electron/matrix/main.ts`, `apps/desktop/src/matrix/company-work/bridge-source.ts`, `apps/desktop/src/matrix/company-workspace.tsx` | Exposes `window.atumMatrix.companyWork.teammate` and `window.atumMatrix.companyWork.designationTarget`, wraps IPC results into `CompanyWorkTeammateError` / `CompanyWorkTeammateSource` + `CompanyWorkDesignationTargetResolver`, and passes them to `CompanyWorkPane` ONLY when `snapshot.capability.entitled` holds. |

## D1-pane and D1-teammate review fixes (2026-12-14)

- The main process scopes assertions, viewer references and action timestamps to the current account, generation and enrollment. Reset aborts outstanding HTTP calls and discards late results, including bearer retries. Switching Team Space scopes remounts the pane and drops the prior host snapshot.
- Reply, Deny and Stop reuse the logical request ID after a lost response. The main process preserves the original signing timestamps and compares the action digest during the ticket lifetime. Retry state is in memory. The Platform ledger remains authoritative.
- Door reads check thread, designation and home against the requested binding. List cursors stay within the same view. History pages carry only the view, items and older cursor, so the client pairs them with a matching thread detail. A mismatched mutation receipt cannot show success. Both the raw diff response and the decoded UTF-8 text must fit 1 MiB.
- A first designation requires a real directory and an unambiguous project. A missing configured project never falls back to another root. After a confirmed erase the host refreshes the exempt Personal floor. Re-accept always runs the drain and checks its returned state before requesting enrollment.
- Local verification covers delayed account changes, replayed actions, a chunked oversized response, pagination, conflicting targets, pending approvals and re-acceptance. Both directions of the boundary check rejected temporary alias imports. The frozen pack matched its SHA-256 pin and 98 applicable fixtures agreed with the Desktop schemas. All 1,395 copy values matched the external lock. Live rollout remains gated separately.

## Remaining scope (`BUILT-NOT-LIVE`)

- **Rollout remains strictly default OFF** (`ATUM_COMPANY_WORK_ENABLED` unset or missing `Atum-Company-Work: 1` capability keeps Team Space 100% identical to Phase 1 with zero teammate calls) until Platform `P2`, `Work 0.1.43`, and live E2E proof land.
- **Platform admin controls are not drawn.** Turning Company Work on or off, authorizing an erase, declaring a host lost,
  spend, and member authority have locked copy (sections 6 and 2C) but no IPC. No button is rendered for them.

## Verification (on the commit)

See the commit message for the command table. In brief:

- New Vitest suites: `company-work-copy.test.ts`, `company-work/{model,host-panel,teammate-pane,team-space-work}.test.*`.
- Phase 1 regression: `src/matrix/team-space/**`, `app.test.tsx`, `company-workspace*.test.tsx`,
  `company-marketplace.test.tsx`, `workplace.test.tsx`, `team-space-sidebar.test.tsx`.
- `npm run typecheck` (with the extended `check:boundary`), `eslint --quiet` on touched files, `public_guard.py`.
