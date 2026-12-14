# Dashboard plugin identity

For GHSA-rfch-f32v-386j, install the dashboard under
`plugins/<id>/dashboard/` and use that ID in the profile's plugin lists,
frontend registration, API URLs and asset URLs. The public manifest returns
the ID as `name`. The sidebar uses `label`, falling back to the manifest
name and then the ID.

The dashboard skips symlinks and Windows junctions at the install directory
or its `dashboard` child, including when checking an already cached entry.
Use ordinary directories there. A profile root may still be linked. The
dashboard checks links before reserving an ID during discovery, so a
skipped entry leaves a regular bundled copy discoverable.

The focused pytest run passed 103 tests across discovery, consent, hot
mounting, profile and secret scope, runtime disable and project plugin
handling. For release verification, run the dashboard and plugin suites,
Ruff and the public guard against the committed revision.
