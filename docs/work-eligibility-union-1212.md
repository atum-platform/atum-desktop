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
