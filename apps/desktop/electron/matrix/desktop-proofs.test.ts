import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

import { expect, it } from 'vitest'

// These scripts import desktop code outside the TypeScript project, including
// a group proof whose entry point is constructed at runtime by esbuild.
const desktop = resolve(import.meta.dirname, '../..')

it('runs the group handoff and correction proof against this desktop', () => {
  const output = execFileSync(process.execPath, ['electron/matrix/groups/floor-proof.mjs', desktop], {
    cwd: desktop, encoding: 'utf8'
  })
  expect(JSON.parse(output)).toMatchObject({ handoffBackToFirstAgent: true, correctedRunningTurns: 2 })
})

it('passes public hiring descriptors to the Python validator without private instructions', () => {
  const output = execFileSync(process.execPath, ['scripts/verify-hiring-task-seam.mjs'], {
    cwd: resolve(desktop, '../..'),
    encoding: 'utf8',
    env: {
      ...process.env,
      PYTHON: process.env.ATUM_SYNC_PYTHON || process.env.HERMES_PYTHON || process.env.PYTHON || 'python3'
    }
  })
  expect(output).toContain('PASS ordinary employee and selected-skill task descriptors')
})
