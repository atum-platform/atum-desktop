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

In production today only 1 and 2 can hold. This is intentional; see the gaps below.

## Known gaps (owner-visible; BUILT-NOT-LIVE)

- **No teammate bridge yet.** D1-host exposes only host-side IPC. Thread reads, the signed read assertion, Door
  calls and the signed Reply, Deny and Stop actions have no main-process path. The pane is written against
  `CompanyWorkTeammateSource`, whose shapes mirror the frozen Door and summary schemas. The workspace passes no
  source, so members see no Work tab. The next wave needs a `companyWork.teammate` bridge implementing that
  interface, then passes it in `company-workspace.tsx`.
- **No designation target yet.** `designateHost` and `resumeHost` need `workProjectId`, `workspaceDigest` and
  `rootDigest` from this Mac's Work project. No IPC supplies them, and the renderer cannot import Personal Work
  to compute them. Designate and Resume are therefore hidden until a host IPC resolves
  `CompanyWorkDesignationTargetResolver`.
- **Platform admin controls are not drawn.** Turning Company Work on or off, authorizing an erase, declaring a host lost,
  spend, and member authority have locked copy (sections 6 and 2C) but no IPC. No button is rendered for them.

## Verification (on the commit)

See the commit message for the command table. In brief:

- New Vitest suites: `company-work-copy.test.ts`, `company-work/{model,host-panel,teammate-pane,team-space-work}.test.*`.
- Phase 1 regression: `src/matrix/team-space/**`, `app.test.tsx`, `company-workspace*.test.tsx`,
  `company-marketplace.test.tsx`, `workplace.test.tsx`, `team-space-sidebar.test.tsx`.
- `npm run typecheck` (with the extended `check:boundary`), `eslint --quiet` on touched files, `public_guard.py`.
