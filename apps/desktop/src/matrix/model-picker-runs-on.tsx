import { useState } from 'react'

import { AtumSegmented } from '@/components/ui/atum-segmented'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { type Locale, useI18n } from '@/i18n'

import type { MatrixAgentServed } from '../../shared/matrix-agent-served'
import type { WorkRelayMachine } from '../../shared/matrix-work-relay'

/**
 * The model picker's "Runs on" row (Mac choice, 2026-12-03; DESIGN §1.1): which of the owner's Macs
 * a plan runs on. Automatic is the default (the platform's ranked Macs, best online first) and
 * says which Mac that is now. An asleep Mac is dimmed but stays selectable: a turn meant for it
 * answers from the cloud with an honest line. Two or three Macs are a segmented control; four or
 * more a pop-up button. Shown only for a plan with two or more Macs serving it; with one there is
 * nothing to choose. Short, honest copy; never a cost.
 */
interface RunsOnCopy {
  runsOn: string
  automatic: string
  now: (mac: string) => string
  asleep: string
  aMac: string
  failed: string
}

const COPY: Record<Locale, RunsOnCopy> = {
  en: {
    runsOn: 'Runs on',
    automatic: 'Automatic',
    now: mac => `Now: ${mac}`,
    asleep: 'asleep',
    aMac: 'Mac',
    failed: 'Couldn’t change the Mac. Try again.'
  },
  vi: {
    runsOn: 'Chạy trên',
    automatic: 'Tự động',
    now: mac => `Hiện tại: ${mac}`,
    asleep: 'đang ngủ',
    aMac: 'Mac',
    failed: 'Chưa đổi được máy Mac. Hãy thử lại.'
  },
  ja: {
    runsOn: '実行する Mac',
    automatic: '自動',
    now: mac => `現在: ${mac}`,
    asleep: 'スリープ中',
    aMac: 'Mac',
    failed: 'Mac を変更できませんでした。もう一度お試しください。'
  },
  zh: {
    runsOn: '运行于',
    automatic: '自动',
    now: mac => `当前：${mac}`,
    asleep: '睡眠中',
    aMac: 'Mac',
    failed: '未能更换 Mac，请重试。'
  },
  'zh-hant': {
    runsOn: '執行於',
    automatic: '自動',
    now: mac => `目前：${mac}`,
    asleep: '睡眠中',
    aMac: 'Mac',
    failed: '無法更換 Mac，請再試一次。'
  }
}

export function runsOnCopy(locale: Locale): RunsOnCopy {
  return COPY[locale]
}

const AUTOMATIC = 'automatic'

/** Segments up to this many Macs; more become a pop-up button with the same items. */
export const RUNS_ON_SEGMENTED_MAX = 3

/**
 * The Mac Automatic runs on now, by name: the one that served the agent's latest turn (agent-turns/1.7), else the
 * first online Mac serving the model in the platform's order. Undefined when neither names one.
 */
export function runsOnNow(
  macs: readonly WorkRelayMachine[] | undefined,
  model: string,
  served: MatrixAgentServed | undefined
): string | undefined {
  const list = macs ?? []
  const servedMac = served?.place === 'mac' ? list.find(mac => mac.id === served.deviceServiceId) : undefined
  const mac = servedMac ?? list.find(each => each.online && (!each.models || each.models.includes(model)))

  return mac?.name || undefined
}

/** The row shows only with a real choice: two or more Macs serving the plan. */
export function runsOnShown(macs: readonly WorkRelayMachine[] | undefined): macs is readonly WorkRelayMachine[] {
  return (macs?.length ?? 0) >= 2
}

export interface ModelPickerRunsOnProps {
  /** The plan's Macs in the platform's Automatic order. */
  macs: readonly WorkRelayMachine[]
  /** The chosen Mac's device service id; undefined is Automatic. */
  chosen: string | undefined
  /** The Mac Automatic runs on now (its latest turn's, else the first online), for the caption. */
  now?: string
  disabled?: boolean
  /** Writes the choice (`null` is Automatic); a rejection shows the row's one failure line. */
  onChoose(mac: string | null): Promise<void>
}

export function ModelPickerRunsOn({ macs, chosen, now, disabled = false, onChoose }: ModelPickerRunsOnProps) {
  const { locale } = useI18n()
  const copy = COPY[locale]
  // The pick shows at once; the server's answer (the shared plan entry) takes over when it lands.
  const [pending, setPending] = useState<string | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const shownChosen = pending === undefined ? chosen : pending ?? undefined
  const known = shownChosen && macs.some(mac => mac.id === shownChosen) ? shownChosen : undefined
  const value = known ?? AUTOMATIC

  const choose = (next: string) => {
    const mac = next === AUTOMATIC ? null : next

    if ((mac ?? undefined) === shownChosen || pending !== undefined) {
      return
    }

    setFailed(false)
    setPending(mac)
    void onChoose(mac).then(
      () => setPending(undefined),
      () => {
        setPending(undefined)
        setFailed(true)
      }
    )
  }

  const name = (mac: WorkRelayMachine) => mac.name || copy.aMac
  const busy = disabled || pending !== undefined

  return (
    <div className="shrink-0 px-(--mp-search-x) pt-2" data-matrix-model-runs-on>
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="min-w-[3.5rem] shrink-0 text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.runsOn}</span>
        {macs.length <= RUNS_ON_SEGMENTED_MAX ? (
          <AtumSegmented
            disabled={busy}
            label={copy.runsOn}
            onChange={choose}
            options={[
              { id: AUTOMATIC, label: copy.automatic },
              // Asleep: dimmed with a small label, still selectable (DESIGN §1.1).
              ...macs.map(mac => ({ id: mac.id, label: name(mac), ...(mac.online ? {} : { badge: copy.asleep, dimmed: true }) }))
            ]}
            value={value}
          />
        ) : (
          <Select disabled={busy} onValueChange={choose} value={value}>
            <SelectTrigger aria-label={copy.runsOn} className="h-8 min-w-0 flex-1" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTOMATIC}>{copy.automatic}</SelectItem>
              {macs.map(mac => (
                <SelectItem key={mac.id} value={mac.id}>
                  <span className={mac.online ? undefined : 'text-(--atum-ink-faint)'}>
                    {name(mac)}
                    {!mac.online && ` · ${copy.asleep}`}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {value === AUTOMATIC && now && (
        <p className="mt-0.5 ps-[calc(3.5rem+0.625rem)] text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-matrix-model-runs-on-now>
          {copy.now(now)}
        </p>
      )}
      {failed && (
        <p className="mt-0.5 text-(length:--atum-t-caption) text-(--atum-danger)" data-matrix-model-runs-on-failed role="alert">
          {copy.failed}
        </p>
      )}
    </div>
  )
}
