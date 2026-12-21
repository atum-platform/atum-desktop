import { join } from 'node:path'

/**
 * Where lane R keeps its state. Everything here lives under the account's
 * `work` directory and OUTSIDE T3's home (`work/server`), so a SQLite restore
 * can never roll it back. The home layout is lane S's (`sidecar/process.ts`);
 * `WorkSession` asserts at runtime that a live incarnation's home equals
 * `paths.home`.
 */
export interface WorkSessionAccount {
  key: string
  generation: number
  root: string
}

export interface WorkSessionPaths {
  work: string
  /** T3CODE_HOME of the account's Work server. */
  home: string
  userdata: string
  database: string
  signingKey: string
  /** Durable "auth reset pending" marker (records restore completion). */
  marker: string
  /** Durable stable loopback port record for this account (`work/port.json`). */
  port: string
  /** Durable view-state recovery import marker (`work/view-state-import.json`). */
  viewStateImport: string
  /** Durable allowlisted view-state JSON mirror (`work/view-state.json`). */
  viewStateMirror: string
  update: string
  updateState: string
  snapshot: string
}

export const workAccountRoot = (userData: string, accountKey: string) => join(userData, 'work-accounts', accountKey.slice(0, 32))

export function workSessionPaths(account: Pick<WorkSessionAccount, 'root'>): WorkSessionPaths {
  const work = join(account.root, 'work')
  const home = join(work, 'server')
  const userdata = join(home, 'userdata')
  const update = join(work, 'update')

  return {
    work,
    home,
    userdata,
    database: join(userdata, 'statev2.sqlite'),
    signingKey: join(userdata, 'secrets', 'server-signing-key.bin'),
    marker: join(work, 'auth-reset.json'),
    port: join(work, 'port.json'),
    viewStateImport: join(work, 'view-state-import.json'),
    viewStateMirror: join(work, 'view-state.json'),
    update,
    updateState: join(update, 'state.json'),
    snapshot: join(update, 'snapshot')
  }
}

export function partitionFor(accountKey: string): string {
  return `persist:atum-work-${accountKey}`
}
