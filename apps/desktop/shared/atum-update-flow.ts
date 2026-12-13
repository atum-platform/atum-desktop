export type AtumUpdateChannel = 'latest' | 'beta'
export type AtumUpdateState = 'unavailable' | 'idle' | 'checking' | 'downloading' | 'preparing' | 'downloaded' | 'restarting' | 'error'
export type AtumUpdateFailureCode = 'disk_space' | 'transport' | 'hash_mismatch' | 'failed'
export type AtumUpdateFailureStage = 'check' | 'download' | 'install'

export interface AtumUpdateFailure {
  code: AtumUpdateFailureCode
  stage: AtumUpdateFailureStage
  /** When stock native staging cannot be cancelled safely, do not offer a dead retry. */
  recovery?: 'manual_download'
  /** A short, plain-text explanation derived from the upstream updater error. */
  message: string
  requiredBytes?: number
}

export interface AtumUpdateStatus {
  armed: boolean
  packaged: boolean
  channel: AtumUpdateChannel
  state: AtumUpdateState
  version: string | null
  checkedAt: number | null
  progress: number | null
  notes: readonly string[]
  error: AtumUpdateFailure | null
  /** Reserved for the cloud rollout projection. */
  requiredBelow: null
}

export interface AtumUpdateNotes {
  v: 1
  version: string
  locale: string
  items: readonly string[]
}

export interface DiskSpaceUpdateError {
  requiredBytes?: number
}

const DISK_SPACE_ERROR_PATTERN =
  /Staged swap ineligible:\s*disk\b|Insufficient free space|\bENOSPC\b|no space left on device/iu

const DISK_SPACE_GB_PATTERN = /\bneeds\s+(\d+(?:\.\d+)?)\s*GB\s+free\b/iu

/** Format a required byte count rounded up to 0.1 GB so freeing the stated amount satisfies the check. */
export function formatUpdateRequiredGb(requiredBytes: number): string {
  return (Math.ceil(requiredBytes / 1e8) / 10).toFixed(1)
}

/** Classify an updater error message as a disk-space failure and extract any stated required byte count. */
export function parseDiskSpaceUpdateError(message: string | null | undefined): DiskSpaceUpdateError | null {
  if (!message || !DISK_SPACE_ERROR_PATTERN.test(message)) {return null}

  const match = DISK_SPACE_GB_PATTERN.exec(message)
  const gb = match ? Number(match[1]) : Number.NaN

  if (Number.isFinite(gb) && gb > 0) {
    return { requiredBytes: Math.round(gb * 1e9) }
  }

  return {}
}
