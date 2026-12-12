import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// Owner ruling 2026-12-12, "T3 never blocks Restart": the wiring in main.ts that the unit tests of restart-refusal.ts,
// runtime-drain.ts, t3-updates/service.ts and the window rely on. Read as text: main.ts cannot be imported in a test.
const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8')
const service = readFileSync(new URL('../t3-updates/service.ts', import.meta.url), 'utf8')

describe('restart to update in main.ts', () => {
  it('prepares through prepareUpdateRestart, so open work is a warning and Restart anyway goes ahead', () => {
    expect(main).toMatch(/workUpdate = await prepareUpdateRestart\(\{[\s\S]{0,800}\}, admitted\.attempt\.anyway, phase\)/u)
    expect(main).toContain('prepareWork: async allowTerminal => await work?.prepareUpdate(stage.preparedResources(), allowTerminal)')
    // Pages and input are judged apart from downloads, so both are named (Sol R1 P2).
    expect(main).toContain('browserIdle: () => matrixConsumerBrowser.canRestartForUpdate({ ignoreDownloads: true })')
    // No per-item refusal survives: a terminal, a download or the agent browser never throws on its own.
    expect(main).not.toMatch(/RESTART_REFUSAL\.(terminalOpen|browserBusy|browserDownload|documentUnsaved)/u)
  })

  it('binds the attempt at the press, and settles (owner, wait, owner) at admission and after every wait (Sol R2 P1 #3)', () => {
    const admit = main.slice(main.indexOf('admit: async (expectedVersion, attempt) => {'), main.indexOf('admittedUpdate = bound'))

    // The binding is the request's, taken at the press (desktop-services.ts `restart`); only an unowned install binds now.
    expect(main).toContain('    restartBinding,\n    admit: async (expectedVersion, attempt) => {')
    expect(admit).toContain('const bound: BoundRestart = { attempt, ...attempt.binding ?? restartBinding() }')
    expect(admit).not.toContain('account?.appScope()')
    expect(admit.indexOf('await admitRestart(bound, restartWrites)')).toBeLessThan(admit.indexOf('await settleRestart(bound, restartWrites)'))
    expect(admit.match(/await settleRestart\(bound, restartWrites\)/gu)).toHaveLength(1)
    // The quit recheck waits first and validates the owner inside settleRestart, after that wait.
    expect(main).toContain('const recheck = swap && await settleRestart(swap, restartWrites)')
    expect(main).not.toMatch(/swap && !swap\.currentOwner\(\)/u)
  })

  it('a sign-in or security write is never bypassed by Restart anyway, at admission or at quit (Sol R1 P1 #1)', () => {
    expect(main).not.toMatch(/anyway \? null : await/u)
    expect(main).not.toMatch(/!swap\.anyway/u)
    expect(main).toContain('securityWrite: Boolean(securityQueue.pending || isolationPolicy?.changing || state.security?.recovery === \'working\')')
    expect(main).toContain('return securityQueue.run(work)')
  })

  it('an update quit defers new security work, and rechecks every security write after the drain (Sol R2 P1 #1)', () => {
    const install = main.slice(main.indexOf('      install: () => new Promise<void>((resolve, reject) => {'), main.indexOf('        app.quit()\n      })'))

    // Latched when the update quit begins, released only when it is refused.
    expect(install).toContain('securityQueue.beginUpdateQuit()')
    expect(install.slice(install.indexOf('refused: (code, open) => {'))).toContain('securityQueue.endUpdateQuit()')
    // Owner-reader cross-signing runs in the same queue, so it is counted and deferred like the rest.
    expect(main).toContain('await serializeSecurity(() => crossSignCurrentOwnerReader({ owner, current }))')
    expect(main).not.toMatch(/^\s*await crossSignCurrentOwnerReader\(/mu)
    // A first Mac's recovery is never begun once the quit began; device isolation refuses a new rebuild.
    const trust = main.slice(main.indexOf('function ensureAgentTrust('), main.indexOf('ownerKey = await ensureMatrixOwnerRecovery({'))

    expect(trust).toContain('if (securityQueue.quitting) {throw new Error(SECURITY_DEFERRED)}')
    expect(main).toContain('if (!isolationPolicy || isolationBusy() || sdkBusy || securityQueue.quitting) {')

    // After the drain and before the SDK stops: the security recheck, and its cause wins over a clean teardown.
    const close = main.slice(main.indexOf('const drained = await drainMatrixRuntimes(allAgents(), {'), main.indexOf("['sdk', timedStop('sdk'"))

    expect(close).toContain('updateSecurityCause = await securityAfterDrain(draining, restartWrites)')
    expect(close.indexOf('securityAfterDrain')).toBeLessThan(close.indexOf('closing = true'))
    expect(main).toContain('const cause = updateSecurityCause ??')
  })

  it('device approval’s cross-signing write goes through the security queue, the comparison does not (Sol R3 P1 #1)', () => {
    const approval = main.slice(main.indexOf('const deviceApproval = new MatrixDeviceApproval({'), main.indexOf('  grantable: () => {'))

    // Held until the SDK settles the write, not until main's 30 s wait times out (§4h).
    expect(approval).toContain('securityCommand(securityQueue, value.kind, settled => humanHost.queue.command(value, timeoutMs, settled))')
    expect(approval).not.toMatch(/humanHost \? humanHost\.queue\.command\(value, timeoutMs\)/u)
  })

  it('the post-drain check skips the install for a changed account too, and names it (Sol R3 P1 #3)', () => {
    expect(main).toContain('let updateSecurityCause: AfterDrainCause | null = null')
    // The cause it returns is what `run` throws, so the next launch says "the active account changed" with Retry.
    expect(main).toContain('const cause = updateSecurityCause ??')
  })

  it('a failed device-isolation rebuild counts as a failed security write (Sol R2 P1 #2)', () => {
    const isolation = main.slice(main.indexOf("if (input.kind === 'deviceIsolation') {"), main.indexOf("if (input.kind === 'peerIdentity') {"))
    const failure = isolation.slice(isolation.indexOf('} catch {'))

    expect(failure.indexOf('securityQueue.failed()')).toBeGreaterThan(-1)
    expect(failure.indexOf('securityQueue.failed()')).toBeLessThan(failure.indexOf("throw new Error('matrix_device_isolation_unavailable')"))
  })

  it('records an unclean shutdown with its named cause, in the form the next launch reads back', () => {
    expect(main).toContain('if (cause) {throw new Error(`update_shutdown_unclean step=${cause}`)}')
    expect(service).toContain('/^update_shutdown_unclean step=([a-z_]{1,32})$/u')
    expect(main).toContain('console.warn(`[updates] restart phase=shutdown clean=false cause=${updateShutdownCause}')
  })

  it('a quit that hits its deadline names the teardown step still running, not `not_drained` (Sol R1 P2)', () => {
    expect(main).toContain("updateTeardownPending = () => steps.find((_, index) => !settled[index])?.[0] ?? 'turn'")
    expect(main).toContain("(updateShutdownCause === 'not_drained' ? updateTeardownPending?.() ?? updateShutdownCause : updateShutdownCause)")
  })

  it('a refused quit releases the editor the document checkpoint locked (Sol R1 P2)', () => {
    const refused = main.slice(main.indexOf('        if (!success) {'), main.indexOf("          return 'retry'"))

    expect(refused).toContain('ui.webContents.send(MATRIX_WINDOW_CHANNELS.documentCloseReleased)')
  })

  it('the menu offers Restart anyway after a warning, and Try again (never anyway) after a write', () => {
    expect(main).toContain('if ((refusedAnswer.anyway || refusedAnswer.retry) && second.response === 0 && !closing) {')
    expect(main).toContain('void services.restart(version, refusedAnswer.anyway)')
  })
})
