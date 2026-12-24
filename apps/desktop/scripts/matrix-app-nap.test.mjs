import { readFileSync } from 'node:fs'

import { MacPackager } from 'electron-builder'
import { expect, it } from 'vitest'

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))

it.each(['matrix-builder.json', 'matrix-release-builder.json'])(
  '%s disables macOS App Nap in Info.plist so Electron main-process timers and loopback HTTP stay responsive while awake',
  async file => {
    const config = read(file)
    expect(config.mac.extendInfo.NSAppSleepDisabled).toBe(true)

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
    expect(plist.NSAppSleepDisabled).toBe(true)
  }
)
