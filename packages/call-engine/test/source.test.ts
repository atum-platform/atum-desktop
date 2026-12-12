/**
 * T8.9 source checks: the call engine carries no Matrix runtime code (types only), never logs
 * or persists anything, and never uses LiveKit's shared-key provider.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const sources = readdirSync(path.join(root, 'src'))
  .filter(name => name.endsWith('.ts'))
  // Code only: comments may name what the code deliberately avoids.
  .map(name => ({
    name,
    text: readFileSync(path.join(root, 'src', name), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//gu, '')
      .replace(/^\s*\/\/.*$/gmu, '')
  }))

describe('T8.9 call-engine sources', () => {
  it('has sources to check', () => {
    expect(sources.map(s => s.name)).toEqual(expect.arrayContaining(['engine.ts', 'key-channel.ts', 'key-provider.ts']))
  })

  it('imports matrix-js-sdk for types only, if at all', () => {
    for (const { name, text } of sources) {
      for (const line of text.split('\n').filter(l => /matrix-js-sdk|matrix-sdk-crypto/u.test(l))) {
        expect(`${name}: ${line.trim()}`).toMatch(/:\s*import type .* from ['"]matrix-js-sdk/u)
      }

      expect(text, name).not.toMatch(/(require|import)\(\s*['"]matrix-js-sdk/u)
    }

    const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
    expect(Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })).toEqual(['livekit-client'])
  })

  it('pins livekit-client exactly', () => {
    const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
    expect(manifest.dependencies['livekit-client']).toMatch(/^\d+\.\d+\.\d+$/u)
  })

  it('never logs, persists, or uses the shared-key provider', () => {
    for (const { name, text } of sources) {
      expect(text, name).not.toMatch(/\bconsole\.|localStorage|sessionStorage|indexedDB|ExternalE2EEKeyProvider\(|sharedKey:\s*true/u)
    }
  })
})
