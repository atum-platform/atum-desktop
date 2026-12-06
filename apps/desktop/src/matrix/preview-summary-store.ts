import type { MatrixRoomPreview, MatrixSdkConfiguration } from '../../shared/matrix'

export interface RoomPreviewSummary {
  rootId: string
  senderId: string
  preview: MatrixRoomPreview
  replacementId?: string
  replacementAt?: number
  original?: MatrixRoomPreview
  /** Retain the clock while recovering a redacted root or an edit whose original is missing. */
  recovering?: true
}

export interface RoomPreviewRecord {
  summary?: RoomPreviewSummary
  redactions: string[]
  encrypted: boolean
}

export function previewMetadata(preview: MatrixRoomPreview): MatrixRoomPreview {
  const { kind, own, at } = preview

  return { kind, own, at }
}

function durableRecord(record: RoomPreviewRecord): RoomPreviewRecord {
  const summary = record.summary

  if (!summary || !record.encrypted) {
    return record
  }

  const { original, preview, ...identity } = summary

  return { ...record, summary: { ...identity, preview: previewMetadata(preview) } }
}

/** Stored in the SDK host's device partition, which main clears after stopping the host on sign-out.
 * A different homeserver, account or device opens a different namespace even outside Electron.
 */
export async function openPreviewSummaries(
  storage: IDBFactory,
  { baseUrl, userId, deviceId }: Pick<MatrixSdkConfiguration, 'baseUrl' | 'userId' | 'deviceId'>
) {
  if (typeof storage.open !== 'function') {
    return undefined
  }

  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = storage.open(`matrix-roster-previews:${JSON.stringify([baseUrl, userId, deviceId])}`, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('rooms')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  db.onversionchange = () => db.close()

  try {
    const records = await new Promise<Map<string, RoomPreviewRecord>>((resolve, reject) => {
      const values = new Map<string, RoomPreviewRecord>()
      const request = db.transaction('rooms').objectStore('rooms').openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (cursor) {
          values.set(String(cursor.key), cursor.value as RoomPreviewRecord)
          cursor.continue()
        } else {
          resolve(values)
        }
      }
      request.onerror = () => reject(request.error)
    })

    // IndexedDB orders read/write transactions on the same object store. Submit invalidations
    // synchronously after earlier puts, and let close drain queued transactions on host shutdown.
    const pending = new Set<Promise<void>>()
    function write(roomId: string, record?: RoomPreviewRecord): Promise<void> {
      const commit = new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('rooms', 'readwrite')
        const rooms = transaction.objectStore('rooms')

        if (record) {
          rooms.put(durableRecord(record), roomId)
        } else {
          rooms.delete(roomId)
        }

        transaction.oncomplete = () => resolve()
        transaction.onabort = () => reject(transaction.error)
      })
      pending.add(commit)
      const settled = () => pending.delete(commit)
      void commit.then(settled, settled)
      return commit
    }

    return {
      records,
      write,
      async close() {
        await Promise.allSettled(pending)
        db.close()
      }
    }
  } catch (error) {
    db.close()
    throw error
  }
}
