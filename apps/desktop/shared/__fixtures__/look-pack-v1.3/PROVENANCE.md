# Look Pack v1.3 desktop conformance fixtures

Copied without modification from `atum-platform` commit
`4d6125dfae914aa12b0b39b17528913eb50020ce`, directory `spec/look-pack/v1.3/` (all ten files,
byte-identical). `README.md` here is Platform's spec text; `PINNED-SHA256` is Platform's pin over
the other nine (`shasum -a 256 -c PINNED-SHA256` from this directory).

Synthetic app "River" only: panel routes `home` and `reports`, iOS variant `reports-reader`,
composer action `chat`. Consumer robustness cases, never signed publications.

Exercised by `shared/look-pack-appearance.test.ts` (decoder),
`src/matrix/app-bots/panel-appearance.test.ts` (resolver, `navigation.json`, `fallback.json`,
legacy-reader parity) and `src/matrix/app-bots/panel-appearance-render.test.tsx` (rendered panel).
Do not edit these copies; re-pin from a newer frozen Platform commit.
