import { atom } from 'nanostores'

import type { MatrixDriveQuota } from '../../shared/matrix-drive'

/**
 * Where the open folder is, as far as this window has followed it: `path` is the folder names from
 * the root (null when Drive was already deep in a folder this window never saw it enter), and
 * `forward` holds the folders Back left, for Forward.
 */
export interface MatrixDriveLocation {
  path: readonly string[] | null
  forward: readonly string[]
  pending: { kind: 'enter'; name: string } | { kind: 'back' } | null
  /** A multi-step walk (the column view) is under way: its in-between views say nothing. */
  walking?: true
}

export const DRIVE_AT_ROOT: MatrixDriveLocation = { path: [], forward: [], pending: null }
export const $matrixDriveLocation = atom<MatrixDriveLocation>(DRIVE_AT_ROOT)

/** What the title bar draws for Drive: the place's name and whether ‹ › can move. Null: plain "Drive". */
export interface MatrixDriveHeader {
  title: string
  canBack: boolean
  canForward: boolean
}

export const $matrixDriveHeader = atom<MatrixDriveHeader | null>(null)

export type MatrixDriveIntent =
  | { kind: 'back' | 'forward' | 'root' }
  | { kind: 'folder'; name: string }
  /** Drive's plus menu (layout r2 §4), carried out in the open folder by the page that owns the bridge. */
  | { kind: 'create'; entry: 'folder' | 'document'; name: string }
  | { kind: 'upload'; entry: 'files' | 'folder' }

/** What the open Drive page lists, for its left panel's plus menu and storage foot; null while it is closed. */
export const $matrixDrivePageFacts = atom<{ browsable: boolean; quota?: MatrixDriveQuota } | null>(null)

/** Drive's search, in its left panel (layout r2 D): the page lists what it finds. */
export const $matrixDriveQuery = atom('')

/** A request from the title bar or the sidebar, carried out by the Drive page that owns the bridge. */
export const $matrixDriveIntent = atom<(MatrixDriveIntent & { serial: number }) | null>(null)

export function requestMatrixDriveIntent(intent: MatrixDriveIntent): void {
  $matrixDriveIntent.set({ ...intent, serial: ($matrixDriveIntent.get()?.serial ?? 0) + 1 })
}

/** Which sidebar place is the open one, as Finder marks it: the place itself, never a folder inside it. */
export function currentDrivePlace(
  destination: 'recents' | 'all',
  location: Pick<MatrixDriveLocation, 'path'>
): { kind: 'recents' } | { kind: 'root' } | { kind: 'folder'; name: string } | null {
  if (destination === 'recents') {
    return { kind: 'recents' }
  }

  if (location.path?.length === 0) {
    return { kind: 'root' }
  }

  return location.path?.length === 1 ? { kind: 'folder', name: location.path[0]! } : null
}

/**
 * The side panel is showing a Drive PDF, whose pages need its preview lease kept alive. Main holds
 * one lease at a time, so the gallery doesn't take one for its own preview meanwhile.
 */
export const $matrixDrivePdfLease = atom(false)
