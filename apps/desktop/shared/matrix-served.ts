/**
 * Which of the owner's Macs answered: `io.atum.served` on an assistant's final reply. The agent's word only. A client
 * shows it after it has checked the sender, the private room and the owner's own device list, and never for an unknown Mac.
 */
export const MATRIX_SERVED_KEY = 'io.atum.served'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u

/** The device service id of exactly `{version: 1, place: "mac", deviceServiceId}`, or undefined for anything else. */
export function matrixServedDevice(content: Readonly<Record<string, unknown>>): string | undefined {
  const served = content[MATRIX_SERVED_KEY]

  if (!served || typeof served !== 'object' || Array.isArray(served) || Object.keys(served).length !== 3) {return undefined}
  const { deviceServiceId, place, version } = served as Record<string, unknown>

  return version === 1 && place === 'mac' && typeof deviceServiceId === 'string' && UUID.test(deviceServiceId)
    ? deviceServiceId
    : undefined
}
