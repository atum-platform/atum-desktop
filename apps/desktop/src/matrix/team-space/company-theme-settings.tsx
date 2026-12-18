import { useState } from 'react'

import { Button } from '@/components/ui/button'

import { useTeamSpaceLayoutCopy } from './layout-copy'
import { logoSwatches, type WorkspaceThemeControl } from './workspace-theme'

/** Owner/admin only (the caller gates it): the current accent, Match company logo, and Reset. */
export function CompanyThemeSettings({ control, logoUrl }: { control: WorkspaceThemeControl; logoUrl?: string }) {
  const copy = useTeamSpaceLayoutCopy()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; alert?: true }>()
  const { theme } = control

  // An older server (no theme route) shows nothing to change.
  if (!theme) {return null}

  const run = async (action: 'set' | 'reset') => {
    setBusy(true)
    setNotice(undefined)

    try {
      // A logo with no distinct color still saves: the server keeps the workspace neutral.
      const swatches = action === 'set' && logoUrl ? await logoSwatches(logoUrl) : []
      const outcome = await control.write(action === 'set' ? { action, swatches, selection: 0 } : { action })

      setNotice(outcome === 'saved'
        ? { text: action === 'reset' ? copy.themeResetSaved : swatches.length ? copy.themeSaved : copy.themeNoColor }
        : { text: { forbidden: copy.themeForbidden, conflict: copy.themeConflict, failed: copy.themeFailed }[outcome], alert: true })
    } catch {
      setNotice({ text: copy.themeFailed, alert: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="grid gap-2" data-matrix-company-theme-settings>
      <h3 className="text-(length:--atum-t-title) font-semibold text-(--atum-ink)">{copy.themeTitle}</h3>
      <p className="text-sm text-(--atum-ink-muted)">{copy.themeBody}</p>
      <p className="text-sm text-(--atum-ink)" data-theme-state={theme.state}>
        {theme.state === 'derived' ? copy.themeDerived : theme.state === 'off' ? copy.themeOff : copy.themeNeutral}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy || !logoUrl} onClick={() => void run('set')}>{copy.themeApply}</Button>
        <Button disabled={busy} onClick={() => void run('reset')} variant="secondary">{copy.themeReset}</Button>
      </div>
      {notice && <p className={`text-sm ${notice.alert ? 'text-destructive' : 'text-(--atum-ink-muted)'}`}
        role={notice.alert ? 'alert' : 'status'}>{notice.text}</p>}
    </section>
  )
}
