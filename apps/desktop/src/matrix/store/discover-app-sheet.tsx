import type { ReactNode } from 'react'

import { AppCatalogAvatar } from '@/app/atum/app-catalog-presentation'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  preventCloseButtonAutoFocus
} from '@/components/ui/dialog'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { Link, MessageCircle, Shield, Sparkles, Users, X } from '@/lib/icons'

import { type AppDescriptor, appLocalizedCopy } from '../../../shared/app-catalog'
import { appVerificationTier } from '../../../shared/verification'
import { SettingsRow, SettingsSection, SettingsStatus } from '../settings-row'

import { discoverCopy, type DiscoverCopy } from './discover-copy'
import { DiscoverAppName } from './discover-row'
import type { DiscoverAppState } from './discover-sections'
import { matrixStoreCopy } from './store-copy'

/**
 * What an app does, in plain rows, from its catalog entry only (no app has its own copy here):
 * its description, where it answers, what it sees, and whose account it works with.
 */
export function discoverAppFacts(
  app: AppDescriptor,
  locale: string,
  words: DiscoverCopy
): Array<{ id: string; icon: typeof Sparkles; text: string }> {
  const name = appLocalizedCopy(app.name, locale, app.app)
  const description = app.description ? appLocalizedCopy(app.description, locale, '') : ''
  const groups = Boolean(app.bot?.groups) || app.supported_modes.some(mode => mode !== 'direct')
  const chat = Boolean(app.bot) || app.supported_modes.includes('direct')

  return [
    description ? { id: 'description', icon: Sparkles, text: description } : null,
    groups
      ? { id: 'groups', icon: Users, text: words.answersInGroups }
      : chat
        ? { id: 'chat', icon: MessageCircle, text: words.answersInChat }
        : null,
    app.matrix_room_context === 'addressed_only' ? { id: 'addressed', icon: Shield, text: words.seesOnlySent } : null,
    app.link.mode === 'external_account' ? { id: 'account', icon: Link, text: words.usesYourAccount(name) } : null
  ].filter(fact => fact !== null)
}

/** Who stands behind the app, from its verification tier: Atum's own, or a partner Atum vetted. */
function madeBy(app: AppDescriptor, words: DiscoverCopy): string | null {
  const tier = appVerificationTier(app)

  if (tier === 'official' || app.affiliation === 'first_party') {
    return words.madeByAtum
  }

  if (tier === 'verified' || app.affiliation === 'partner') {
    return words.madeByPartner
  }

  return null
}

/**
 * The app's sheet (mockup a-05): its face and line, one primary button (Open chat or Add to Atum,
 * none while it is coming), what it does in plain rows, then the switch and choices that used to
 * sit behind the row's "…", and who made it.
 */
export function DiscoverAppSheet({
  app,
  onOpenChange,
  options,
  primary,
  state
}: {
  app: AppDescriptor | null
  onOpenChange(open: boolean): void
  /** The rows the app's owner controls: Show in sidebar, a new chat or group, removal. */
  options?: ReactNode
  /** The primary action, already labelled for the app's state; absent while it cannot open. */
  primary?: ReactNode
  state: DiscoverAppState | null
}) {
  const { locale, t } = useI18n()
  const words = discoverCopy(locale)

  if (!app || !state) {
    return null
  }

  const name = appLocalizedCopy(app.name, locale, app.app)
  const facts = discoverAppFacts(app, locale, words)
  const maker = madeBy(app, words)

  return (
    <Dialog onOpenChange={onOpenChange} open>
      <DialogContent
        className="atum-store-sheet atum-discover-app-sheet"
        data-discover-app-sheet={app.app_id}
        onOpenAutoFocus={preventCloseButtonAutoFocus}
        showCloseButton={false}
      >
        <Tip label={matrixStoreCopy(locale).close}>
          <DialogClose asChild>
            <button aria-label={matrixStoreCopy(locale).close} className="atum-store-close" data-store-close type="button">
              <X aria-hidden className="size-4" />
            </button>
          </DialogClose>
        </Tip>
        <div className="flex items-center gap-4 pe-8">
          <AppCatalogAvatar app={app} className="atum-discover-sheet-face" locale={locale} tile />
          <div className="min-w-0 flex-1">
            <DialogTitle className="flex min-w-0 items-center gap-1.5">
              <DiscoverAppName app={app} locale={locale} />
            </DialogTitle>
            <DialogDescription className="mt-0.5">
              {app.subtitle ? appLocalizedCopy(app.subtitle, locale, '') : name}
            </DialogDescription>
          </div>
        </div>
        {primary ? (
          <div className="mt-5" data-discover-app-primary>
            {primary}
          </div>
        ) : (
          <p className="mt-5 atum-discover-sheet-state" data-discover-app-state-line>
            {state === 'coming_soon' ? t.surfaces.comingSoon : words.appSection.unavailable}
          </p>
        )}
        {facts.length > 0 && (
          <SettingsSection data-discover-app-facts title={words.whatItDoes(name)}>
            {facts.map(({ icon: Icon, id, text }) => (
              <SettingsRow data-discover-app-fact={id} key={id} lead={<Icon aria-hidden className="size-4" />} title={text} />
            ))}
          </SettingsSection>
        )}
        {(options || maker) && (
          <SettingsSection data-discover-app-options>
            {options}
            {maker && <SettingsRow control={<SettingsStatus>{maker}</SettingsStatus>} title={words.madeBy} />}
          </SettingsSection>
        )}
      </DialogContent>
    </Dialog>
  )
}
