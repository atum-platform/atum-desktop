# Desktop human calls integration checkpoint

Base 65be58e2. Combines the previously reviewed D1 signalling (afe29281),
D2 media engine (7b63fe9c) and D4 window policy (0b476fab). The call UI
and its five-locale copy are separate pending work. Calls remain disabled
by default. No service, release, or live call was started.

## Integration decisions

- Keep all current Kit peer dependencies in the root lock. The new lock
  adds the call-engine workspace and LiveKit dependencies. The existing
  non-root package entries compare equal to the base.
- Hold calls synchronously before quit, then stop silent-unlock retries
  before any wait. On a refused quit retain the document-close release
  and restart reason, then lift the call hold for retry. The integration
  test checks the current refusal arguments and both release actions.
- The pending single-mic change must be reconciled when the composer
  changes land. Keep voice-note capture release behavior.

## Local evidence

The initial combined window test failed against the new quit handler.
After resolving the ordering and assertion, 500 tests in 13 suites passed
covering signalling, window policy, owner retry, restart, voice and
artifact checks. All 61 call-engine tests passed using locked dependencies
and simulated transport. Desktop and engine typechecks and the client
boundary check passed. Lint on the conflict files had warnings only.

The shared Desktop dependency installation is missing react-router-dom.
Its noVNC notice test failed. A disposable npm ci of the locked Desktop
and call-engine production dependencies passed the unchanged notice suite
37/37. No shared dependencies were modified.

This is an integration checkpoint for D3. Assembled review, CI, license
audit, signed packaging, live RTC availability and device acceptance
remain open. No production pin change.
