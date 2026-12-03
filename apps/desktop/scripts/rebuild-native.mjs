// rebuild-native.mjs
// KNOWN LIMIT (tar 8, 2026-12-02): the root `tar` override is 8.0.2, and node-gyp 12/13 (^7.5.x API) pipes the
// header download into `tar.extract()`, which tar 8 no longer supports. Without a local `--tarball`, the
// header-download step of `rebuild()` fails with "extract needs input or file". Nothing in the build or CI
// calls this script. See docs/osv-minimatch-tar-forge-1202.md before using it.
import { rebuild } from '@electron/rebuild'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMain } from './utils.mjs'
import packageJson from '../package.json' with { type: 'json' }
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export async function rebuildNodePty({ arch = process.arch } = {}) {
  await rebuild({
    buildPath: projectRoot, // where node_modules lives
    electronVersion: packageJson.devDependencies.electron.replace('^', ''),
    arch,
    onlyModules: ['node-pty'],
    force: true
  })
}

if (isMain(import.meta.url)) {
  const [arch] = process.argv.slice(2)
  await rebuildNodePty({ arch })
}
