import * as nodeFs from 'node:fs'
import { createRequire as createRawFsRequire } from 'node:module'

export type RawFs = typeof nodeFs

// Dynamic specifier keeps bundlers (esbuild) from trying to resolve Electron's built-in module at build time.
const ORIGINAL_FS_SPECIFIER = ['original', 'fs'].join('-')

/**
 * Resolve Electron's unpatched `original-fs` so `.asar` archives behave as regular files rather than
 * virtual directories during bundle walking and recursive deletion. Falls back to `node:fs` under Node/Vitest.
 */
export function resolveRawFs(
  electronVersion: string | undefined = process.versions?.electron,
  load: (id: string) => unknown = id => createRawFsRequire(import.meta.url)(id)
): RawFs {
  if (electronVersion) {
    try {
      const candidate = load(ORIGINAL_FS_SPECIFIER) as Partial<RawFs> | null | undefined

      if (candidate && typeof candidate.lstatSync === 'function' && candidate.promises) {
        return candidate as RawFs
      }
    } catch {
      // Fall back to node:fs when original-fs is absent in a test harness.
    }
  }

  return nodeFs
}

export const rawFs: RawFs = resolveRawFs()
export const rawFsPromises: RawFs['promises'] = rawFs.promises
