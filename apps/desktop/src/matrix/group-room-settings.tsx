import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { Loader } from '@/components/ui/loader'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { Settings } from '@/lib/icons'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { DAILY_TURNS_DEFAULT, effectiveMode, type ParticipationMode, roomBudget } from '../../shared/room-participation'

import { groupAssistantMode, groupAssistantRecipients } from './group-assistants'
import { groupRoomCopy } from './group-room-copy'
import { useGroupRoomPolicy } from './group-room-policy'
import { matrixRosterAgentName } from './roster-model'
import { SettingsRow, SettingsSection } from './settings-row'

export { groupRoomCopy }

export function GroupRoomSettings({ room, snapshot }: { room: MatrixRoom; snapshot: MatrixSnapshot }) {
  const { locale, t } = useI18n()
  const copy = groupRoomCopy(locale)
  const policy = useGroupRoomPolicy(room, snapshot)
  const [open, setOpen] = useState(false)
  const recipients = groupAssistantRecipients(room, snapshot)
  const mode = groupAssistantMode(room, snapshot)

  const budget =
    policy.value &&
    roomBudget({
      now: Date.now(),
      dailyTurns: policy.value.policy.dailyTurns ?? DAILY_TURNS_DEFAULT,
      usage: policy.value.usage
    })

  return (
    <Popover
      onOpenChange={value => {
        setOpen(value)

        if (value) {
          void policy.refresh(true)
        }
      }}
      open={open}
    >
      <Tip label={copy.title}>
        <PopoverTrigger asChild>
          <Button aria-label={copy.title} size="icon-sm" variant="ghost">
            <Settings aria-hidden />
          </Button>
        </PopoverTrigger>
      </Tip>
      <PopoverContent align="end" aria-label={copy.title} className="w-[min(26rem,calc(100vw-2rem))]" role="dialog">
        <SettingsSection foot={budget ? copy.today(budget.turns, budget.cap) : undefined} title={copy.title}>
          {!policy.value ? (
            policy.failed ? (
              <SettingsRow
                control={
                  <Button onClick={() => void policy.refresh(true)} size="sm" variant="textStrong">
                    {copy.retry}
                  </Button>
                }
                title={copy.unavailable}
              />
            ) : (
              <SettingsRow title={<Loader size="sm" />} />
            )
          ) : (
            <>
              {recipients.map(agent => {
                const name = matrixRosterAgentName(agent, t.matrixShell.assistantName)
                const value = effectiveMode({ roomMode: mode, stored: policy.value!.policy.agents[agent.userId]?.mode })

                return (
                  <SettingsRow
                    control={
                      <select
                        aria-label={name}
                        className="atum-settings-select"
                        disabled={policy.pending}
                        onChange={event =>
                          void policy.change({ agentId: agent.userId, mode: event.target.value as ParticipationMode })
                        }
                        value={value}
                      >
                        <option value="off">{copy.off}</option>
                        <option value="addressed">{copy.addressed}</option>
                        {mode === 'meeting' && <option value="joins">{copy.joins}</option>}
                      </select>
                    }
                    key={agent.userId}
                    title={name}
                  />
                )
              })}
              <SettingsRow
                control={
                  <input
                    aria-label={copy.cap}
                    className="atum-input atum-settings-field w-20"
                    defaultValue={budget?.cap}
                    disabled={policy.pending}
                    key={budget?.cap}
                    max={200}
                    min={1}
                    onBlur={event => {
                      const value = event.currentTarget.valueAsNumber

                      if (Number.isSafeInteger(value) && value >= 1 && value <= 200) {
                        if (value !== budget?.cap) {
                          void policy.change({ dailyTurns: value })
                        }
                      } else {
                        event.currentTarget.value = String(budget?.cap ?? DAILY_TURNS_DEFAULT)
                      }
                    }}
                    type="number"
                  />
                }
                title={copy.cap}
              />
              {budget && !budget.allowed && <SettingsRow title={copy.paused} />}
              {policy.failed && (
                <NoticeBand role="alert" tone="failure">
                  {copy.failed}
                </NoticeBand>
              )}
            </>
          )}
        </SettingsSection>
      </PopoverContent>
    </Popover>
  )
}
