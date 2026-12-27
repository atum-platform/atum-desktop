import { configure } from '@testing-library/react'

import { TRANSLATIONS } from './src/i18n/catalog'
import { registerTranslationsForTest } from './src/i18n/loader'

// Register all 5 desktop locale catalogs synchronously for Vitest suites so
// synchronous UI and runtime translation assertions stay deterministic.
registerTranslationsForTest(TRANSLATIONS)

// React 19 + Testing Library 16: opt into the act environment so render(),
// fireEvent(), and findBy* queries automatically flush state updates without
// spurious "not wrapped in act(...)" warnings.
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// findBy*/waitFor default to a 1000ms deadline — too tight for async-heavy
// panels (radix menus, refetch chains) when the full suite runs under xdist
// CPU contention in CI. Success still resolves the instant the node appears;
// the wider deadline only absorbs a starved runner, killing timing flakes.
configure({ asyncUtilTimeout: 5000 })

// Team space keeps a durable last-known-good copy of the company directory and channel lists
// (storage + module-level atoms). Reset it per test so one test's companies never seed the next.
// The stores load once here so the reset itself is synchronous and never delays teardown.
if (typeof window !== 'undefined') {
  const { afterEach } = await import('vitest')

  const [
    { $companyDirectories },
    { $companyChannels },
    { resetMatrixHandleContactsForTest },
    { resetAgentPlansForTests },
    { forgetMatrixModelNames, rememberMatrixModelNames },
    { resetModelNamesForTests }
  ] = await Promise.all([
    import('./src/matrix/team-space/directory-store'),
    import('./src/matrix/team-space/channels-store'),
    import('./src/matrix/person-handle-contacts'),
    import('./src/matrix/agent-plans-store'),
    import('./shared/matrix-models'),
    import('./src/matrix/model-names')
  ])

  // Atum's aliases have no built-in names: a running window learns them from the cloud offer.
  // Window tests start as if an offer had named them as the vendored policy map serves them;
  // a test of the not-yet-known state forgets them, and the next test starts named again.
  const seedModelNames = () => {
    resetModelNamesForTests()
    forgetMatrixModelNames()
    rememberMatrixModelNames([
      { alias: 'nguyet-thuc', name: 'GPT-6 Luna' },
      { alias: 'nhat-thuc', name: 'GPT-6.1 Sol' }
    ])
  }

  seedModelNames()
  afterEach(() => {
    seedModelNames()
    const names = typeof window === 'undefined' ? undefined : window.localStorage
    names?.removeItem('atum.matrix.model-names.v2')
    names?.removeItem('atum.matrix.agent-model-labels.v2')
    names?.removeItem('atum.matrix.agent-model-bootstrap.v1')
    // Some suites delete or stub `window` mid-test; only touch storage that is still there.
    const storage = typeof window === 'undefined' ? undefined : window.localStorage
    for (const key of storage ? Object.keys(storage) : []) {
      if (key.startsWith('atum.team-space.directory.v1:') || key.startsWith('atum.team-space.channels.v1:') ||
        key === 'atum.team-space.cache-account.v1') {
        storage?.removeItem(key)
      }
    }
    $companyDirectories.set({})
    $companyChannels.set({})
    // The handle-contacts resolver pools asks on a timer: a read queued in one test must never
    // reach the next test's bridge.
    resetMatrixHandleContactsForTest()
    // Mac-plan views are shared per account and agent across pickers; never carry one into the next test.
    resetAgentPlansForTests()
  })
}

// Base UI observes native transitions to know when to release popup state.
// jsdom has no Web Animations API.
if (typeof Element !== 'undefined' && !Element.prototype.getAnimations) {
  Element.prototype.getAnimations = () => []
}
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {}
}
