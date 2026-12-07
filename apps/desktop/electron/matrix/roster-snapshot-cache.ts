import type { MatrixCachedRosterRow, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { parseMatrixCachedRoster } from '../../shared/matrix-roster-cache'
import type { EncryptedStore } from '../encrypted-store'

const KEY = 'roster-v2'
const RETIRED_KEYS = ['roster-v1']

type Saved = { scope: string; rows: MatrixCachedRosterRow[] }

function scopeOf(snapshot: Pick<MatrixSnapshot, 'identity' | 'homeserver'>): string | undefined {
  return snapshot.identity && snapshot.homeserver ? JSON.stringify([snapshot.homeserver, snapshot.identity.userId]) : undefined
}

/** Reconcile renderer-submitted rows against main's live room state before persisting: verify
 * room ownership and fail closed by stripping preview text/sender for any encrypted room
 * regardless of the renderer's `encrypted` flag, and dropping unknown or unowned rooms. */
export function sanitizeMatrixCachedRosterRows(
  rooms: readonly MatrixRoom[],
  rows: readonly MatrixCachedRosterRow[]
): MatrixCachedRosterRow[] {
  const byId = new Map(rooms.map(room => [room.id, room]))
  const seen = new Set<string>()
  const sanitized: MatrixCachedRosterRow[] = []

  for (const row of rows) {
    if (seen.has(row.roomId)) {
      continue
    }

    const live = byId.get(row.roomId)

    if (!live || (live.membership !== 'join' && live.membership !== 'invite')) {
      continue
    }

    seen.add(row.roomId)
    const encrypted = live.encrypted !== false || Boolean(row.encrypted)
    const { preview, ...rest } = row

    sanitized.push({
      ...rest,
      ...(encrypted ? { encrypted: true as const } : {}),
      ...(preview
        ? {
            preview: {
              kind: preview.kind,
              own: preview.own,
              at: preview.at,
              ...(!encrypted && preview.text ? { text: preview.text } : {}),
              ...(!encrypted && preview.sender ? { sender: preview.sender } : {})
            }
          }
        : {})
    })
  }

  return sanitized
}

/** One encrypted slot per installation, holding the rows the live roster last drew. Only an explicit
 * sign-out, an ended session or another account erases it; a launch's first frames never do. */
export class MatrixRosterSnapshotCache {
  private saved?: Saved
  private persisted: string | null = null
  private pendingClear = false
  private timer?: ReturnType<typeof setTimeout>

  constructor(
    private readonly store: Pick<EncryptedStore, 'getItem' | 'setItem' | 'removeItem'>,
    private readonly delayMs = 2_000
  ) {
    try {
      for (const key of RETIRED_KEYS) {
        store.removeItem(key)
      }

      const raw = store.getItem(KEY)
      const saved = JSON.parse(raw ?? 'null') as Partial<Saved> | null
      const rows = parseMatrixCachedRoster(saved?.rows)

      if (typeof saved?.scope === 'string' && rows) {
        this.saved = { scope: saved.scope, rows }
        this.persisted = JSON.stringify(this.saved)
      }
    } catch {
      // A damaged or older cache is a miss. The next healthy roster replaces it.
    }
  }

  /** Saved rows for a launch that has an account but no live rooms yet. */
  view(snapshot: MatrixSnapshot, options?: { revoked?: boolean }): readonly MatrixCachedRosterRow[] | undefined {
    if (this.pendingClear) {
      this.clear()
    }

    if (
      options?.revoked ||
      snapshot.error === 'matrix_signed_out' ||
      snapshot.error === 'matrix_sign_out_pending' ||
      snapshot.error === 'matrix_session_ended' ||
      snapshot.error === 'matrix_account_mismatch'
    ) {
      this.clear()

      return undefined
    }

    const scope = scopeOf(snapshot)

    if (scope && this.saved && scope !== this.saved.scope) {
      this.clear()
    }

    if (snapshot.departedRoomIds?.length) {
      this.evictRooms(snapshot.departedRoomIds, snapshot)
    }

    const cold = snapshot.state === 'connecting' || snapshot.state === 'offline' || snapshot.state === 'error'
    const departed = snapshot.departedRoomIds?.length ? new Set(snapshot.departedRoomIds) : undefined
    const rows =
      departed && this.saved
        ? this.saved.rows.filter(row => !departed.has(row.roomId))
        : this.saved?.rows

    return scope && cold && !snapshot.rooms.length && rows?.length ? rows : undefined
  }

  /** Immediately prune departed rooms (left/banned/forgotten) from memory and disk so a
   * cold-launch or empty-room fallback can never resurrect a departed conversation. */
  evictRooms(roomIds: readonly string[], scopeSnapshot?: Pick<MatrixSnapshot, 'identity' | 'homeserver'>): void {
    if (this.pendingClear) {
      this.clear()
    }

    if (!roomIds.length || !this.saved) {
      return
    }

    if (scopeSnapshot) {
      const scope = scopeOf(scopeSnapshot)
      if (scope && scope !== this.saved.scope) {
        return
      }
    }

    const departed = new Set(roomIds)
    const remaining = this.saved.rows.filter(row => !departed.has(row.roomId))
    const changedInMemory = remaining.length !== this.saved.rows.length
    const serializedTarget = JSON.stringify({ scope: this.saved.scope, rows: remaining })
    const diskOutOfSync = this.timer !== undefined || serializedTarget !== this.persisted

    if (!changedInMemory && !diskOutOfSync) {
      return
    }

    if (remaining.length === 0) {
      this.clear()

      return
    }

    this.saved = { scope: this.saved.scope, rows: remaining }
    clearTimeout(this.timer)
    this.timer = undefined

    try {
      this.store.setItem(KEY, serializedTarget)
      this.persisted = serializedTarget
    } catch {
      // Keep updated in-memory rows and leave `persisted` stale so the next flush/save retries.
    }
  }

  /** Rows the window drew from a healthy, ready roster; the disk write is debounced.
   * Returns true only when accepted against a healthy ready snapshot, false when skipped. */
  save(snapshot: MatrixSnapshot, rows: MatrixCachedRosterRow[]): boolean {
    const scope = scopeOf(snapshot)
    const clean = parseMatrixCachedRoster(rows)

    if (!scope || !clean || snapshot.state !== 'ready' || snapshot.degraded || snapshot.cacheOnly || snapshot.error) {
      return false
    }

    const verified = sanitizeMatrixCachedRosterRows(snapshot.rooms, clean)
    const next: Saved = { scope, rows: verified }
    const serialized = JSON.stringify(next)

    this.saved = next

    if (serialized === this.persisted && !this.pendingClear) {
      clearTimeout(this.timer)
      this.timer = undefined

      return true
    }

    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), this.delayMs)
    this.timer.unref?.()

    return true
  }

  flush(): void {
    clearTimeout(this.timer)
    this.timer = undefined

    if (this.pendingClear) {
      this.clear()

      return
    }

    if (!this.saved) {
      return
    }

    const serialized = JSON.stringify(this.saved)

    if (serialized === this.persisted) {
      return
    }

    try {
      this.store.setItem(KEY, serialized)
      this.persisted = serialized
    } catch {
      // The live roster stays usable even if the cache cannot be persisted.
    }
  }

  clear(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.saved = undefined
    this.persisted = null

    try {
      this.store.removeItem(KEY)
      this.pendingClear = false
    } catch {
      // Storage failures cannot interrupt sign-out; remember to retry removal on next touch.
      this.pendingClear = true
    }
  }
}
