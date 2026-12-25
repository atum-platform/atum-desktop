# Wave 2A neutral hooks review

Reviewed the two hook batches from 90dac1fae through ba5c14174b. All fixes are in
the Python runtime and tests. The desktop application is outside this change.

## Runtime contracts

- Resolve callback annotations on Python versions that evaluate them at import.
  Read subprocess exclusion extensions at launch so late registration takes effect.
- Keep provider keys paired with their endpoint. Carry per-attachment provider
  choices and event IDs through queueing, media merges and transcription. A bound
  clip requires explicit permission for local fallback after a provider failure.
- Apply tool catalog filters outside the shared cache and isolate mutable extension
  inputs. Preserve the server name for MCP authentication decisions.
- Preserve redaction when adding response metadata. Sanitize worker events once
  and keep display mutations separate from tool arguments. An observer failure
  must leave a completed tool receipt intact. A broken review gate denies the fork.
- Shield viewer cleanup from connection cancellation. Persist all batches of
  paused process identities until resume succeeds. A repeated hand-back retries
  interrupted resume without advancing the lease epoch. Resume handlers must
  tolerate repeated identities.

## Verification

Both hook suites passed locally, including interrupted lease recovery, provider
binding, cache isolation and worker publication. The display disconnect and
sandbox bridge tests passed after the cleanup change. The MCP HTTP lifecycle
suite's mutual TLS test failed during local certificate negotiation on both the
review branch and an unchanged export of 90dac1fae. Recheck that case in an
environment where the baseline passes. The certificate checks remain enabled.
