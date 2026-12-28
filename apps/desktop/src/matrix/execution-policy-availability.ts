import { AGENT_HOMES_CLOUD_ONLY } from '../../shared/agent-home-cloud-only'
import type { MatrixExecutionPolicyView } from '../../shared/execution-policy'

import { executionDeviceRealName } from './execution-device-name'

/** Whether the assistant can answer anywhere, without importing Zod schemas or editor copy. */
export type ExecutionPolicyAvailability = 'answering' | 'paused' | 'unavailable' | 'unknown'

const ROSTER_LOCALE_COPY = {
  en: { cloud: 'Cloud', mac: (n: number) => `Mac ${n}`, thisMac: '(this Mac)', rosterOn: (name: string) => `On ${name}` },
  vi: { cloud: 'Đám mây', mac: (n: number) => `Máy Mac ${n}`, thisMac: '(máy này)', rosterOn: (name: string) => `Trên ${name}` },
  ja: { cloud: 'クラウド', mac: (n: number) => `Mac ${n}`, thisMac: '(このMac)', rosterOn: (name: string) => `${name} で` },
  zh: { cloud: '云端', mac: (n: number) => `Mac ${n}`, thisMac: '(这台 Mac)', rosterOn: (name: string) => `在${name}` },
  'zh-hant': { cloud: '雲端', mac: (n: number) => `Mac ${n}`, thisMac: '(這台 Mac)', rosterOn: (name: string) => `在${name}` }
} as const

type RosterLocale = keyof typeof ROSTER_LOCALE_COPY

export function executionPolicyAvailability(view: MatrixExecutionPolicyView | undefined): ExecutionPolicyAvailability {
  if (!view || view.stale || !view.status) {
    return 'unknown'
  }

  if (view.status.state === 'paused' || view.policy.order.every(id => view.policy.disabled.includes(id))) {
    return 'paused'
  }

  return view.status.order.some(id => {
    if (view.status!.disabled.includes(id)) {
      return false
    }

    const entry = view.status!.destinations[id]

    return Boolean(entry && entry.state !== 'offline' && entry.state !== 'disabled' && entry.state !== 'degraded')
  })
    ? 'answering'
    : 'unavailable'
}

/**
 * Pure, Zod-free equivalent of `executionPolicyRosterLine` in `execution-policy-trigger.ts`
 * so the roster never pulls Zod or the full execution-policy editor copy into startup.
 */
export function executionPolicyRosterLine(
  locale: string,
  view: MatrixExecutionPolicyView,
  cloudOnly: boolean = AGENT_HOMES_CLOUD_ONLY
): string | undefined {
  if (cloudOnly || view.stale || !view.status || view.policy.order.every(id => view.policy.disabled.includes(id))) {
    return undefined
  }

  const macOrdinals = new Map(
    view.status.order
      .filter((id): id is `mac:${string}` => id !== 'cloud')
      .toSorted()
      .map((id, index) => [id, index + 1])
  )

  const destinations = view.status.order.flatMap(id => {
    const entry = view.status!.destinations[id]

    if (!entry) {
      return []
    }

    const kind = id === 'cloud' ? ('cloud' as const) : ('mac' as const)

    return [{
      id,
      kind,
      macOrdinal: kind === 'mac' ? (macOrdinals.get(id as `mac:${string}`) ?? null) : null,
      current: view.status!.current === id,
      desired: view.status!.desired === id
    }]
  })

  const chosen =
    destinations.find(destination => destination.current) ??
    destinations.find(destination => destination.desired)

  if (!chosen) {
    return undefined
  }

  const copy = Object.hasOwn(ROSTER_LOCALE_COPY, locale) ? ROSTER_LOCALE_COPY[locale as RosterLocale] : ROSTER_LOCALE_COPY.en

  let name: string

  if (chosen.kind === 'cloud') {
    name = copy.cloud
  } else {
    const device = chosen.id.startsWith('mac:') ? view.deviceNames?.[chosen.id.slice('mac:'.length)] : undefined
    const realName = device ? executionDeviceRealName(device) : undefined
    name = device && realName ? (device.thisMac ? `${realName} ${copy.thisMac}` : realName) : copy.mac(chosen.macOrdinal ?? 1)
  }

  return copy.rosterOn(name)
}
