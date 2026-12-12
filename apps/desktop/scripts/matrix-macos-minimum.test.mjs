import { readFileSync } from 'node:fs'
import { MacPackager } from 'electron-builder'
import { expect, it } from 'vitest'

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))
const { scripts } = read('package.json')

it.each([
  ['pack', 'matrix:pack', 'matrix-builder.json'],
  ['package', 'dist', 'matrix-release-builder.json']
])('npm run %s declares the macOS minimum required by PM Node', async (command, alias, file) => {
  expect(scripts[alias]).toBe(`npm run ${command}`)
  expect(scripts[command]).toContain(`electron-builder --config ${file}`)
  const config = read(file)
  expect(config.mac.minimumSystemVersion).toBe('13.5')

  // Use the builder's actual plist merge, including any later mac.extendInfo override.
  const plist = {}
  await MacPackager.prototype.applyCommonInfo.call(
    {
      config,
      platformSpecificBuildOptions: config.mac,
      appInfo: { productFilename: config.executableName, productName: config.productName },
      getIconPath: async () => null
    },
    plist,
    'Contents'
  )
  expect(plist.LSMinimumSystemVersion).toBe('13.5')
})
