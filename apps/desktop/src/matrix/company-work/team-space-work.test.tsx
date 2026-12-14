import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixCompanyWorkBridge } from '../../../shared/company-work/ipc'
import { companySpaceScope, patchCompanySpacePreferences } from '../company-space-store'
import { companyWorkCopy } from '../company-work-copy'
import { CHANNEL_IDS, channelRoom, COMPANY_ID, platform, renderTeamSpace, resetTeamSpace, TestResizeObserver } from '../team-space/test-support'

import { $companyWorkHosts } from './store'
import { custody, fakeBridge, flagOffSnapshot, hostSnapshot } from './test-support'

vi.stubGlobal('ResizeObserver', TestResizeObserver)

const en = companyWorkCopy('en')
const general = { id: CHANNEL_IDS.general, name: 'general', systemKey: 'default' as const, actions: ['update_metadata' as const] }

function install(bridge: MatrixCompanyWorkBridge | undefined) {
  const holder = window as unknown as { atumMatrix?: Record<string, unknown> }
  const previous = holder.atumMatrix
  holder.atumMatrix = { ...(previous ?? {}), companyWork: bridge }

  return () => {
    holder.atumMatrix = previous
  }
}

let restore: (() => void) | undefined

beforeEach(() => {
  resetTeamSpace()
  $companyWorkHosts.set({})
})

afterEach(() => {
  cleanup()
  restore?.()
  restore = undefined
})

async function tabs() {
  const board = await screen.findByRole('tab', { name: 'Board' })

  return within(board.closest('[role="tablist"]') as HTMLElement).getAllByRole('tab').map(tab => tab.textContent)
}

describe('Team Space › Work is default OFF', () => {
  it('draws exactly the Phase 1 pages without the Company Work bridge', async () => {
    restore = install(undefined)
    renderTeamSpace(platform({ channels: [general] }), { rooms: [channelRoom(general.id, general.name)] })

    expect(await tabs()).toEqual(['Chat', 'Board'])
    expect(document.querySelector('[data-company-work-pane]')).toBeNull()
  })

  it('draws exactly the Phase 1 pages when the host reports Company Work off, even with Work remembered', async () => {
    const bridge = fakeBridge(flagOffSnapshot())
    restore = install(bridge)
    patchCompanySpacePreferences(companySpaceScope('account-a', COMPANY_ID), { tab: 'work' })
    renderTeamSpace(platform({ channels: [general] }), { rooms: [channelRoom(general.id, general.name)] })

    await waitFor(() => expect(bridge.hostStatus).toHaveBeenCalledWith(COMPANY_ID))
    expect(await tabs()).toEqual(['Chat', 'Board'])
    expect(screen.queryByRole('tab', { name: en.navTitle })).toBeNull()
    expect(document.querySelector('[data-company-work-pane]')).toBeNull()
    // No cleanup read without custody for this company.
    expect(bridge.cleanupStatus).not.toHaveBeenCalled()
  })

  it('stays hidden for an entitled company while no teammate or designation bridge ships', async () => {
    const bridge = fakeBridge(hostSnapshot())
    restore = install(bridge)
    renderTeamSpace(platform({ channels: [general] }), { rooms: [channelRoom(general.id, general.name)] })

    await waitFor(() => expect(bridge.hostStatus).toHaveBeenCalled())
    expect(await tabs()).toEqual(['Chat', 'Board'])
  })

  it('opens Work for custody recovery on this Mac and finishes the erase there', async () => {
    const pending = hostSnapshot({
      hostMode: 'cleanup_pending',
      custody: { ...custody('erasing'), company: COMPANY_ID },
      cleanup: { status: 'erase_required', pendingTransition: 4, pendingKind: 'erase', hasPendingJournal: false }
    })
    const bridge = fakeBridge(pending)
    restore = install(bridge)
    renderTeamSpace(platform({ channels: [general] }), { rooms: [channelRoom(general.id, general.name)] })

    const work = await screen.findByRole('tab', { name: en.navTitle })
    expect(await tabs()).toEqual(['Chat', 'Board', en.navTitle])
    expect(bridge.cleanupStatus).toHaveBeenCalled()
    fireEvent.click(work)

    const pane = await waitFor(() => {
      const node = document.querySelector('[data-company-work-pane]')
      expect(node).not.toBeNull()

      return node as HTMLElement
    })
    expect(within(pane).getByText(en.paneTitle)).toBeTruthy()
    expect(within(pane).getByText(en.hostModeCleanupPendingTitle)).toBeTruthy()
    // Owners and admins finish the erase; nothing here is a remote approval.
    expect(within(pane).queryByRole('button', { name: /allow|answer/iu })).toBeNull()
  })
})
