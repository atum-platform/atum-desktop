import type { FileHandle } from 'node:fs/promises'

import { writeFileDurablyAsync } from './work/session/files'

export interface UserSelectedFileSaveOptions {
  /** Test seam for forcing short writes or a failure after real bytes reach the temp file. */
  writeChunk?: (file: FileHandle, bytes: Buffer, offset: number) => Promise<number>
}

/**
 * Publish bytes at a user-approved destination without ever opening the
 * destination for writing. The exclusive sibling is fully written and flushed
 * before one same-directory rename replaces the selected entry.
 */
export async function saveUserSelectedFile(
  targetPath: string,
  input: Uint8Array,
  options: UserSelectedFileSaveOptions = {}
): Promise<void> {
  await writeFileDurablyAsync(targetPath, input, {
    mode: 0o600,
    ensureParentDir: false,
    ...(options.writeChunk ? { writeChunk: options.writeChunk } : {})
  })
}
