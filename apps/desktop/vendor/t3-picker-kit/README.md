# Work picker kit

This host consumes the React-peer output of Work PR #29 at source commit
`c0a249fe5c7a81c7585fe944f2fbd7b705280d32`. The kit supplies the native
provider rail, search and model rows, and effort column. Desktop owns model
eligibility, Protons, Mac routing, and every selection write.

The pinned files are from [Work build 47119556652](https://github.com/atum-platform/atum-work/actions/runs/47119556652),
artifact 15727441996. The artifact archive digest was
`sha256:637ef4a2dc94ad99a050e5155b8d505d6fd9a08fee2333966403c9daf82df0ee`.
That build ran Work's bare React host tests. `UPSTREAM-SHA256SUMS` records the
published artifact's file digests. `SHA256SUMS` verifies the vendored files.

The Work library build keeps several shared provider descriptors and schemas.
The Desktop adaptation changes three exact user-facing strings, using the
Device support replacement and product-name rule from Work’s brand map. The
Codex directory hint becomes a neutral description. Reproduce these changes
by running `node apps/desktop/scripts/brand-picker-kit.mjs` with the extracted
`picker-kit.js` and the desired output path. The script verifies the upstream
bundle digest and each replacement count.

The renderer verifier still checks the vendor file. Its four exact
exceptions are the branch-name default, ACP registry cache namespace,
launcher schema discriminator and no-provider sentinel. Their runtime values
remain unchanged. User-facing copy has no exception.

The public notice retains all 24 entries and their license terms. It omits
the direct contact address from the clsx copyright line, retaining the
author and published website. To reproduce it, run
`node apps/desktop/scripts/public-picker-kit-notices.mjs` with the extracted
notice file and the desired output path.
