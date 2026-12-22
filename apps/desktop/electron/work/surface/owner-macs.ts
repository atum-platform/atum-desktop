import type { WorkOwnerMac, WorkOwnerMacsResult } from '../../../shared/matrix-work-priority'

export interface OwnerMacsSources {
  /** The owner's own enrolled Macs, from the device registry. The one source that says a Mac exists. */
  directory(): Promise<Readonly<Record<string, { displayName: string; thisMac: boolean }>>>
  /** The platform's liveness for the owner's other Macs. */
  liveness(): Promise<ReadonlyMap<string, WorkOwnerMac['liveness']>>
  /** This Mac's own acknowledged heartbeat. */
  onlineHere(): boolean
  /** The device's `work_floor_read`. The only evidence that a Mac belongs to a company. */
  companyHost(deviceServiceId: string): Promise<boolean>
}

/** Joins what each source says on the full device id. A source that fails leaves its field out and guesses nothing. */
export async function readOwnerMacs(sources: OwnerMacsSources): Promise<WorkOwnerMacsResult> {
  const [directory, liveness] = await Promise.all([
    sources.directory().catch((): undefined => undefined),
    sources.liveness().catch((): undefined => undefined)
  ])

  if (!directory) {return { ok: false }}

  return {
    ok: true,
    macs: await Promise.all(Object.entries(directory).map(async ([id, device]): Promise<WorkOwnerMac> => {
      const companyOnly = await sources.companyHost(id).catch((): undefined => undefined)
      const state = device.thisMac ? (sources.onlineHere() ? 'online' : undefined) : liveness?.get(id)
      const name = device.displayName.trim()

      return {
        id,
        ...(name ? { name } : {}),
        thisMac: device.thisMac,
        ...(state ? { liveness: state } : {}),
        ...(companyOnly === undefined ? {} : { companyOnly })
      }
    }))
  }
}
