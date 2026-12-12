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

  it('binds the attempt to its account before any wait, and settles (wait, then owner) after every wait (Sol R1 P1 #2)', () => {
    const admit = main.slice(main.indexOf('admit: async (expectedVersion, attempt) => {'), main.indexOf('admittedUpdate = bound'))

    // The owner is taken before the first wait.
    expect(admit.indexOf('const scope = account?.appScope()')).toBeLessThan(admit.indexOf('await settleRestart(bound, restartWrites)'))
    expect(admit.match(/await settleRestart\(bound, restartWrites\)/gu)).toHaveLength(2)
    // The quit recheck waits first and validates the owner inside settleRestart, after that wait.
    expect(main).toContain('const recheck = swap && await settleRestart(swap, restartWrites)')
    expect(main).not.toMatch(/swap && !swap\.currentOwner\(\)/u)
  })

  it('a sign-in or security write is never bypassed by Restart anyway, at admission or at quit (Sol R1 P1 #1)', () => {
    expect(main).not.toMatch(/anyway \? null : await/u)
    expect(main).not.toMatch(/!swap\.anyway/u)
    expect(main).toContain('securityWrite: Boolean(securityPending || isolationPolicy?.changing || state.security?.recovery === \'working\')')
    expect(main).toContain('securityWork = next.catch(() => {securityFailures++})')
  })

  it('records an unclean shutdown with its named cause, in the form the next launch reads back', () => {
    expect(main).toContain('if (cause) {throw new Error(`update_shutdown_unclean step=${cause}`)}')
    expect(service).toContain('/^update_shutdown_unclean step=([a-z_]{1,32})$/u')
    expect(main).toContain('console.warn(`[updates] restart phase=shutdown clean=false cause=${updateShutdownCause}')
  })

  it('a quit that hits its deadline names the teardown step still running, not `not_drained` (Sol R1 P2)', () => {
    expect(main).toContain("updateTeardownPending = () => steps.find((_, index) => !settled[index])?.[0] ?? 'turn'")
    expect(main).toContain("updateShutdownCause === 'not_drained' ? updateTeardownPending?.() ?? updateShutdownCause : updateShutdownCause")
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
