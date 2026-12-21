import { mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { isMain } from './utils.mjs'

// Compile the native macOS Apple PIM Aqua helper (`atum.apple-mac/1`, native/atum-apple-bridge)
// next to the Matrix bundle, where the builder keeps it outside the archive (asarUnpack), like
// atum-device-key. The embedded Info.plist supplies all 6 TCC usage description strings.
export function stageAtumAppleBridge({ platform = process.platform, arch = process.arch, output } = {}) {
  if (platform !== 'darwin') return
  if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(arch)) {
    throw new Error('apple_bridge_requires_macos_build_host')
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const source = path.join(root, 'native/atum-apple-bridge')
  output ??= path.join(root, 'dist/atum-apple-bridge')
  mkdirSync(path.dirname(output), { recursive: true })
  const result = spawnSync(
    'xcrun',
    [
      'swiftc',
      '-O',
      '-parse-as-library',
      '-target',
      `${arch === 'x64' ? 'x86_64' : 'arm64'}-apple-macosx14.0`,
      '-framework',
      'EventKit',
      '-framework',
      'Contacts',
      '-framework',
      'AppKit',
      '-framework',
      'CoreGraphics',
      '-framework',
      'ApplicationServices',
      '-framework',
      'CryptoKit',
      '-Xlinker',
      '-sectcreate',
      '-Xlinker',
      '__TEXT',
      '-Xlinker',
      '__info_plist',
      '-Xlinker',
      path.join(source, 'Info.plist'),
      path.join(source, 'main.swift'),
      '-o',
      output
    ],
    { encoding: 'utf8' }
  )
  if (result.status !== 0) {
    throw new Error(`apple_bridge_build_failed: ${result.stderr}`)
  }
  return output
}

if (isMain(import.meta.url)) {
  const index = process.argv.indexOf('--output')
  stageAtumAppleBridge(index > 0 ? { output: path.resolve(process.argv[index + 1]) } : {})
}
