/**
 * `atum.agent-turns/1.7` (platform `spec/agent-turns/v1.7`, `packages/protocol` `readAgentServed`): the Mac that
 * actually served a personal turn. `io.atum.served` is a top-level sibling on the agent's personal final answer, its
 * fallback-answered notice and its progress marker:
 *
 *   `{ version: 1, place: 'mac', deviceServiceId: <uuid> }` or `{ version: 1, place: 'cloud' }`
 *
 * It is correlation metadata, never authority: the window maps the id to a name with the plan Macs it already holds.
 * Closed and strict, dependency-free (a mirror of the protocol reader; the desktop vendors no protocol package): any
 * other shape reads as no marker at all (fail closed).
 */

export const MATRIX_AGENT_SERVED_KEY = 'io.atum.served'

export type MatrixAgentServed = { place: 'mac'; deviceServiceId: string } | { place: 'cloud' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function keys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const own = Object.keys(value)

  return own.length === expected.length && expected.every(key => Object.hasOwn(value, key))
}

/** The served marker of one event content, or undefined when absent or not exactly the 1.7 shape. */
export function matrixAgentServed(content: unknown): MatrixAgentServed | undefined {
  if (!record(content)) {
    return undefined
  }

  const marker = content[MATRIX_AGENT_SERVED_KEY]

  if (!record(marker) || marker.version !== 1) {
    return undefined
  }

  if (marker.place === 'cloud' && keys(marker, ['version', 'place'])) {
    return { place: 'cloud' }
  }

  if (
    marker.place === 'mac' &&
    keys(marker, ['version', 'place', 'deviceServiceId']) &&
    typeof marker.deviceServiceId === 'string' &&
    UUID.test(marker.deviceServiceId)
  ) {
    return { place: 'mac', deviceServiceId: marker.deviceServiceId }
  }

  return undefined
}

/**
 * The marker an event carries now: its replaced content when an edit applies (a progress line is edited as the turn
 * moves), else its own. An edit event's `m.new_content` counts too, so the newest progress edit names the Mac.
 */
export function matrixAgentServedOfContent(content: unknown): MatrixAgentServed | undefined {
  if (!record(content)) {
    return undefined
  }

  return matrixAgentServed(content['m.new_content']) ?? matrixAgentServed(content)
}
