import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'

import { MatrixHermesTurnLock } from '../turn-lock'

// The real main.ts functions: a Mac that keeps an agent's home without running it must keep publishing.
const source = ts.createSourceFile(
  'main.ts',
  readFileSync(new URL('../main.ts', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest,
  true
)

function mainCode(context: Record<string, unknown>, helpers: string[]) {
  const declarations: string[] = []

  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name && helpers.includes(node.name.text)) {
      declarations.push(node.getText(source))
    }

    ts.forEachChild(node, visit)
  }

  visit(source)
  expect(declarations).toHaveLength(helpers.length)

  const code = ts.transpileModule(`${declarations.join('\n')}\n({ ${helpers.join(', ')} })`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
  }).outputText

  const sandbox: Record<string, unknown> = { Error }
  Object.defineProperties(sandbox, Object.getOwnPropertyDescriptors(context))

  return runInNewContext(code, sandbox)
}

function fixture(state: 'ready' | 'expired') {
  const identity = { userId: '@owner:test', deviceId: 'DEV', executorId: 'e', principal: 'owner', agentPrincipal: 'a' }
  const enrollment = { state, identity }
  const agent = { role: 'agent-a', closed: false, name: 'A', lock: new MatrixHermesTurnLock() }
  const readMatrixHermesCatalog = vi.fn(async () => ({ raw: true }))

  const main = mainCode(
    {
      closing: false,
      runtime: { profiles: '/profiles' },
      defaultAgent: {},
      assistantSetup: undefined,
      account: { signOutPending: () => false },
      MATRIX_CONNECTED_MODEL_ERRORS: { busy: 'matrix_connected_model_busy' },
      allAgents: () => [agent],
      agentOfRole: () => agent,
      cloudPrincipal: () => 'a',
      enrollmentOf: () => enrollment,
      agentHomeOwnerScope: () => 'account:1',
      agentHermesHome: () => '/profiles/home',
      sharedCodexHere: () => false,
      atumInstructionsForMacHome: () => false,
      readMatrixHermesCatalog,
      MatrixPagesProvidersScope: { fromCatalog: (raw: unknown) => raw },
      matrixModelCatalogFromSnapshot: (snapshot: unknown) => ({ snapshot }),
      withMatrixHermes: vi.fn(),
      placementConnectedModelAgent: vi.fn()
    },
    ['placementConnection', 'sameAgentEnrollment']
  ) as { placementConnection(principal: string, signal: AbortSignal): { refresh(): Promise<unknown> } }

  return { enrollment, identity, main, readMatrixHermesCatalog }
}

describe('a connection read for an agent this Mac keeps', () => {
  it.each(['ready', 'expired'] as const)('reads the profile while its executor is %s', async state => {
    const f = fixture(state)

    await expect(f.main.placementConnection('a', new AbortController().signal).refresh()).resolves.toEqual({
      snapshot: { raw: true }
    })
    expect(f.readMatrixHermesCatalog).toHaveBeenCalledOnce()
  })

  it('discards a read when the enrollment was replaced or withdrawn meanwhile', async () => {
    for (const change of ['replaced', 'withdrawn'] as const) {
      const f = fixture('expired')

      f.readMatrixHermesCatalog.mockImplementationOnce(async () => {
        if (change === 'replaced') {
          f.enrollment.identity = { ...f.identity, executorId: 'other' }
        } else {
          Object.assign(f.enrollment, { state: 'withdrawn', identity: null })
        }

        return { raw: true }
      })

      await expect(f.main.placementConnection('a', new AbortController().signal).refresh()).rejects.toThrow(
        'matrix_connected_model_busy'
      )
    }
  })
})
