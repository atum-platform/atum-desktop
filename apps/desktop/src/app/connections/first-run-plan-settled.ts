import { computed } from 'nanostores'

import { $work, workPlansSettled } from '@/app/work/store'

import { $firstRunAutoEnabled, $firstRunDecision, workPlanKey } from './atoms'

/**
 * Computed atom separated from `atoms.ts` so `src/app/work/store.ts` -> `src/app/connections/atoms.ts`
 * remains an acyclic DAG without module-initialization TDZ/undefined errors.
 */
export const $firstRunPlanSettled = computed(
  [$firstRunAutoEnabled, $firstRunDecision, $work],
  (enabled, decision, work) => !enabled || (decision?.workKey === workPlanKey(work) && workPlansSettled(work))
)
