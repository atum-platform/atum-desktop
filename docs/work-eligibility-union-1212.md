# Work bootstrap eligibility across Macs

Desktop at 246737ea applied the 16-model per-device report limit to the
combined plan eligibility list. Platform's work-liveness-bootstrap.ts at
3e5bb4d59 instead uses an array of the individual model schema for the
union. The union is supplied in the agent snapshot, separately from each
Mac's reported models.

The Desktop reader now matches that distinction. The existing bootstrap
response limit is 1 MiB. Each fact still allows at most 16 models, the
outbound report path is unchanged, and legacy model objects remain strict.
No isLegacy or shortName wire capability is enabled. Selection, consent,
machine ranking, plan admission and release pins are unchanged.

The two-Mac test supplies 16 distinct models per machine. Before the fix,
a valid bootstrap triggered a second selection request. After the fix,
one read returns all 32 models and each machine keeps its own 16. A
17-model fact and both proposed display fields remain rejected. All 82
focused tests across relay, model bootstrap, provider configuration,
plan capabilities and facts passed. Electron type checking passed.
Lint found warnings only. No installed client or live account was changed.

## Catalog plan boundary checks

The reviewed implementation at a95d5b7f is unchanged. The expanded tests
cover 17, 32, 64 and 80 distinct IDs from two through five Macs. Each case
uses one bootstrap request, returns the union and keeps the original machine
memberships. A separate guard test accepts 16 on one Mac and rejects 17,
isLegacy and shortName in the legacy model shape. All 86 focused tests
passed. Electron types passed and lint reported warnings only.

Desktop 0.20.75 on the mini bundled Work 0.1.41 from a939e2719. A fresh
disposable home and the installed executable served server.getConfig over
loopback. Of 17 rows from ten providers, Claude Agent returned 13 including
ten with isLegacy true. None of the 17 supplied a nonempty shortName.
The runtime contract permits both fields. This observation cannot establish
what signed-in providers with empty catalogs in the probe would return.
Continue deriving short labels locally where needed. This reader change
does not enable metadata reporting or change the release pin.
