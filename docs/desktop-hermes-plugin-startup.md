# Desktop Hermes plugin startup

Hermes 1.0.8 reads the plugin deadline from the active profile. The launch
environment alone leaves it at 10 seconds. Hermes also loads profile dotenv
values before boot maintenance, so an old opt-in can undo the launch flag.

Work generates its owner and company profiles under the supervisor lock.
Matrix prepares each local backend home before starting Hermes, including
setup and private scheduled runs. Both set `plugins.load_timeout_seconds`
to 120 and `security.allow_lazy_installs` to false. The launch also sets
`HERMES_DISABLE_LAZY_INSTALLS=1` for the installer’s scan across homes.

Matrix uses Hermes’s locked `ConfigStore.patch_keys` to preserve unrelated
settings and comments. It leaves remote backends and administrator-pinned
keys to their owners. The existing startup limit covers profile preparation.
An isolated job uses its own home and receives no account credentials during
preparation. A failed local patch stops the launch before plugin discovery.

Local checks covered the Desktop launch suites and real Hermes policy and
timeout resolution for fresh, imported and scheduled Matrix homes and both
Work modes. They verified that the boot installer skipped fetching, including
with a conflicting profile dotenv value. Packaged cold-start acceptance
remains a release check.
