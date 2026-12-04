# Work runtime 0.1.27

The macOS arm64 runtime comes from Work commit
`c712a7f5945c0f464fab56df8e0fe286831cdf2d`. It uses Desktop's existing
breadcrumb in embedded Work, retains the standalone breadcrumb and sidebar
navigation, and keeps Antigravity's catalog and per-model thinking options
across partial updates. This pin can land independently of Desktop #237.

The standard native Work packer used Node 26.13.1. The
`atum-work-0.1.27-darwin-arm64.tar.gz` archive is 154,206,498 bytes and has
SHA-256 `6fb21e4108049635394a79239579d1fd33648242d468b56261a73769db33de06`.
Place the archive in the existing release inputs directory under its pinned
filename or provide it as `ATUM_WORK_ARCHIVE` when assembling release inputs.
The release resolver verifies the checksum, attests the assembly copy, and
passes that copy to Desktop's pack hook.

Work's archive smoke verified the arm64 executables and signatures, clean
startup, loopback pairing, orientation, and presentation. An isolated run
with the Desktop 0.20.59 preload verified named and untitled breadcrumbs,
sidebar navigation, and model-specific Antigravity thinking options against
this exact archive.

Desktop verification resolved the archive through the normal release-input
lookup, verified the assembly receipt, and ran the ARM64 Work stager. It
checked the staged version, executable signatures, server digest, supervisor
and theme, and rejected mismatched and changed archive bytes.

Refreshed against main after the desktop focus update for required integration checks. The Work archive pin and digest are unchanged.
