import path from 'node:path'

/** Visibility for Atum Drive browsing and name search. Sync and direct links are independent. */
export function isDrivePathVisible(relativePath: string, isDirectory: boolean): boolean {
  const parts = relativePath.split(path.sep).filter(Boolean)

  if (parts.some(part => part.startsWith('.'))) {
    return false
  }

  if (parts[0] !== 'Brain') {
    return true
  }

  const end = isDirectory ? parts.length : parts.length - 1

  return !parts.slice(1, end).some(part => part.startsWith('_'))
}
