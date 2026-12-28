import type { MatrixRoom } from '../../../shared/matrix'

const MATRIX_COMPANY_PRIVATE_COS_CLASSIFICATION = 'company_private_cos' as const

/** Lightweight, Zod-free mirror of `isCompanyPrivateCosRoom` in `shared/matrix-company-private-cos.ts` (parity-tested). */
export function isCompanyPrivateCosRoom(
  room: Pick<MatrixRoom, 'companyPrivateCos'> | null | undefined
): boolean {
  return room?.companyPrivateCos?.classification === MATRIX_COMPANY_PRIVATE_COS_CLASSIFICATION
}

/** Lightweight, Zod-free mirror of `isCompanyPrivateCosClaim` in `shared/matrix-company-private-cos.ts` (parity-tested). */
export function isCompanyPrivateCosClaim(
  room: Partial<Pick<MatrixRoom,
    'companyPrivateCos' | 'companyPrivateCosBound' | 'companyPrivateCosClaim' | 'membership' | 'roomType'
  >> | null | undefined
): boolean {
  return (
    isCompanyPrivateCosRoom(room) ||
    room?.companyPrivateCosClaim === true ||
    room?.companyPrivateCosBound === true
  )
}
