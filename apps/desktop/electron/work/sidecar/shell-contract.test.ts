import { describe, expect, it } from 'vitest'

import shellConstants from '../../../../../packages/atum-kit/dist/atum-shell.json'
import { MATRIX_WINDOW_VIBRANCY, matrixWindowVibrancy } from '../../matrix/window'

import {
  readWorkShellMaterial,
  WORK_SHELL_MATERIAL_ARGUMENT,
  WORK_SHELL_MATERIALS,
  workShellInfo,
  workShellMaterialArgument
} from './shell-contract'

describe('Work shell metadata (REQ-WORK-CHATS-UNIFIED-SHELL-01 S1)', () => {
  it("speaks the Kit shell's material vocabulary, whose vibrancy value is the Matrix window's material", () => {
    expect(WORK_SHELL_MATERIALS).toEqual(['sidebar', 'opaque'])
    expect(shellConstants.material.values).toEqual({ vibrancy: MATRIX_WINDOW_VIBRANCY, opaque: 'opaque' })
    // The desktop writes the same value to the attribute the shared sheet reads (index.html).
    expect(shellConstants.material.attribute).toBe('data-atum-vibrancy')
  })

  it('round-trips the material main hands the guest, and falls back to opaque on anything else', () => {
    expect(readWorkShellMaterial([workShellMaterialArgument('sidebar')])).toBe('sidebar')
    expect(readWorkShellMaterial(['electron', workShellMaterialArgument('opaque')])).toBe('opaque')
    expect(readWorkShellMaterial([])).toBe('opaque')
    expect(readWorkShellMaterial([`${WORK_SHELL_MATERIAL_ARGUMENT}under-window`])).toBe('opaque')
    expect(readWorkShellMaterial([`${WORK_SHELL_MATERIAL_ARGUMENT}`])).toBe('opaque')
    expect(workShellMaterialArgument('bogus' as never)).toBe(`${WORK_SHELL_MATERIAL_ARGUMENT}opaque`)
  })

  it('maps the Matrix window material per platform', () => {
    expect(matrixWindowVibrancy('darwin')).toBe('sidebar')
    expect(matrixWindowVibrancy('win32')).toBeUndefined()
    expect(matrixWindowVibrancy('linux')).toBeUndefined()
  })

  it('is a frozen { version, material } pair carrying the Kit contract version', () => {
    const info = workShellInfo([workShellMaterialArgument('sidebar')])

    expect(info).toEqual({ version: shellConstants.version, material: 'sidebar' })
    expect(Object.keys(info)).toEqual(['version', 'material'])
    expect(Object.isFrozen(info)).toBe(true)
    expect(Number.isInteger(info.version)).toBe(true)
  })
})
