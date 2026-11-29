import { afterEach, describe, expect, it, vi } from 'vitest'

import { forgetMatrixModelNames, matrixModelName } from '../../shared/matrix-models'

import {
  matrixCloudManagedSelection,
  MatrixCloudModelChoices,
  type MatrixCloudModelResponse,
  matrixCloudModelView,
  matrixCloudModelWrite,
  parseMatrixCloudModelOffer,
  requestMatrixCloudModelChoice
} from './cloud-model-choice'

const PRINCIPAL = '00000000-0000-4000-8000-bd7662a5eeb4'
const DIGEST = '53c77b31c774170dddd8f94561651d786dced5b0d7b743d9fb92d3f68b6d4e03'

function snapshot(overrides: { offered?: readonly string[]; current?: string; revision?: number } = {}) {
  const offered = overrides.offered ?? ['nguyet-thuc', 'nhat-thuc']

  return {
    profile: 'atum.model-choice/1.1',
    agentPrincipal: PRINCIPAL,
    revision: overrides.revision ?? 3,
    source: 'saved',
    policyVersion: '2026-10-17.1',
    policyDigest: DIGEST,
    choice: { v: 2, source: 'atum', model: overrides.current ?? 'nguyet-thuc', effort: 'medium' },
    models: [
      {
        alias: 'nguyet-thuc',
        displayName: 'Server moniker 1.3',
        providerModel: 'openai/gpt-6-luna',
        contextBudget: 1000000,
        outputBudget: 16384,
        efforts: ['low', 'medium', 'high'],
        defaultEffort: 'medium',
        cost: { currency: 'USD', inputPerMtok: '0.20', outputPerMtok: '0.75', maxTurnMicroProtons: 1 },
        eligibility: { state: 'ready' },
        inputModalities: ['text'],
        supportsTools: true
      },
      {
        alias: 'nhat-thuc',
        displayName: 'Server moniker 1.1',
        providerModel: 'openai/gpt-6.1-sol',
        contextBudget: 120000,
        outputBudget: 16384,
        efforts: ['low', 'medium', 'high'],
        defaultEffort: 'medium',
        cost: { currency: 'USD', inputPerMtok: '2.00', outputPerMtok: '10.00', maxTurnMicroProtons: 1 },
        eligibility: offered.includes('nhat-thuc')
          ? { state: 'ready' }
          : { state: 'unavailable', reason: 'model_not_allowed' },
        inputModalities: ['text'],
        supportsTools: true
      }
    ],
    runtimes: [{ runtime: 'cloud' }],
    grant: { profile: 'atum.model-grant/1', state: 'unavailable', reason: 'model_not_allowed', policyDigest: DIGEST }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  forgetMatrixModelNames()
})

describe('the cloud model-choice offer', () => {
  it('reads the eligible aliases and the choice the server holds, and nothing from a foreign agent', () => {
    const offer = parseMatrixCloudModelOffer(snapshot(), PRINCIPAL)

    expect(offer).toMatchObject({ revision: 3, policyDigest: DIGEST, current: 'nguyet-thuc', effort: 'medium' })
    expect(matrixCloudModelView(offer!)).toMatchObject({
      offered: ['nguyet-thuc', 'nhat-thuc'],
      current: 'nguyet-thuc'
    })
    expect(parseMatrixCloudModelOffer(snapshot(), '00000000-0000-4000-8000-b454f82c5857')).toBeNull()
  })

  it('names Atum’s aliases by the plain name of the model they serve, never the offer’s display name', () => {
    const offer = parseMatrixCloudModelOffer(snapshot(), PRINCIPAL)!

    expect(offer.models.map(row => [row.alias, row.name])).toEqual([
      ['nguyet-thuc', 'GPT-6 Luna'],
      ['nhat-thuc', 'GPT-6.1 Sol']
    ])
    expect(matrixCloudModelView(offer).models?.map(row => row.name)).toEqual(['GPT-6 Luna', 'GPT-6.1 Sol'])
    expect(JSON.stringify(matrixCloudModelView(offer))).not.toContain('moniker')
  })

  it('r2 P3: names no row whose providerModel is malformed or a retired moniker', () => {
    const value = snapshot()
    const rows = value.models as Record<string, unknown>[]

    for (const providerModel of ['atum-managed/nguyet-thuc', 'openai/---', 'openai/Nhật Thực 1.3', 'acme/NHAT_THUC', 'openai//gpt']) {
      rows[0]!.providerModel = providerModel
      rows[1]!.providerModel = 'acme/zeta-3.5-pro'

      const offer = parseMatrixCloudModelOffer(value, PRINCIPAL)!

      expect(offer.models.map(row => row.name), providerModel).toEqual([undefined, 'Zeta 3.5 Pro'])
      expect(matrixCloudModelView(offer).models?.map(row => row.name), providerModel).toEqual([undefined, 'Zeta 3.5 Pro'])
    }
  })

  it('leaves an ineligible alias out of the offer, so its row stays "Sắp có"', () => {
    const offer = parseMatrixCloudModelOffer(snapshot({ offered: ['nguyet-thuc'] }), PRINCIPAL)

    expect(matrixCloudModelView(offer!).offered).toEqual(['nguyet-thuc'])
  })

  it('writes a choice fenced by the offer revision and keeps a level the destination serves', () => {
    const offer = parseMatrixCloudModelOffer(snapshot(), PRINCIPAL)!
    const write = matrixCloudModelWrite(offer, 'nhat-thuc', '00000000-0000-4000-8000-303617b97302')

    expect(write).toEqual({
      profile: 'atum.model-choice/1.1',
      requestId: '00000000-0000-4000-8000-303617b97302',
      expectedRevision: 3,
      policyDigest: DIGEST,
      choice: { v: 2, source: 'atum', model: 'nhat-thuc', effort: 'medium' }
    })
    // An alias the offer does not mark eligible is never written from stale UI.
    expect(
      matrixCloudModelWrite({ ...offer, models: offer.models.map(row => ({ ...row, eligible: false })) }, 'nhat-thuc')
    ).toBeNull()
  })})

/** An OpenRouter shelf row exactly as the platform's 1.1 snapshot carries it (0431 catalog values). */
function shelfRow(alias: string, displayName: string, providerModel: string, cost: [string, string], ready: boolean) {
  return {
    alias,
    displayName,
    providerModel,
    contextBudget: 128000,
    outputBudget: 16384,
    efforts: alias === 'glm' ? ['low', 'high'] : ['low', 'medium', 'high'],
    defaultEffort: 'high',
    cost: { currency: 'USD', inputPerMtok: cost[0], outputPerMtok: cost[1], maxTurnMicroProtons: 1 },
    eligibility: ready ? { state: 'ready' } : { state: 'unavailable', reason: 'model_not_allowed' },
    inputModalities: ['text'],
    supportsTools: true
  }
}

function shelfSnapshot(ready: boolean, current?: string) {
  const base = snapshot(current ? { current } : {})

  return {
    ...base,
    models: [
      ...base.models,
      shelfRow('opus', 'Anthropic: Claude Opus 5.5', 'anthropic/claude-opus-5.5', ['4', '20'], ready),
      shelfRow('glm', 'Z.ai: GLM 5.3 Flash', 'z-ai/glm-5.3-flash', ['0.0335', '0.083'], ready)
    ]
  }
}

describe('the OpenRouter shelf in the offer', () => {
  it('lists no shelf model while the platform keeps the rows inactive (prod after 0431)', () => {
    const view = matrixCloudModelView(parseMatrixCloudModelOffer(shelfSnapshot(false), PRINCIPAL)!)

    expect(view).toMatchObject({ offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nguyet-thuc' })
    expect(view.shelf).toBeUndefined()
  })

  it('lists the active shelf models in the server’s order with their Proton prices, and never Atum’s own', () => {
    const view = matrixCloudModelView(parseMatrixCloudModelOffer(shelfSnapshot(true), PRINCIPAL)!)

    expect(view.offered).toEqual(['nguyet-thuc', 'nhat-thuc', 'opus', 'glm'])
    expect(view.shelf?.map(each => [each.alias, each.name, each.inputProtonsPerMtok, each.outputProtonsPerMtok, each.costly])).toEqual([
      ['opus', 'Claude Opus 5.5', 162_000, 810_000, true],
      ['glm', 'GLM 5.3 Flash', 1356.75, 3361.5, false]
    ])
  })

  it('keeps an active shelf row it cannot price out of the shelf, so no paid model is drawn without a price', () => {
    const raw = shelfSnapshot(true)

    const models = raw.models.map(each =>
      each.alias === 'opus' ? { ...each, cost: { currency: 'USD', maxTurnMicroProtons: 1 } } : each
    )

    const view = matrixCloudModelView(parseMatrixCloudModelOffer({ ...raw, models }, PRINCIPAL)!)

    expect(view.shelf?.map(each => each.alias)).toEqual(['glm'])
  })

  it('r3 P1: names an eligible shelf row by its plain name when its display name is a retired moniker', () => {
    const raw = shelfSnapshot(true)

    const models = [
      ...raw.models,
      shelfRow('gemini', 'Google: Nhật Thực 1.1', 'google/gemini-3-flash', ['0.3', '2.5'], true),
      shelfRow('kimi', 'Moonshot AI: NGUYET_THUC', 'moonshotai/nhat-thuc', ['0.5', '2'], true)
    ]

    const view = matrixCloudModelView(parseMatrixCloudModelOffer({ ...raw, models }, PRINCIPAL)!)

    expect(view.shelf?.map(each => [each.alias, each.name, each.maker.label])).toEqual([
      ['opus', 'Claude Opus 5.5', 'Anthropic'],
      ['glm', 'GLM 5.3 Flash', 'Z.ai'],
      ['gemini', 'Gemini 3 Flash', 'Google']
    ])
    expect(JSON.stringify(view.shelf)).not.toMatch(/Nhật Thực|NGUYET_THUC|nhat-thuc/u)
  })

  it('writes a shelf pick through the same fenced 1.1 body, with the model’s own level', () => {
    const offer = parseMatrixCloudModelOffer(shelfSnapshot(true), PRINCIPAL)!

    expect(matrixCloudModelWrite({ ...offer, effort: undefined }, 'glm', '00000000-0000-4000-8000-303617b97302')).toEqual({
      profile: 'atum.model-choice/1.1',
      requestId: '00000000-0000-4000-8000-303617b97302',
      expectedRevision: 3,
      policyDigest: DIGEST,
      choice: { v: 2, source: 'atum', model: 'glm', effort: 'high' }
    })
    // An inactive shelf row is never written from a stale card.
    expect(matrixCloudModelWrite(parseMatrixCloudModelOffer(shelfSnapshot(false), PRINCIPAL)!, 'opus')).toBeNull()
  })

  it('reads a saved shelf model as the cloud’s current choice', () => {
    expect(matrixCloudModelView(parseMatrixCloudModelOffer(shelfSnapshot(true, 'opus'), PRINCIPAL)!).current).toBe('opus')
  })
})

describe('the owner routes', () => {
  it('GETs the named agent’s models and PUTs its model-choice with the body', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(snapshot()), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(snapshot({ current: 'nhat-thuc' })), { status: 200, headers: { 'content-type': 'application/json' } }))

    vi.stubGlobal('fetch', fetchMock)

    const read = await requestMatrixCloudModelChoice(
      'https://platform.test/api/matrix/v1',
      'token',
      PRINCIPAL,
      'read',
      AbortSignal.timeout(1000)
    )

    const body = matrixCloudModelWrite(parseMatrixCloudModelOffer(read.value, PRINCIPAL)!, 'nhat-thuc', '00000000-0000-4000-8000-303617b97302')!

    const write = await requestMatrixCloudModelChoice(
      'https://platform.test/api/matrix/v1',
      'token',
      PRINCIPAL,
      'write',
      AbortSignal.timeout(1000),
      body
    )

    expect(read.status).toBe(200)
    expect(write.status).toBe(200)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`https://platform.test/api/matrix/v1/agents/${PRINCIPAL}/models`)
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'GET', redirect: 'error' })
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`https://platform.test/api/matrix/v1/agents/${PRINCIPAL}/model-choice`)
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'PUT' })
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toMatchObject({
      choice: { model: 'nhat-thuc' },
      expectedRevision: 3
    })
  })
})

describe('the cached offer', () => {
  function choices(call: (principal: string, action: string) => Promise<MatrixCloudModelResponse>) {
    const model = new MatrixCloudModelChoices({
      scope: () => ({ accountKey: 'account', generation: 1 }),
      call: (principal, action) => call(principal, action),
      changed: () => {}
    })

    model.activate({ accountKey: 'account', generation: 1 })

    return model
  }

  // `refresh` starts a read it does not return; one task turn lets the stub land.
  async function settled(model: MatrixCloudModelChoices) {
    await new Promise(resolve => setTimeout(resolve, 0))

    return model
  }

  it('r2 P4: forgets the names account A’s offers taught when account B signs in', async () => {
    let scope = { accountKey: 'account-a', generation: 1 }

    const model = new MatrixCloudModelChoices({
      scope: () => scope,
      call: async () => ({ status: 200, value: snapshot() }),
      changed: () => {}
    })

    model.activate(scope)
    model.refresh(PRINCIPAL)
    await settled(model)
    expect(matrixModelName('nguyet-thuc')).toBe('GPT-6 Luna')

    scope = { accountKey: 'account-b', generation: 2 }
    model.activate(scope)
    expect(model.view(PRINCIPAL)).toBeUndefined()
    expect(matrixModelName('nguyet-thuc')).toBeUndefined()

    // Signing out forgets them too.
    model.refresh(PRINCIPAL)
    await settled(model)
    expect(matrixModelName('nguyet-thuc')).toBe('GPT-6 Luna')
    model.activate(null)
    expect(matrixModelName('nguyet-thuc')).toBeUndefined()
  })

  it('offers only what a reachable read returns, and nothing when the route is absent', async () => {
    const reachable = choices(async () => ({ status: 200, value: snapshot({ offered: ['nguyet-thuc'] }) }))
    reachable.refresh(PRINCIPAL)
    await settled(reachable)
    expect(reachable.view(PRINCIPAL)).toMatchObject({ offered: ['nguyet-thuc'], current: 'nguyet-thuc' })

    const absent = choices(async () => ({ status: 404, value: null }))
    absent.refresh(PRINCIPAL)
    await settled(absent)
    expect(absent.view(PRINCIPAL)).toBeUndefined()
  })

  it('adopts the server’s snapshot after a write, and keeps no offer after a refusal', async () => {
    const write = vi
      .fn()
      .mockResolvedValueOnce({ status: 200, value: snapshot({ current: 'nhat-thuc' }) })
      .mockResolvedValueOnce({ status: 409, value: { error: 'matrix_409', details: { reason: 'model_unavailable' } } })

    const model = choices(async (_principal, action) =>
      action === 'read' ? { status: 200, value: snapshot() } : write()
    )

    model.refresh(PRINCIPAL)
    await settled(model)

    expect(await model.write(PRINCIPAL, 'nhat-thuc')).toBe(true)
    expect(model.view(PRINCIPAL)).toMatchObject({ offered: ['nguyet-thuc', 'nhat-thuc'], current: 'nhat-thuc' })

    expect(await model.write(PRINCIPAL, 'nguyet-thuc')).toBe(false)
    expect(model.view(PRINCIPAL)).toBeUndefined()
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('falls back when the offer never arrived, without throwing', async () => {
    const model = choices(async () => {
      throw new Error('offline')
    })

    model.refresh(PRINCIPAL)
    await settled(model)
    expect(model.view(PRINCIPAL)).toBeUndefined()
    expect(await model.write(PRINCIPAL, 'nhat-thuc')).toBe(false)
  })

  it('says when a read has answered, so the window loads instead of guessing, and learns the names', async () => {
    const changed = vi.fn()

    const model = new MatrixCloudModelChoices({
      scope: () => ({ accountKey: 'account', generation: 1 }),
      call: async () => ({ status: 200, value: snapshot() }),
      changed
    })

    model.activate({ accountKey: 'account', generation: 1 })
    expect(model.answered(PRINCIPAL)).toBe(false)
    model.refresh(PRINCIPAL)
    expect(model.answered(PRINCIPAL)).toBe(false)
    await settled(model)
    expect(model.answered(PRINCIPAL)).toBe(true)
    expect(changed).toHaveBeenCalled()
    expect(matrixModelName('nguyet-thuc')).toBe('GPT-6 Luna')
    expect(matrixModelName('nhat-thuc')).toBe('GPT-6.1 Sol')

    const offline = choices(async () => {
      throw new Error('offline')
    })

    offline.refresh(PRINCIPAL)
    await settled(offline)
    expect(offline.answered(PRINCIPAL)).toBe(true)
  })

  it('republishes once when the first read finds no offer, so the loading state ends', async () => {
    const changed = vi.fn()

    const model = new MatrixCloudModelChoices({
      scope: () => ({ accountKey: 'account', generation: 1 }),
      call: async () => ({ status: 404, value: null }),
      changed
    })

    model.activate({ accountKey: 'account', generation: 1 })
    model.refresh(PRINCIPAL)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(model.answered(PRINCIPAL)).toBe(true)
    expect(changed).toHaveBeenCalledTimes(1)
  })
})

describe('a pick racing the periodic offer read (owner 2026-11-11: “it keeps switching back”)', () => {
  const NEW_DIGEST = 'ac97cd7649cf0c30c8ed053043048c6c9c067c1ff1af5adb8be5afa7aba12087'

  function choices(answers: Array<MatrixCloudModelResponse | Promise<MatrixCloudModelResponse>>) {
    const call = vi.fn(async (_principal: string, _action: string, _signal: AbortSignal, _body?: unknown) => {
      const next = answers.shift()

      if (!next) {
        throw new Error('unexpected call')
      }

      return next
    })

    const model = new MatrixCloudModelChoices({
      scope: () => ({ accountKey: 'account', generation: 1 }),
      call,
      changed: () => {}
    })

    model.activate({ accountKey: 'account', generation: 1 })

    return { model, call }
  }

  it.each(['read', 'write'] as const)('drops a delayed %s across sign-in generations', async action => {
    const late = roundTwoDeferred()
    let scope = { accountKey: '0a', generation: 1 }
    const call = vi.fn().mockResolvedValueOnce(roundTwoState(7))

    if (action === 'read') {
      call.mockResolvedValueOnce({ status: 409, value: { details: { reason: 'revision_conflict' } } })
    }

    call.mockReturnValueOnce(late.promise)
    const model = new MatrixCloudModelChoices({ scope: () => scope, call, changed: () => {} })
    model.activate(scope)
    await model.reload(PRINCIPAL)
    const pending = model.write(PRINCIPAL, 'nhat-thuc')
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(action === 'read' ? 3 : 2))
    scope = { ...scope, generation: 2 }
    model.activate(scope)
    late.resolve(roundTwoState(8, 'nhat-thuc'))
    expect(await pending).toBe(false)
    expect(model.offer(PRINCIPAL)).toBeUndefined()
    expect(call).toHaveBeenCalledTimes(action === 'read' ? 3 : 2)
  })

  it('drops a successful response for a superseded pick', async () => {
    const late = roundTwoDeferred()
    const { model } = choices([roundTwoState(7), late.promise, roundTwoState(9)])
    await model.reload(PRINCIPAL)
    const obsolete = model.write(PRINCIPAL, 'nhat-thuc')
    expect(await model.write(PRINCIPAL, 'nguyet-thuc')).toBe(true)
    late.resolve(roundTwoState(10, 'nhat-thuc'))
    expect(await obsolete).toBe(false)
    expect(model.offer(PRINCIPAL)?.revision).toBe(9)
  })

  function roundTwoState(revision: number, model = 'nguyet-thuc') {
    return { status: 200, value: snapshot({ revision, current: model }) }
  }

  function roundTwoDeferred() {
    let resolve!: (value: { status: number; value: unknown }) => void
    const promise = new Promise<{ status: number; value: unknown }>(done => { resolve = done })

    return { promise, resolve }
  }

  it('drops an obsolete retry after a newer pick succeeds during its re-read', async () => {
    const late = roundTwoDeferred()

    const { model, call } = choices([
      roundTwoState(7),
      { status: 409, value: { details: { reason: 'revision_conflict' } } },
      late.promise, roundTwoState(8)
    ])

    const pick = (selected: 'nguyet-thuc' | 'nhat-thuc') => model.write(PRINCIPAL, selected)
    await model.reload(PRINCIPAL)
    const obsolete = pick('nhat-thuc')
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(3))
    expect(await pick('nguyet-thuc')).toBe(true)
    late.resolve(roundTwoState(7, 'nhat-thuc'))
    expect(await obsolete).toBe(false)
    expect(call).toHaveBeenCalledTimes(4)
    expect(model.view(PRINCIPAL)?.current).toBe('nguyet-thuc')
  })

  it('keeps the newer read and its refresh clock after a delayed older successful write', async () => {
    vi.useFakeTimers()

    try {
      const late = roundTwoDeferred()
      const { model, call } = choices([roundTwoState(7), late.promise, roundTwoState(9), roundTwoState(9)])
      await model.reload(PRINCIPAL)
      const pending = model.write(PRINCIPAL, 'nhat-thuc')
      await model.reload(PRINCIPAL)
      vi.advanceTimersByTime(30_000)
      late.resolve(roundTwoState(8, 'nhat-thuc'))
      expect(await pending).toBe(true)
      expect(model.offer(PRINCIPAL)?.revision).toBe(9)
      expect(model.view(PRINCIPAL)?.current).toBe('nguyet-thuc')
      vi.advanceTimersByTime(30_001)
      model.refresh(PRINCIPAL)
      expect(call).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the saved pick when a refresh that started before it lands after it', async () => {
    let land!: (value: MatrixCloudModelResponse) => void

    const late = new Promise<MatrixCloudModelResponse>(resolve => {
      land = resolve
    })

    const { model } = choices([
      { status: 200, value: snapshot({ revision: 7 }) },
      late,
      { status: 200, value: snapshot({ revision: 8, current: 'nhat-thuc' }) }
    ])

    await model.reload(PRINCIPAL)
    const refresh = model.reload(PRINCIPAL)
    expect(await model.write(PRINCIPAL, 'nhat-thuc')).toBe(true)
    land({ status: 200, value: snapshot({ revision: 7 }) })
    await refresh

    expect(model.view(PRINCIPAL)?.current).toBe('nhat-thuc')
    expect(model.offer(PRINCIPAL)?.revision).toBe(8)
  })

  it('keeps the newer revision when two reads land out of order', async () => {
    let land!: (value: MatrixCloudModelResponse) => void

    const early = new Promise<MatrixCloudModelResponse>(resolve => {
      land = resolve
    })

    const { model } = choices([early, { status: 200, value: snapshot({ revision: 8, current: 'nhat-thuc' }) }])

    const first = model.reload(PRINCIPAL)
    await model.reload(PRINCIPAL)
    land({ status: 200, value: snapshot({ revision: 7 }) })
    await first

    expect(model.view(PRINCIPAL)?.current).toBe('nhat-thuc')
  })

  it('re-reads an old-policy fence and sends the same pick once under the new digest', async () => {
    const renewed = { ...snapshot({ revision: 7 }), policyDigest: NEW_DIGEST }

    const { model, call } = choices([
      { status: 200, value: snapshot({ revision: 7 }) },
      { status: 409, value: { error: 'matrix_409', details: { reason: 'policy_changed' }, policyDigest: NEW_DIGEST } },
      { status: 200, value: renewed },
      { status: 200, value: { ...snapshot({ revision: 8, current: 'nhat-thuc' }), policyDigest: NEW_DIGEST } }
    ])

    await model.reload(PRINCIPAL)
    expect(await model.write(PRINCIPAL, 'nhat-thuc')).toBe(true)

    const writes = call.mock.calls.filter(([, action]) => action === 'write').map(([, , , body]) => body)
    expect(writes).toMatchObject([{ policyDigest: DIGEST }, { policyDigest: NEW_DIGEST, expectedRevision: 7 }])
    expect(model.view(PRINCIPAL)?.current).toBe('nhat-thuc')
  })
})

describe('managed cloud effort', () => {
  it.each(['nguyet-thuc', 'nhat-thuc'] as const)('projects and persists the exact selected level for %s', async model => {
    let stored = snapshot({ current: model })

    const call = vi.fn(async (_agent, action, _signal, body) => {
      if (action === 'write') {
        stored = { ...stored, revision: stored.revision + 1, choice: body.choice }
      }

      return { status: 200, value: stored }
    })

    const scope = { accountKey: 'owner', generation: 1 }
    const cache = new MatrixCloudModelChoices({ scope: () => scope, call, changed: vi.fn() })
    cache.activate(scope)
    await cache.reload(PRINCIPAL)
    expect(cache.view(PRINCIPAL)?.models?.find(row => row.alias === model)?.efforts).toEqual(['low', 'medium', 'high'])
    expect(await cache.write(PRINCIPAL, model, 'high')).toBe(true)
    expect(call.mock.calls.find(args => args[1] === 'write')?.[3].choice).toEqual({ v: 2, source: 'atum', model, effort: 'high' })
    await cache.reload(PRINCIPAL)
    expect(cache.view(PRINCIPAL)).toMatchObject({ current: model, effort: 'high' })
    const offer = cache.offer(PRINCIPAL)!
    expect(matrixCloudModelWrite({ ...offer, models: offer.models.map(row => ({ ...row, efforts: ['medium'] })) }, model, undefined, 'high')).toBeNull()
  })
})

it('resolves effort-only against the cloud choice and refuses unadvertised levels', () => {
  const offer = parseMatrixCloudModelOffer(snapshot({ current: 'nhat-thuc' }), PRINCIPAL)!
  expect(matrixCloudManagedSelection(offer, { effort: 'low' })).toEqual({ model: 'nhat-thuc', effort: 'low' })
  expect(matrixCloudManagedSelection(undefined, { effort: 'high' })).toBeUndefined()
  expect(matrixCloudManagedSelection({ ...offer, current: undefined }, { effort: 'high' })).toBeUndefined()
  expect(matrixCloudManagedSelection({ ...offer, models: offer.models.map(row => ({ ...row, efforts: ['medium'] })) }, { effort: 'high' })).toBeUndefined()
})

it('sends the selected effort on the real owner HTTP write route', async () => {
  const offer = parseMatrixCloudModelOffer(snapshot(), PRINCIPAL)!
  const body = matrixCloudModelWrite(offer, 'nguyet-thuc', undefined, 'low')!
  const fetcher = vi.fn(async () => new Response(JSON.stringify(snapshot()), { headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', fetcher)
  await requestMatrixCloudModelChoice('https://platform.example', 'test-token', PRINCIPAL, 'write', new AbortController().signal, body)
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe(`https://platform.example/agents/${PRINCIPAL}/model-choice`)
  expect(JSON.parse(init.body as string).choice).toEqual({ v: 2, source: 'atum', model: 'nguyet-thuc', effort: 'low' })
})
