import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, it } from 'vitest'

import { MATRIX_MODEL_LINEUP, matrixPlainModelName } from './matrix-models'

// The ACP inventory reads no live offer, so it names Atum's aliases as the vendored policy map does.
const POLICY = JSON.parse(
  readFileSync(resolve(__dirname, '../../../packages/device-protocol/fixtures/model-choice-v1.5/fixtures/policy-map.json'), 'utf8')
) as { models: { alias: string; providerModel: string }[] }

it('names every selectable Work model by the plain name of what it serves and preserves unknown provider labels', () => {
  const output = execFileSync('python3', ['-I', '-B', '-c', `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('model_labels', sys.argv[1])
labels = importlib.util.module_from_spec(spec)
spec.loader.exec_module(labels)
print(json.dumps([labels.model_display_name('atum-managed', model, model) for model in sys.argv[2:]]))
assert labels.model_display_name('other', 'nguyet-thuc', 'Other model') == 'Other model'
assert labels.model_display_name('atum-managed', 'future', 'Future model') == 'Future model'
` , resolve(__dirname, '../../../acp_adapter/model_labels.py'), ...MATRIX_MODEL_LINEUP.map(row => row.id)], { encoding: 'utf8' })

  expect(JSON.parse(output)).toEqual(
    MATRIX_MODEL_LINEUP.map(row => matrixPlainModelName(POLICY.models.find(each => each.alias === row.id)?.providerModel))
  )
})
