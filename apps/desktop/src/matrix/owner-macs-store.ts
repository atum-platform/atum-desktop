import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import { executionDeviceRealName } from './execution-device-name'

/** A Mac removed or renamed elsewhere shows within this long, on the next answer drawn or window focus. */
export const OWNER_MACS_FRESH_MS = 60_000

interface OwnerMacNames {
  account: string
  at: number
  names: ReadonlyMap<string, string>
}

const $ownerMacNames = atom<OwnerMacNames | null>(null)
let reading: { account: string; done: Promise<void> } | undefined

/** Reads the signed-in owner's own device list. Another account's list is never kept or shown. */
export function loadOwnerMacNames(account: string): Promise<void> {
  const known = $ownerMacNames.get()

  if (known?.account !== account) {
    if (known) {$ownerMacNames.set(null)}
  } else if (Date.now() - known.at < OWNER_MACS_FRESH_MS) {
    return Promise.resolve()
  }

  if (reading?.account === account) {return reading.done}
  const read = window.atumMatrix?.work?.readOwnerMacs

  if (!read) {return Promise.resolve()}

  const entry = {
    account,
    done: read().catch((): undefined => undefined).then(result => {
      if (reading !== entry) {return}
      reading = undefined

      // A failed read says nothing about any Mac, so the last confirmed list stays.
      if (!result?.ok) {return}

      $ownerMacNames.set({
        account,
        at: Date.now(),
        names: new Map(result.macs.flatMap(({ id, name }) => {
          const shown = name && executionDeviceRealName({ displayName: name })

          return shown ? [[id, shown] as const] : []
        }))
      })
    })
  }

  reading = entry

  return entry.done
}

/** The owner's name for one of their own Macs, or undefined while it is not known to be theirs. */
export function useOwnerMacName(account: string, deviceServiceId: string): string | undefined {
  const known = useStore($ownerMacNames)

  useEffect(() => {
    const refresh = () => void loadOwnerMacNames(account)

    refresh()
    window.addEventListener('focus', refresh)

    return () => window.removeEventListener('focus', refresh)
  }, [account, deviceServiceId])

  return known?.account === account ? known.names.get(deviceServiceId) : undefined
}

export function resetOwnerMacNamesForTests(): void {
  reading = undefined
  $ownerMacNames.set(null)
}
