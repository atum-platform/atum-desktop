import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import { I18nProvider } from '@/i18n'

import { companyWorkCopy } from '../company-work-copy'

import { CompanyWorkTeammateError, type CompanyWorkTeammateSource } from './teammate'
import { CompanyWorkTeammatePane } from './teammate-pane'
import { detail, fakeSource, row, summary } from './test-support'

const en = companyWorkCopy('en')

function view(node: ReactNode) {
  return render(<I18nProvider configClient={null} initialLocale="en">{node}</I18nProvider>)
}

function pane(source: CompanyWorkTeammateSource, manages = false) {
  return view(<CompanyWorkTeammatePane copy={en} manages={manages} source={source} />)
}

async function openThread(source: CompanyWorkTeammateSource) {
  pane(source)
  fireEvent.click(await screen.findByRole('button', { name: /Fix settlement race/u }))

  return screen.findByRole('region', { name: 'Fix settlement race' })
}

describe('Company Work teammate pane', () => {
  it('shows the host card with the custody disclosure, the project and the thread list', async () => {
    pane(fakeSource())

    expect(await screen.findByText(en.hostCardTeammateDisclosure)).toBeTruthy()
    expect(screen.getByText('Atlas on Studio Mac')).toBeTruthy()
    expect(screen.getByText(en.hostCardAccessReply)).toBeTruthy()
    expect(screen.getByText('Project: Atlas')).toBeTruthy()
    expect(await screen.findByText('1 thread')).toBeTruthy()
    expect(screen.getByText('Worked for 4m 12s')).toBeTruthy()
    expect(screen.getByText(en.threadStatusWaiting)).toBeTruthy()
  })

  it.each([
    ['empty', fakeSource({ threads: async () => [] }), en.threadListEmptyTitle],
    ['unavailable', fakeSource({ threads: async () => { throw new CompanyWorkTeammateError('unavailable') } }), en.threadListUnavailableTitle],
    ['denied', fakeSource({ threads: async () => { throw new CompanyWorkTeammateError('authority_changed') } }), en.threadListDeniedTitle],
    ['offline', fakeSource({ summary: async () => summary({ host: { state: 'offline', projectName: 'Atlas', hostName: null, custodianName: null, lastSeen: '5 min ago' } }) }), en.threadListOfflineTitle]
  ])('draws the %s thread list state in its own words', async (_name, source, title) => {
    pane(source)
    expect(await screen.findByText(title)).toBeTruthy()
  })

  it.each([
    ['Work off', summary({ workEnabled: false }), en.entryWorkOffTitle],
    ['no host', summary({ host: null }), en.entryNoHostTitle],
    ['not on this project', summary({ projectAccess: 'none_for_you', host: null, callerAuthority: null }), en.projectNotMemberTitle]
  ])('draws the %s entry state', async (_name, value, title) => {
    pane(fakeSource({ summary: async () => value }))
    expect(await screen.findByText(title)).toBeTruthy()
  })

  it.each([
    ['capability_off', en.entryWorkOffTitle],
    ['not_member', en.entryDeniedTitle],
    ['device_not_registered', en.entrySetupMacTitle],
    ['contract_unsupported', en.entryUpdateRequiredTitle],
    ['session_expired', en.errorSessionExpiredTitle],
    ['conflict', en.entryErrorTitle]
  ] as const)('maps a %s summary refusal to its entry state', async (code, title) => {
    pane(fakeSource({ summary: async () => { throw new CompanyWorkTeammateError(code) } }))
    expect(await screen.findByText(title)).toBeTruthy()
  })

  it('attributes the transcript: You, a name, Former member for an erased ref', async () => {
    const thread = await openThread(fakeSource())

    expect(within(thread).getByText('Sent by Bình')).toBeTruthy()
    expect(within(thread).getByText('Sent by Former member')).toBeTruthy()
    expect(within(thread).getByText('Sent by You')).toBeTruthy()
    expect(within(thread).getByText('Waiting for the current run to finish · position 2')).toBeTruthy()
  })

  it('says Unknown member, never Former member, when the roster could not be read', async () => {
    const thread = await openThread(fakeSource({ roster: async () => { throw new Error('roster') } }))

    expect(within(thread).getByText('Sent by Unknown member')).toBeTruthy()
    expect(within(thread).getByText(en.actorRosterUnavailableHint)).toBeTruthy()
  })

  it('offers Deny on an approval with its evidence, Review on host, and never Allow once or Answer', async () => {
    const source = fakeSource()
    const thread = await openThread(source)
    const approval = thread.querySelector('[data-company-work-request="approval"]') as HTMLElement
    const question = thread.querySelector('[data-company-work-request="question"]') as HTMLElement

    expect(within(approval).getByText('pnpm test')).toBeTruthy()
    expect(within(approval).getByText(en.requestReviewOnHostNote)).toBeTruthy()
    expect(within(question).getByText(en.requestQuestionHostOnlyNote)).toBeTruthy()
    expect(within(question).queryByRole('button')).toBeNull()

    const labels = within(thread).getAllByRole('button').map(button => button.textContent ?? '')
    expect(labels.some(label => /allow|approve|answer/iu.test(label))).toBe(false)

    fireEvent.click(within(approval).getByRole('button', { name: en.requestDenyAction }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(en.requestDenyConfirmBody)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: en.requestDenyConfirmAction }))

    await waitFor(() => expect(source.deny).toHaveBeenCalledWith('thr_company_01', 'req_cw_01'))
    expect(await within(approval).findByText(en.requestStatusRecordedPending)).toBeTruthy()
  })

  it('offers Deny even without evidence', async () => {
    const plain = detail()
    const items = plain.items.map(item => item.type === 'request' && item.kind === 'approval' ? { ...item, evidence: undefined } : item)
    const thread = await openThread(fakeSource({ thread: async () => ({ ...plain, items }) }))
    const approval = thread.querySelector('[data-company-work-request="approval"]') as HTMLElement

    expect(approval.querySelector('[data-company-work-request-evidence]')).toBeNull()
    expect(within(approval).getByRole('button', { name: en.requestDenyAction })).toBeTruthy()
  })

  it('says a request was already resolved when the Deny lost the race', async () => {
    const thread = await openThread(fakeSource({ deny: async () => { throw new CompanyWorkTeammateError('already_resolved') } }))
    const approval = thread.querySelector('[data-company-work-request="approval"]') as HTMLElement

    fireEvent.click(within(approval).getByRole('button', { name: en.requestDenyAction }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.requestDenyConfirmAction }))
    expect(await within(approval).findByText(en.requestAlreadyResolvedNotice)).toBeTruthy()
    expect(within(approval).queryByRole('button', { name: en.requestDenyAction })).toBeNull()
  })

  it('is read only for read authority: no Deny, no Stop, a disabled composer', async () => {
    const thread = await openThread(fakeSource({ summary: async () => summary({ callerAuthority: 'read' }) }))

    expect(within(thread).queryByRole('button', { name: en.requestDenyAction })).toBeNull()
    expect(within(thread).queryByRole('button', { name: en.stopRunAction })).toBeNull()
    expect(within(thread).getAllByText(en.requestReadOnlyBadge).length).toBeGreaterThan(0)
    const approval = thread.querySelector('[data-company-work-request="approval"]') as HTMLElement
    expect(within(approval).getByText(en.requestReviewOnHostBadge)).toBeTruthy()
    const composer = within(thread).getByPlaceholderText(en.composerReadOnlyPlaceholder) as HTMLTextAreaElement
    expect(composer.disabled).toBe(true)
  })

  it('sends a reply and shows its queue position', async () => {
    const source = fakeSource()
    const thread = await openThread(source)
    const composer = within(thread).getByPlaceholderText(en.composerPlaceholder)

    fireEvent.change(composer, { target: { value: 'Please also run lint.' } })
    fireEvent.click(within(thread).getByRole('button', { name: en.composerSendAction }))

    await waitFor(() => expect(source.reply).toHaveBeenCalledWith('thr_company_01', 'Please also run lint.'))
    expect(await within(thread).findByText('Queued · position 2')).toBeTruthy()
    expect((composer as HTMLTextAreaElement).value).toBe('')
  })

  it.each([
    ['queue_full', en.replyErrorQueueFull],
    ['rate_limited', en.errorRateLimited],
    ['daily_limit', en.replyErrorDailyLimit],
    ['unavailable', en.replyErrorFailedTextKept]
  ] as const)('keeps the reply text on %s', async (code, message) => {
    const thread = await openThread(fakeSource({ reply: async () => { throw new CompanyWorkTeammateError(code) } }))
    const composer = within(thread).getByPlaceholderText(en.composerPlaceholder) as HTMLTextAreaElement

    fireEvent.change(composer, { target: { value: 'Keep me' } })
    fireEvent.click(within(thread).getByRole('button', { name: en.composerSendAction }))

    expect(await within(thread).findByText(message)).toBeTruthy()
    expect(composer.value).toBe('Keep me')
  })

  it('stops the active run after confirmation, and explains a run that changed', async () => {
    const source = fakeSource()
    const thread = await openThread(source)

    fireEvent.click(within(thread).getByRole('button', { name: en.stopRunAction }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(en.stopRunConfirmBody)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: en.stopRunConfirmAction }))

    await waitFor(() => expect(source.stop).toHaveBeenCalledWith('thr_company_01', 'run_cw_01'))
    expect(await within(thread).findByText(en.stopRunSuccessToast)).toBeTruthy()
  })

  it('reports a changed run instead of stopping the wrong one', async () => {
    const thread = await openThread(fakeSource({ stop: async () => { throw new CompanyWorkTeammateError('run_changed') } }))

    fireEvent.click(within(thread).getByRole('button', { name: en.stopRunAction }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.stopRunConfirmAction }))
    expect(await screen.findByText(en.stopRunChangedNotice)).toBeTruthy()
  })

  it('draws no Stop without an active run', async () => {
    const thread = await openThread(fakeSource({ thread: async () => detail({ activeRunId: null, row: row({ state: 'completed' }) }) }))
    expect(within(thread).queryByRole('button', { name: en.stopRunAction })).toBeNull()
  })

  it('shows a bounded turn diff and refuses one over 1 MiB', async () => {
    const big = 'x'.repeat(1024 * 1024 + 1)
    const source = fakeSource()
    const thread = await openThread(source)

    fireEvent.click(within(thread).getByRole('button', { name: en.diffViewAction }))
    expect(await within(thread).findByText(en.diffSummaryFilesOne)).toBeTruthy()
    expect(within(thread).getByText('src/settlement.ts')).toBeTruthy()
    expect(source.diff).toHaveBeenCalledWith('thr_company_01', 1)

    source.diff.mockResolvedValue({ byteLength: 10, files: [{ path: 'a', additions: 1, deletions: 0 }], diffText: big })
    fireEvent.click(within(thread).getByRole('button', { name: en.diffHideAction }))
    fireEvent.click(within(thread).getByRole('button', { name: en.diffViewAction }))
    expect(await within(thread).findByText(en.diffTooLargeNotice)).toBeTruthy()
  })

  it('marks partial history', async () => {
    const thread = await openThread(fakeSource({ thread: async () => detail({ partial: true }) }))
    expect(within(thread).getByText(en.threadDetailPartialBanner)).toBeTruthy()
  })

  it('clears a thread the person can no longer see', async () => {
    pane(fakeSource({ thread: async () => { throw new CompanyWorkTeammateError('not_available') } }))
    fireEvent.click(await screen.findByRole('button', { name: /Fix settlement race/u }))
    expect(await screen.findByText(en.threadDetailWithdrawnTitle)).toBeTruthy()
  })

  it('reloads once and says so when the view changed underneath', async () => {
    let calls = 0
    const source = fakeSource({
      thread: async () => {
        calls += 1

        if (calls === 1) {
          throw new CompanyWorkTeammateError('view_changed')
        }

        return detail()
      }
    })
    const thread = await openThread(source)
    expect(within(thread).getByText(en.threadDetailReplacedTitle)).toBeTruthy()
  })
})
