# Dashboard provider-switch test isolation

The dashboard config suite reproduced the same two failures on main (`b95aa589`) and PR #218 (`cb4a94d8`). OpenRouter's live model listing had dropped `google/gemini-2.5-flash`, so model validation returned HTTP 400 before either test could check how the dashboard saves the provider switch.

The success cases now provide a fixed listing at the `fetch_api_models` boundary. They still exercise provider inference, model validation, removal of the stale Ollama endpoint and persistence of an explicitly supplied context length. The separate rejection case continues to check that HTTP 400 leaves the existing YAML model block intact.

Reproduce with `bash scripts/run_tests.sh tests/hermes_cli/test_web_server.py -q` using the checkout's test venv.
