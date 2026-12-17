export const WORK_PEER_ENVIRONMENTS_GET_CHANNEL = 'atum:work:peer-environments'
export const WORK_PEER_ENVIRONMENTS_REFRESH_CHANNEL = 'atum:work:peer-environments-refresh'

export interface WorkPeerEnvironmentEntry {
  readonly id: string
  readonly label: string
  readonly livenessState: 'online' | 'degraded' | 'sleeping' | 'offline'
  readonly reachable: boolean
  readonly status: 'ready' | 'connecting' | 'sleeping' | 'offline' | 'needs_update' | 'unavailable'
  readonly environmentId: string | null
  readonly httpBaseUrl: string | null
  readonly wsBaseUrl: string | null
  readonly bootstrapToken?: string
  readonly bootstrapExpiresAtMs?: number
}

export interface WorkPeerEnvironmentsSnapshot {
  readonly revision: number
  readonly peers: ReadonlyArray<WorkPeerEnvironmentEntry>
}
