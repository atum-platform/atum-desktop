import type { MatrixPetCatalog, MatrixPetHatchQuote } from '../../../shared/matrix-pet'

export function petHatchQuote(catalog: MatrixPetCatalog | undefined): MatrixPetHatchQuote | undefined {
  return catalog?.hatch.creditEntitlementId
    ? { kind: 'credit', entitlementId: catalog.hatch.creditEntitlementId }
    : catalog?.hatch.offer
      ? {
          kind: 'offer',
          id: catalog.hatch.offer.id,
          version: catalog.hatch.offer.version,
          priceMicroProtons: catalog.hatch.offer.priceMicroProtons
        }
      : undefined
}
