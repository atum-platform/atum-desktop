export const WORK_PEER_ENVIRONMENTS_GET_CHANNEL = 'atum:work:peer-environments'
export const WORK_PEER_ENVIRONMENTS_REFRESH_CHANNEL = 'atum:work:peer-environments-refresh'

export interface WorkPeerEnvironmentEntry {
  readonly id: string
  readonly label: string
  readonly livenessState: 'online' | 'degraded' | 'sleeping' | 'offline'
  readonly companyRestricted?: boolean
  readonly reachable: boolean
  readonly status: 'ready' | 'connecting' | 'sleeping' | 'offline' | 'needs_update' | 'unavailable'
  readonly environmentId: string | null
  readonly httpBaseUrl: string | null
  readonly wsBaseUrl: string | null
  readonly bootstrapToken?: string
  readonly bootstrapExpiresAtMs?: number
  /** This Mac's place in the owner's saved Mac order, from 1. Absent when it has none or the order is not known. */
  readonly priorityRank?: number
}

export interface WorkPeerEnvironmentsSnapshot {
  readonly complete?: boolean
  readonly revision: number
  readonly peers: ReadonlyArray<WorkPeerEnvironmentEntry>
  /** The Mac this Work runs on, by the same full device id the peers use, so its own row can be ranked among theirs. */
  readonly localMac?: { readonly id: string; readonly priorityRank?: number }
}
