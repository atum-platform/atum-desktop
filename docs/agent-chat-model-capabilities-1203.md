# Agent chat model capabilities, 2026-12-03

Desktop 0.20.59 (`db74cf92`) projected Work's model IDs and labels and dropped the
per-model option descriptors. The UI used the server's selection vocabulary as a
plan-wide list. The older ChatGPT list also synthesized Low, Medium and High.
The relay now projects its known native reasoning descriptors from `server.getConfig`,
retains each Mac's observations, keeps the combined model list, and offers only
the levels accepted by the selection API and shared by Macs that can serve the
model. A pinned Mac uses its own levels. The default stays implicit where a Mac
did not report one or the eligible Macs disagree. A model with fewer than two
choices has no selector.

Local managed Atum models now share the gateway's Low, Medium and High policy.
The old Medium-only Desktop table controlled both the picker offer and the
loopback request, so an otherwise valid saved level reverted to Medium. Cloud
offers remain server-owned. Atum Free still advertises no choices.

The platform capability header is `x-atum-work-selection-effort: 2`. Its rollout
requires the migration, the Shell API and the cloud Work provider that validates
the selected level against the target Mac at preflight. Legacy clients keep
their old wire fields. Source: atum-platform branch `fix/agent-chat-relay-effort-1203`.

Initial verification covered renderer selection through the IPC request, Mac
catalog union and intersection, local Atum proxy JSON, platform persistence, and
real Hermes MCP launch and pinned-thread reconfiguration against local fixtures.
Native read-only discovery reported Sonnet 5.5 High/default and Extra High/Max.
It did not return an authenticated Antigravity catalog. No inference ran.

Desktop 0.20.59 pins Work 0.1.26. Work's independent 0.1.27 archive train owns the
Antigravity runtime update and the titlebar. Work #39 keeps thread model
observations from replacing the account catalog. The picker kit follows its own
documented artifact and provenance path.

## Shared Work picker host

The agent chat's existing route and selection controller passes its rows,
status, and effort choices to the Work #29 kit. Desktop's panel still owns
Atum's notices and recovery prompts. The kit hosts the provider rail, combobox
search, model rows and reasoning column. The generic local-model popover
continues to use its distinct local-only host.

The vendored kit was built from `c0a249fe5c7a81c7585fe944f2fbd7b705280d32`
on [Work build 47119556652](https://github.com/atum-platform/atum-work/actions/runs/47119556652).
All six extracted digests match the hosted manifest. The public Desktop
notice keeps each attribution and license and omits the direct contact address
in the clsx copyright line. Vendor provenance records both manifests. The Work Chromium
bare-host tests passed 8/8. The production Desktop renderer build emits the
kit's JavaScript and stylesheet, with React provided by Desktop. The
renderer fixtures assert route writes, price and consent states, Mac
readiness, provider filtering, keyboard navigation, and independent Max
selection through the real compiled kit. The two Desktop packaging configs
copy the kit's generated licenses into Resources.

The Work picker kit and the Work runtime are independent pins. The 0.1.27
runtime candidate is covered by the separate Work archive train.

## Mac pins and default effort

A selected Mac now constrains every model in the selected plan. A model
offered only on another Mac shows an availability reason and cannot be
chosen. The relay sends the same Mac in same-plan selection writes and
rejects a race that changed the pin. Selecting another plan explicitly
returns to Automatic routing for that plan.

When the saved override is absent from the chosen model’s supported levels,
the picker explains the mismatch without checking a different level on the
owner’s behalf. Use model default sends an effort-free selection and keeps
the Mac pin. An explicit Max still sends `effort: max`. The device-service
fixture checks both writes and the picker fixture covers unsupported Medium
and a model available only on the other Mac.

## Production branding check

The Work library build retained provider settings labels and shared schema
constants even though the agent chat uses only the picker components. The
Desktop brand recipe verifies the original bundle digest and the exact
replacement counts before changing three user-facing strings. The renderer
guard still scans the complete bundle. It recognizes only the four machine
values documented in the vendor README, scoped to that file. Upstream
checksums and bundled license texts remain unchanged.

## Client test parity

The hosted run exposed 11 failures in three suites. The Vietnamese shared
search now has the same localized accessible name as its hint, using the
kit’s combobox role. Card tests exercise the actual option, provider and
favorite controls. They still verify destination-scoped writes, subscription
dispatch, and restoring the previous model after a refusal.

Unrecognized native overrides stay visibly unselected. Conversation-level
controls keep their existing default display and reconciliation behavior.
The Mac placement fixture verifies the expanded managed Atum capability
and the Medium default. All three affected suites passed locally against
the vendored kit. This update also incorporates the latest Desktop main
with the macOS activation fix.

Integrated the Work 0.1.27 pin from main for combined hosted checks.

OSV flagged DOMPurify 3.4.17 (GHSA-qm7q-q8h9-jg8q). Updated the root override and locked tarball to the fixed 3.4.18; npm ci dry run and registry archive integrity verification passed.

The post-merge OSV scan flagged DOMPurify 3.4.18 for
[GHSA-hrxw-jjj6-2g2j](https://github.com/cure53/DOMPurify/security/advisories/GHSA-hrxw-jjj6-2g2j).
The shared root override and lock now resolve Desktop and Mermaid to the
patched 3.5.0 package. The npm lock check, tarball integrity, SVG rendering
controls, and Work relay selection tests passed locally.
