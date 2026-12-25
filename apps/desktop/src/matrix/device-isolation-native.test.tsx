import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixCommand, MatrixSnapshot } from '../../shared/matrix'

import { MatrixPeerIdentityPanel } from './peer-identity-panel'

const identity = { userId: '@owner:test', deviceId: 'OWNER' }
const snapshot = (extra: Partial<MatrixSnapshot> = {}): MatrixSnapshot => ({
  state: 'ready',
  identity,
  rooms: [
    { id: '!room:test', name: 'Group', membership: 'join', encrypted: true },
    { id: '!old:test', name: 'Old', membership: 'join', encrypted: true }
  ],
  roomId: null,
  messages: [],
  error: null,
  ...extra
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'atumMatrix')
})
function bridge(
  command: ReturnType<typeof vi.fn<(command: MatrixCommand) => Promise<unknown>>> = vi.fn(
    async (): Promise<unknown> => null
  )
) {
  Object.assign(window, { atumMatrix: { command } })
  return command
}

it('displays SDK changed and lost-verification facts distinctly and only asks native to act', async () => {
  const command = bridge(
    vi.fn(async command =>
      command.kind === 'peerIdentity' && command.action === 'read' ? 'verification_required' : null
    )
  )
  const s = snapshot({
    roomId: '!room:test',
    members: [{ userId: '@peer:test', name: 'Friend', membership: 'join', canRemove: false }]
  })
  render(
    <I18nProvider configClient={null} initialLocale="en">
      <MatrixPeerIdentityPanel snapshot={s} />
    </I18nProvider>
  )
  await screen.findByText('Review Friend’s identity before sending again.')
  expect(screen.queryByText('Friend has a new identity. Review it before sending.')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Review identity' }))
  await waitFor(() =>
    expect(command).toHaveBeenCalledWith({
      kind: 'peerIdentity',
      identity,
      roomId: '!room:test',
      userId: '@peer:test',
      action: 'review'
    })
  )
  expect(command.mock.calls.every(([input]) => input.kind === 'peerIdentity')).toBe(true)
})

it('drops a delayed peer read after switching accounts or rooms', async () => {
  let resolve!: (value: unknown) => void
  bridge(
    vi.fn(
      () =>
        new Promise(done => {
          resolve = done
        })
    )
  )
  const s = snapshot({
    roomId: '!old:test',
    members: [{ userId: '@peer:test', name: 'Old friend', membership: 'join', canRemove: false }]
  })
  const element = (value: MatrixSnapshot) => (
    <I18nProvider configClient={null} initialLocale="en">
      <MatrixPeerIdentityPanel snapshot={value} />
    </I18nProvider>
  )
  const rendered = render(element(s))
  rendered.rerender(element(snapshot({ identity: { userId: '@new:test', deviceId: 'NEW' } })))
  await act(async () => resolve('changed'))
  expect(screen.queryByRole('button', { name: 'Review identity' })).toBeNull()
})
