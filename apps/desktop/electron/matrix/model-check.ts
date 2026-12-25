import { createHash } from 'node:crypto'

import { matrixFullHermesKey } from './full-hermes'

export const MATRIX_MODEL_CHECK_VERSION = 1

export const matrixModelCheckKey = (executorId: string) => `matrix-model-checked:${executorId}`

export interface MatrixModelCheckStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface MatrixModelCheckContext {
  store: MatrixModelCheckStore
  executorId: string
  build: string
  writes: unknown
  proxy: { baseUrl: string; model: string; apiKey: string }
  readConfig(): Buffer | string
}

const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')

export function matrixModelCheckStamp(context: MatrixModelCheckContext): string {
  const inputs = sha256(
    JSON.stringify([
      MATRIX_MODEL_CHECK_VERSION,
      context.build,
      context.writes,
      context.proxy.baseUrl,
      context.proxy.model,
      sha256(context.proxy.apiKey)
    ])
  )

  return JSON.stringify({ v: MATRIX_MODEL_CHECK_VERSION, inputs, config: sha256(context.readConfig()) })
}

export function matrixModelCheckCurrent(context: MatrixModelCheckContext & { ownModel: boolean }): boolean {
  if (context.ownModel) { return false }

  try {
    const stored = context.store.getItem(matrixModelCheckKey(context.executorId))

    return (
      stored !== null &&
      context.store.getItem(matrixFullHermesKey(context.executorId)) === '1' &&
      stored === matrixModelCheckStamp(context)
    )
  } catch {
    return false
  }
}

export function rememberMatrixModelCheck(
  context: MatrixModelCheckContext & { current: boolean },
  log: (line: string) => void
): void {
  const key = matrixModelCheckKey(context.executorId)

  try {
    if (context.current && context.store.getItem(matrixFullHermesKey(context.executorId)) === '1') {
      context.store.setItem(key, matrixModelCheckStamp(context))
    } else {
      context.store.removeItem(key)
    }
  } catch {
    forgetMatrixModelCheck(context.store, context.executorId)
    log('[Matrix] could not remember the model check; the next launch checks again')
  }
}

export function forgetMatrixModelCheck(store: MatrixModelCheckStore, executorId: string): void {
  try {
    store.removeItem(matrixModelCheckKey(executorId))
  } catch { /* stamp still binds exact profile hash */ }
}

export type MatrixModelCheckRun = 'checked' | 'unchanged'

export async function runMatrixModelCheck(input: {
  context: MatrixModelCheckContext
  ownModel: boolean
  begin(): Promise<{ ready: boolean; atum: boolean }>
  end(): void
  alive(): boolean
  log(line: string): void
}): Promise<MatrixModelCheckRun> {
  if (matrixModelCheckCurrent({ ...input.context, ownModel: input.ownModel })) { return 'unchanged' }

  try {
    const result = await input.begin()

    if (!result.ready) { throw new Error('matrix_setup_failed') }

    if (input.alive()) { rememberMatrixModelCheck({ ...input.context, current: result.atum }, input.log) }

    return 'checked'
  } catch (error) {
    forgetMatrixModelCheck(input.context.store, input.context.executorId)
    throw error
  } finally {
    input.end()
  }
}
