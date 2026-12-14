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
