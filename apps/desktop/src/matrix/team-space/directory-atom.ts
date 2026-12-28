import { map } from 'nanostores'

import type { MatrixCompanyDirectory, MatrixCompanyDirectory11 } from '../../../shared/matrix-company'

export type TeamSpaceDirectory = MatrixCompanyDirectory | MatrixCompanyDirectory11

/**
 * Shared nanostore atom split from `directory-store.ts` so eager personal roster search
 * (`use-roster-search.ts`) can subscribe to `$companyDirectories` without statically pulling
 * `directory-store.ts` and `channels-store.ts` into personal chat boot.
 */
export const $companyDirectories = map<Record<string, TeamSpaceDirectory>>({})
