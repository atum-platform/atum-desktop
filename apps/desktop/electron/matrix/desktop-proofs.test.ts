import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

import { expect, it } from 'vitest'

// This script imports desktop code outside the TypeScript project.
const desktop = resolve(import.meta.dirname, '../..')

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
