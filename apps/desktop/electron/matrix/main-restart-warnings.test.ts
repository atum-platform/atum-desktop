import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// Owner ruling 2026-12-12, "T3 never blocks Restart": the wiring in main.ts that the unit tests of restart-refusal.ts,
// runtime-drain.ts, t3-updates/service.ts and the window rely on. Read as text: main.ts cannot be imported in a test.
const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8')
const service = readFileSync(new URL('../t3-updates/service.ts', import.meta.url), 'utf8')

describe('restart to update in main.ts', () => {
  it('prepares through prepareUpdateRestart, so open work is a warning and Restart anyway goes ahead', () => {
    expect(main).toMatch(/workUpdate = await prepareUpdateRestart\(\{[\s\S]{0,600}\}, anyway, phase\)/u)
    expect(main).toContain('prepareWork: async allowTerminal => await work?.prepareUpdate(stage.preparedResources(), allowTerminal)')
    // No per-item refusal survives: a terminal, a download or the agent browser never throws on its own.
    expect(main).not.toMatch(/RESTART_REFUSAL\.(terminalOpen|browserBusy|browserDownload|documentUnsaved)/u)
  })

  it('holds only for an account write, for a bounded wait, and never under Restart anyway', () => {
    expect(main.match(/anyway \? null : await waitForAccountWrite\(updateRestartRefusal\)/gu)).toHaveLength(2)
    expect(main).toContain('const recheck = swap && !swap.anyway && await waitForAccountWrite(updateRestartRefusal)')
  })

  it('records an unclean shutdown with its named cause, in the form the next launch reads back', () => {
    expect(main).toContain('throw new Error(`update_shutdown_unclean step=${updateShutdownCause}`)')
    expect(service).toContain('/^update_shutdown_unclean step=([a-z_]{1,32})$/u')
    expect(main).toContain('console.warn(`[updates] restart phase=shutdown clean=false cause=${updateShutdownCause}')
  })

  it('the menu offers Restart anyway after a warning and sends it as such', () => {
    expect(main).toContain('if (refusedAnswer.anyway && second.response === 0 && !closing) {void services.restart(version, true)}')
  })
})
