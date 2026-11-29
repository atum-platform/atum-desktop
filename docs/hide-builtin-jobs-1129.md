# Built-in follow-up jobs stay out of the Routines list (2026-11-29)

## Why

The owner saw three rows on an assistant card for one built-in behaviour:
"Follows up on open threads — Built in", "atum-followup-sweep — Another schedule" and
"sweep-triage — Another schedule · View only", and asked whether the triage and sweep were
intentional. They are: the triage job is the cheap gate that wakes the sweep, and both are
part of the built-in follow-up behaviour (owner 10-26: built in, on by default, invisible,
not a routine). The card should show that behaviour once.

## What changed

- `apps/desktop/shared/agent-routines.ts`: a native routine row may carry an optional
  `seedKey` (the host job's `seed_key`). Platform (controller) routines never accept one.
  `matrixRoutineIsBuiltInFollowup()` marks the follow-up family by seed key:
  `followup-sweep`, `sweep-triage`, `sweep-triage-*`, `warmup-hour-*`. It never matches
  job names, so an owner routine called "sweep-triage" still shows.
- `apps/desktop/src/matrix/assistant-card/routines-panel.tsx`: the list, the empty state and
  the count ("2 routines") all leave out the follow-up family. The built-in row and its
  switch stay unchanged, and the switch still writes the platform follow-up setting.
- Other seeded behaviours (`morning-brief`, `weekly-roundup`, `quiet-suggestion`,
  `first-learning`, `warmup-nudge-*`) stay visible. The owner's question was only about the
  sweep and triage. Hiding the rest would be a separate decision.

## Contract dependency (another home)

The host's routine editor (the `routine_editor` agent-control action) does not send
`seed_key` yet, so until it does the desktop still shows the jobs.
The server half is one optional field on each row:
`**({'seedKey': job['seed_key']} if isinstance(job.get('seed_key'), str) else {})`.

Order matters. Older desktops parse rows with an exact key list and reject the whole list
when an unknown key appears. Ship this desktop build to every installed Mac first, then
add the field on the host.

## Verification

- `npx vitest run shared/agent-routines.test.ts electron/matrix/agent-routines.test.ts
  src/matrix/assistant-card/` passed: 111 tests in 10 files. Two card files
  (`assistant-card`, `model-destinations-row`) can't load in this worktree because the shared
  deps lack `@assistant-ui/react-streamdown`, a known gap that predates this change.
- New behaviour tests: seeded jobs hidden, count excludes them, a look-alike user job shows,
  "None yet" when every job is seeded, built-in switch still saves the setting, seed key
  parsed and carried through the main-process native read.
- All three `tsc` configs are clean apart from errors caused by the missing streamdown
  package. The client boundary check passes, and eslint reports 0 errors on the changed files.
