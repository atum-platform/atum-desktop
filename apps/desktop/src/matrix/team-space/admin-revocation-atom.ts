import { map } from 'nanostores'

export interface CompanyAdminAccess {
  role?: string
  lost: boolean
}

/**
 * Lightweight projection of `$companyAdmin` access/role state (zero Zod / team-space schema imports)
 * so eager stores can detect revocation without pulling `shared/matrix-company-team-space.ts`.
 */
export const $companyAdminAccess = map<Record<string, CompanyAdminAccess>>({})
