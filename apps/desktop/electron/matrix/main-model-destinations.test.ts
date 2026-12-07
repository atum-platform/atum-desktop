import { describe, expect, it, vi } from 'vitest'

import { MatrixCloudModelChoices } from './cloud-model-choice'
import { handleMatrixModelDestinationsRequest } from './main-model-destinations'
import {
  MatrixModelBootstrapCoordinator,
  MODEL_BOOTSTRAP_TTL_MS,
  requestMatrixAgentModelBootstrap
} from './model-bootstrap'
import { MatrixModelDestinations, type MatrixModelDestinationsAction } from './model-destinations'

const AGENT = '00000000-0000-4000-8000-bd7662a5eeb4'
const FOREIGN = '00000000-0000-4000-8000-b454f82c5857'
const CLOSED = '00000000-0000-4000-8000-f6222a1106ee'

function fixture() {
  const destinations = {
    read: vi.fn(async () => undefined),
    write: vi.fn(async () => true),
    writeSubscription: vi.fn(async () => true),
    cap: vi.fn(async () => true)
  } as unknown as MatrixModelDestinations

  // A closed agent is still in the roster but no longer open: main's gate must refuse it too.
  const agents = [
    { principal: AGENT, closed: false },
    { principal: CLOSED, closed: true }
  ]

  return {
    destinations,
    context: {
      destinations,
      closing: false,
      signedIn: true,
      open: (principal: string) => agents.some(agent => !agent.closed && agent.principal === principal)
    }
  }
}

describe('the model destinations IPC authority', () => {
  it('refuses a cap request for a foreign or closed agent exactly as read and write do', async () => {
    const { context, destinations } = fixture()

    const requests = [
      { action: 'read' },
      { action: 'write', destination: 'cloud', model: 'nguyet-thuc' },
      { action: 'writeSubscription', model: 'glm-5.2', effort: 'high' },
      { action: 'cap', dailyProtons: 250_000 }
    ] as const

    for (const principal of [FOREIGN, CLOSED]) {
      for (const request of requests) {
        await expect(
          handleMatrixModelDestinationsRequest({ ...request, agentPrincipal: principal }, context)
        ).rejects.toThrow('matrix_model_destinations_unavailable')
      }
    }

    expect(destinations.read).not.toHaveBeenCalled()
    expect(destinations.write).not.toHaveBeenCalled()
    expect(destinations.writeSubscription).not.toHaveBeenCalled()
    expect(destinations.cap).not.toHaveBeenCalled()
  })

  it('admits the open agent’s cap, so the refusal above is the principal and not the request shape', async () => {
    const { context, destinations } = fixture()

    await expect(
      handleMatrixModelDestinationsRequest({ action: 'cap', agentPrincipal: AGENT, dailyProtons: 250_000 }, context)
    ).resolves.toEqual({ status: 'saved' })
    expect(destinations.cap).toHaveBeenCalledWith(AGENT, 250_000)
  })

  it.each([
    ['opencode_go', 'glm-5.2'],
    ['chatgpt_plan', 'gpt-5.6-luna']
  ] as const)('admits the %s cloud subscription pick with its own model and effort', async (source, model) => {
    const { context, destinations } = fixture()
    const cloudChoiceSaved = vi.fn()

    await expect(
      handleMatrixModelDestinationsRequest(
        { action: 'writeSubscription', agentPrincipal: AGENT, source, model, effort: 'high' },
        { ...context, cloudChoiceSaved }
      )
    ).resolves.toEqual({ status: 'saved' })
    expect(destinations.writeSubscription).toHaveBeenCalledWith(AGENT, source, model, 'high')
    expect(cloudChoiceSaved).toHaveBeenCalledWith(AGENT)
  })

  it('refuses a malformed subscription model or effort before calling the platform', async () => {
    const { context, destinations } = fixture()

    for (const request of [
      { action: 'writeSubscription', source: 'opencode_go', model: 'glm 5.2', effort: 'high' },
      { action: 'writeSubscription', source: 'opencode_go', model: 'glm-5.2', effort: 'max' },
      { action: 'writeSubscription', model: 'glm-5.2' }
    ] as const) {
      await expect(
        handleMatrixModelDestinationsRequest({ ...request, agentPrincipal: AGENT }, context)
      ).rejects.toThrow('matrix_command_invalid')
    }

    expect(destinations.writeSubscription).not.toHaveBeenCalled()
  })

  it('Sol R1 P1-2: routes destination IPC reads through bootstrap, preserves valid view on 503 with 0 per-agent GETs, and refreshes bootstrap after writes', async () => {
    const DIGEST = 'a'.repeat(64)
    const scope = { accountKey: 'acct-1', generation: 1 }
    let clock = 1_800_000_000_000
    const publish = vi.fn()
    const choicesCall = vi.fn()
    const destinationsCall = vi.fn(async (_principal: string, action: MatrixModelDestinationsAction) => {
      if (action === 'write') {
        return {
          status: 200,
          value: {
            profile: 'atum.model-choice/1.3',
            agentPrincipal: AGENT,
            revision: 5,
            policyDigest: DIGEST,
            recommended: { source: 'atum', model: 'nguyet-thuc', effort: 'medium' },
            choices: [{ destination: 'cloud', source: 'atum', model: 'nhat-thuc', effort: 'high' }],
            dailyCap: { dailyProtons: 0, timeZone: 'Asia/Ho_Chi_Minh', warningPercent: 80, counts: 'atum_billed_only' },
            spend: { day: '2026-12-06', usedProtons: 0, state: 'normal', notice: 'none' }
          }
        }
      }

      throw new Error(`unexpected per-agent ${action}`)
    })

    const choices = new MatrixCloudModelChoices({ scope: () => scope, call: choicesCall, changed: publish })
    const destinations = new MatrixModelDestinations({
      scope: () => scope,
      call: destinationsCall,
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => 'dev-1',
      changed: publish
    })
    choices.activate(scope)
    destinations.activate(scope)

    const bootstrapPayload = (revision: number, model: 'nguyet-thuc' | 'nhat-thuc') => ({
      profile: 'atum.agent-model-bootstrap/1',
      issuedAt: clock,
      snapshotRevision: revision,
      agents: [
        {
          agentPrincipal: AGENT,
          cloudOffer: {
            profile: 'atum.model-choice/1.1',
            agentPrincipal: AGENT,
            revision,
            policyDigest: DIGEST,
            choice: { v: 2, source: 'atum', model, effort: 'high' },
            models: [
              {
                alias: 'nguyet-thuc',
                providerModel: 'openai/gpt-6-luna',
                efforts: ['low', 'medium', 'high'],
                defaultEffort: 'medium',
                eligibility: { state: 'ready' }
              },
              {
                alias: 'nhat-thuc',
                providerModel: 'openai/gpt-6.1-sol',
                efforts: ['low', 'medium', 'high'],
                defaultEffort: 'high',
                eligibility: { state: 'ready' }
              }
            ]
          },
          destinations: {
            profile: 'atum.model-choice/1.3',
            agentPrincipal: AGENT,
            revision,
            policyDigest: DIGEST,
            recommended: { source: 'atum', model: 'nguyet-thuc', effort: 'medium' },
            choices: [{ destination: 'cloud', source: 'atum', model, effort: 'high' }],
            dailyCap: { dailyProtons: 0, timeZone: 'Asia/Ho_Chi_Minh', warningPercent: 80, counts: 'atum_billed_only' },
            spend: { day: '2026-12-06', usedProtons: 0, state: 'normal', notice: 'none' }
          },
          workSelection: { revision: 1, selection: null, efforts: ['low', 'medium', 'high'] },
          planEligibility: { plans: [] },
          homePlacementSummary: null
        }
      ]
    })

    let step = 0
    const bootstrapFetch = vi.fn<typeof fetch>(async () => {
      step += 1

      if (step === 1) {
        return new Response(JSON.stringify(bootstrapPayload(4, 'nguyet-thuc')), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: '"mb1-4"' }
        })
      }

      if (step === 2) {
        return new Response(null, { status: 503 })
      }

      return new Response(JSON.stringify(bootstrapPayload(5, 'nhat-thuc')), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"mb1-5"' }
      })
    })

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag, principals) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, {
          etag,
          includeAccount: !principals?.length,
          ...(principals?.length ? { principals } : {}),
          fetch: bootstrapFetch
        }),
      onBootstrap: async (bootstrap, meta) => {
        if (!meta.isCurrent()) {return}
        let dirty = false

        for (const entry of bootstrap.agents) {
          if (!meta.isCurrent()) {return}
          if (choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
          if (await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
        }

        if (dirty && meta.isCurrent()) {publish()}
      },
      now: () => clock
    })
    coordinator.activate(scope)

    const context = {
      destinations,
      closing: false,
      signedIn: true,
      open: (principal: string) => principal === AGENT,
      refresh: async (principal: string, force = false) => {
        if (force) {
          coordinator.invalidate()
        }

        await coordinator.refreshAgent(principal, force)
      }
    }

    // 1. Seed valid bootstrap view.
    await coordinator.refresh()
    expect(destinations.view(AGENT)?.here).toBe('nguyet-thuc')

    // 2. Expire TTL, invoke real destination IPC read while bootstrap returns 503:
    // zero per-agent GETs, and the valid bootstrap view is preserved!
    clock += MODEL_BOOTSTRAP_TTL_MS + 1
    const readOn503 = await handleMatrixModelDestinationsRequest({ action: 'read', agentPrincipal: AGENT }, context)
    expect(readOn503).toMatchObject({ here: 'nguyet-thuc' })
    expect(destinations.view(AGENT)?.here).toBe('nguyet-thuc')
    expect(bootstrapFetch).toHaveBeenCalledTimes(2)
    expect(destinationsCall).not.toHaveBeenCalled()
    expect(choicesCall).not.toHaveBeenCalled()

    // 3. Write via destination IPC invalidates & triggers a fresh bootstrap read (0 per-agent GET /models).
    const writeResult = await handleMatrixModelDestinationsRequest(
      { action: 'write', agentPrincipal: AGENT, destination: 'cloud', model: 'nhat-thuc' },
      context
    )
    expect(writeResult).toEqual({ status: 'saved' })
    expect(bootstrapFetch).toHaveBeenCalledTimes(3)
    expect(choices.view(AGENT)?.current).toBe('nhat-thuc')
    expect(destinations.view(AGENT)?.here).toBe('nhat-thuc')
    expect(destinationsCall.mock.calls.map(([, action]) => action)).toEqual(['write'])
    expect(choicesCall).not.toHaveBeenCalled()
  })
})
