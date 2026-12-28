import type { AppDescriptor } from '../../../shared/app-catalog'

import { appBotOutcomeText } from './outcomes'

export function AppBotOutcomeText({
  app,
  code,
  descriptor,
  locale
}: {
  app?: string
  code: string | null
  descriptor?: AppDescriptor
  locale: string
}) {
  return <>{appBotOutcomeText(locale, code, app, descriptor)}</>
}
