# Gateway process health

Use `gateway.readiness.collect_process_health(runtime_status=...)` to decide
whether the gateway process needs recovery. It returns `process_healthy`,
`paused_conversations`, `wedge` and `alert`. Callers that run outside the
gateway must also check the reported PID and heartbeat.

Both this function and `collect_runtime_readiness` use the same storage,
adapter and recovery checks. A paused conversation can need attention while
the process stays healthy. A lost WAL generation still prevents a healthy
result. An invalid nonempty platform or metrics container cannot supply
a healthy sample.

Keep using `collect_runtime_readiness` for service diagnostics. It also checks
turn admission, configuration, model selection, disk space, queues and sleep
state. Those checks can load plugins or contact the local control socket.
A successful process probe alone cannot establish that a turn will run.

## Verification

Run the following from the source root with the development dependencies installed.

```sh
python3 -Bs -m pytest -q -p no:cacheprovider -o addopts="" \
  tests/gateway/test_readiness.py tests/gateway/test_s1_host_findings.py \
  tests/gateway/test_g8_public.py tests/gateway/test_s1_fix2_public.py \
  tests/gateway/test_api_server.py tests/persistence_sqlite/core/test_storage_health_latch.py \
  tests/plugins/config_backends/test_remote_unavailable_consumers.py
```

All 174 tests passed on Python 3.14.9. The readiness tests compare both
outputs against the same storage and exercise the process path with the
admission, plugin, config backend and control socket modules unavailable.
