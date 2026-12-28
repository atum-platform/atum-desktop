import { z } from 'zod'

import { strictWireObject } from '../../shared/strict-wire-object'

import type { NativeGrant } from './authorization'
import { fetchDomainJson } from './domain-http'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu

const PetRoamingResponseSchema = strictWireObject({
  owner: z.string(),
  revision: z.int().min(0),
  petRoaming: z.boolean()
})

/** One owner-derived cosmetic read. Native chooses the resource and grant;
 * neither a target URL nor an owner from the renderer is accepted here. */
export async function readMatrixPetRoaming(resource: string, grant: NativeGrant, owner: string, signal: AbortSignal) {
  if (!UUID.test(owner)) { throw new Error('matrix_pet_invalid') }

  const fetched = await fetchDomainJson({
    url: `${resource}/preferences/pet-roaming`,
    token: grant.accessToken,
    maxBytes: 4096,
    readStatuses: 'ok',
    signal
  })

  if (!fetched.okJson) {
    throw new Error('matrix_pet_preferences_unavailable')
  }

  const parsed = PetRoamingResponseSchema.safeParse(fetched.value)

  if (!parsed.success || parsed.data.owner !== owner) {
    throw new Error('matrix_pet_invalid')
  }

  return parsed.data.petRoaming
}
