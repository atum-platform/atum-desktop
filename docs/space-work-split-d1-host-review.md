# Company Work desktop host review

Reviewed the D1 host change at `125f2113` against Company Work v1 and Work Route v1.8. Keep rollout off pending the integration work below.

## Changes in this checkpoint

- Desktop sends the native nested managed policy, verified launch fields and company connector settings. The supervisor selects only the managed provider in company mode. The proxy accepts the session header emitted by that provider.
- The connector translates the Work start gate request to a platform run reservation. Only the reservation decision and generation go back to Work. The host must supply the authorized task limit. Overlapping refreshes share a grant, and queued opens expire on seal.
- Accepted custody is recorded before link acquisition. Failed starts can remove only an empty, unconfirmed directory. Account changes retire the company runtime, and late sync results cannot reopen a sealed home. Cleanup checks the local binding, claimant and acknowledged transition before discharging custody.
- Startup reads the Personal acceptance floor independently of company rollout and retries interrupted cleanup. A negotiated refusal stops Personal Work and refreshes the floor. The recovery controller requires a successful enrollment callback before marking the grant current.

## Integration blockers

1. Follow the production call to `createMatrixWork` in `electron/matrix/main.ts`. With the local flag enabled, a host status request still has no capability supplier. With a capability fixture alone, designation stops at `company_work_environment_unavailable`. The production composition needs the verified unmounted child, environment identity and countersignature, company link lease, gateway and task limit, and erasure handler. Neither the company start configuration nor the binding attachment has a production caller. A restarted runtime has just the lock and cannot reconstruct the signed sync context. Test first designation, restart, suspension and reactivation with a real child, including replay after an uncertain designation response.
2. Supply floor 8 with a pending cutoff at epoch 7 on startup. The status reports a required drain and Personal Work remains closed. Only tests supply the actual drain, epoch advance and enrollment callbacks. Wire the real route journal and owner acceptance flow, then prove cutoff acknowledgement, settlements and closes precede fresh enrollment. A metadata repair cannot substitute for this sequence.
3. Connect ticket settlement and terminal run closure to Work lifecycle events. The reservation response alone does not establish that a run has finished. Verify settlement and charge behavior with the platform before enabling company inference.

## Local evidence

The desktop byte builders matched all 21 frozen vectors across 11 domains, including the six host operations. The focused host and main suites, Electron typecheck, client boundary and changed-file lint passed before commit. The packaged sidecar suite exercises the existing Work runtime. It does not exercise a production company host.

## Integration blocker resolution appendix

The Desktop composition below keeps rollout default OFF via `ATUM_COMPANY_WORK_ENABLED` + `Atum-Company-Work: 1`, `allowOnce: false`, and refuses `AllowOnce`/`Answer` with `403 kind_not_enabled`. The production child dependency remains open as described in Round 2.

1. **Production `createMatrixWork` composition & restart recovery:**
   - **Production wiring:**
     - `apps/desktop/electron/matrix/main.ts` wires `companyWorkFetchCapabilities` (`GET ${domain.resource}/company-capabilities` with header `Atum-Company-Work: 1` via `fetchCompanyWorkCapabilities`, fail-closed OFF on missing/unknown/undecodable/`allowOnce: true`), `companyWorkGatewayOrigin` (`config.managedModel?.gateway`), `companyWorkRunCeilingMicroProtons` (`readCompanyWorkRunCeilingMicroProtons`), `companyWorkSystemPolicy` (`readCompanyWorkSystemPolicy`), and `companyWorkLaunchRuntime: startCompanyWorkRuntime` into `createMatrixWork(...)`.
     - `apps/desktop/electron/matrix/main-work.ts` and `apps/desktop/electron/work/company/host-runtime.ts` wire real unmounted pre-designation verification (`mountDoor: false`), mounted child launch (`startCompanyWorkRuntime` in `apps/desktop/electron/work/sidecar/process.ts`), `WorkHost.attachCompanyBinding` / `stopCompanyBinding`, loopback identity/countersign/erasure (`apps/desktop/electron/work/company/local-child.ts`), and company link lease via `WorkManagedLinkOwner` consumer `'company'` (`apps/desktop/electron/work/sidecar/managed-link.ts`).
     - `apps/desktop/electron/work/company/custody.ts` persists and cryptographically verifies the signed local sync context (`~/.atum/cw/sync-context.json`, P-256 device-signed and cross-checked against `custody.json`) and pending designation journal (`~/.atum/cw/pending-designate.json`) for restart recovery and idempotent replay after uncertain designation responses.
   - **Test proof:** `apps/desktop/electron/matrix/company-work-production.integration.test.ts` (Blocker 1 + `main.ts` composition check) exercises real OS child processes via `supervisor.py` across capability fail-closed, uncertain 503 designation replay, first designation, member erasure, tampered sync-context fail-closed, restart recovery, suspension, reactivation, and confirmed erasure.

2. **Production Personal acceptance floor recovery callbacks:**
   - **Production wiring:**
     - `apps/desktop/electron/work/company/personal-floor.ts` implements `PersonalRouteJournal` and `createProductionPersonalFloorHooks` wired directly in `apps/desktop/electron/matrix/main-work.ts` (and exposed via rollout-exempt `drainPersonalFloor` / `acceptPersonalFloor` IPC handlers in `apps/desktop/shared/company-work/ipc.ts` and `apps/desktop/electron/matrix/ui-preload.ts`).
     - Drain strictly executes `work_sync_pull` -> `work_sync_ack` (`cutoff_ack`) -> `work_mac_settlements` -> `work_mac_event` (`agent_closed` + `route_closed`) at the old epoch BEFORE advancing local route epoch (`PersonalRouteJournal` + `WorkPlanFacts.setRouteEpoch`) and before fresh owner acceptance (`work_enroll` with `workGrant`).
     - `apps/desktop/electron/work/surface/plan-facts.ts` refuses to fall back to metadata-only `work_enroll` repair on `409 fresh_acceptance_required`.
   - **Test proof:** `apps/desktop/electron/matrix/company-work-production.integration.test.ts` (Blocker 2) proves floor 8 with pending cutoff at epoch 7 on startup AND negotiated `409 fresh_acceptance_required` refusal during active Personal Work keep Personal Work closed until cutoff acknowledgement -> settlements & closes -> fresh enrollment complete in strict order, and proves metadata-only repair cannot substitute.

3. **Production ticket settlement & terminal run closure wiring:**
   - **Production wiring:**
     - `apps/desktop/electron/work/company/connector.ts` adds `CompanyWorkTicketSettlementManager`, idempotent per-reservation `CompanyWorkRunGrantManager.closeRun` / `closeRunByRunId`, and `/company-ticket-settle` + `/company-run-close` endpoints on `CompanyConnectorHttp`.
     - `apps/desktop/electron/work/company/host-runtime.ts` watches `<companyServerHome>/userdata/statev2.sqlite` (`orchestration_v2_projection_runs` via `readCompanyRunStatuses`) while runs are active, settles tickets and closes reservations on terminal status (`completed`/`stopped`/`failed`), and hooks `CompanyWorkRuntimeHandle.unexpectedExit` plus host seal/shutdown to close active reservations and settle unsettled tickets idempotently.
   - **Test proof:** `apps/desktop/electron/matrix/company-work-production.integration.test.ts` (Blocker 3) proves idempotent `company_work_ticket_settle` and `company_work_run_close` across normal completion, failure, stop/cancellation, and unexpected child crash/exit, while `apps/desktop/shared/company-work/protocol.test.ts` verifies all 21 frozen signing vectors across 11 domains.

## Round 2 review of 9aa8a3bd

- Pending designation excludes Personal Work through failed probes and replay. The signed context and custody lock must be durable before removing the pending request. Designation invalidates prior Personal acceptance, including after confirmed erasure. Capability withdrawal, erasure failure and a missed epoch transition retire the mounted child.
- The Personal drain reads the retired gate's undelivered SQLite outbox rows without changing that database. Its durable journal includes the import cursor. Partial pages advance only through delivered changes. The drain verifies acknowledgements, uploads every settlement before advancing the settled cursor, reports agent closes first and requires a closed route at the old epoch. Failed closure leaves enrollment blocked.
- Shutdown waits for late reservations and closes them using the original binding. Terminal reports retain the quitting owner's request context and retry a temporary failure with a fresh proof. Regression coverage includes concurrent account teardown and a temporary settlement refusal.
- The focused suite passed 22 tests before commit. A separate read of the frozen packs verified 21 canonical byte strings, digests and signatures across 11 domains, including all six HostOps.

### Remaining production dependency

The integration test launches the real Python supervisor with a Node fixture in place of Work and a local Platform fixture. To reproduce the production mismatch, launch Work 0.1.41 with `startCompanyWorkRuntime`, a temporary home, the Desktop supervisor and `mountDoor: false`. The PID and listener verify, but `GET /atum/company/v1/local/identity` returns HTTP 200 with the HTML shell. Desktop rejects that response before designation. The available Work W1a revision `0856b0fc04` implements `/atum/company/v1/identity` in `companyRemoteSurface.ts` with a profile digest and no environment public key. It lacks the company-local signing and erasure endpoints. Keep rollout off until a compatible Work child supplies identity with the Ed25519 public key, digest countersigning and member-erasure acknowledgement. Repeat designation, restart and terminal accounting against that build and Platform before enabling inference.
