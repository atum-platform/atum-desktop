import { render } from '@testing-library/react'
import { vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { WaveACommand } from '../../../../shared/matrix-team-space-board-wave-a'

import { TeamSpaceBoard, type TeamSpaceBoardProps } from './board'
import type { WaveAClient } from './client'
import { COMPANY, waveAMemoryServer } from './memory-server'

export { approval, BOT, COMPANY, id, waveCard } from './memory-server'

/** The memory server with its calls spied, for assertions. */
export function waveAServer(seed: Parameters<typeof waveAMemoryServer>[0]) {
  const server = waveAMemoryServer(seed)
  const call = vi.fn((command: WaveACommand) => server.call(command))

  return { ...server, call, client: { call } as unknown as WaveAClient }
}

/** The workspace scope the board renders under (account + company); selection and availability key on it. */
export const SCOPE = `scope-${COMPANY}`

export const members = [
  { memberRef: 'member-lan', displayName: 'Lan' },
  { memberRef: 'member-minh', displayName: 'Minh' }
]

export function renderBoard({ locale = 'en', ...props }: Partial<TeamSpaceBoardProps> & { client?: WaveAClient; locale?: string } = {}) {
  return render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <TeamSpaceBoard
        companyId={COMPANY}
        members={members}
        projects={[]}
        scope={SCOPE}
        viewerManages
        viewerMemberRef="member-lan"
        {...props}
      />
    </I18nProvider>
  )
}
