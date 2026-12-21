/**
 * Legacy type-only declarations retained solely for retired Hermes `src/store/*`
 * files being deleted in #409. Zero runtime exports; delete this file once #409 merges.
 */
export interface WordCompanionDescriptor {
  id: string
  path: string
  name: string
}

export interface WordCompanionCapture {
  text: string
  revision: string
  saved: boolean
  selection?: { text: string; start: number; end: number }
  applied?: boolean
}

export interface WordDocumentCandidate {
  id: string
  name: string
  path: string
}

export interface WordDocumentInventory {
  documents: WordDocumentCandidate[]
  reason?: 'permission' | 'not-running' | 'unavailable'
}

export type WordBindRequest =
  | { requestId: string; candidateId: string; path?: never }
  | { requestId: string; path: string; candidateId?: never }

export interface WordDocumentRequestRef {
  profile: string
  request_id: string
  session_id: string
  turn_id: string
}

export interface WordCompanionBridge {
  open: (path: string, requestId: string) => Promise<WordCompanionDescriptor>
  end: (id: string) => Promise<void>
  capture: (id: string) => Promise<WordCompanionCapture>
  execute: (id: string, request: WordDocumentRequestRef) => Promise<WordCompanionCapture>
  onEnded: (callback: (id: string) => void) => () => void
  linkingVersion?: 1
  listDocuments?: () => Promise<WordDocumentInventory>
  bind?: (request: WordBindRequest) => Promise<WordCompanionDescriptor>
  unbind?: (id: string) => Promise<void>
  showBeside?: (id: string) => Promise<WordCompanionDescriptor>
  bringToFront?: (id: string) => Promise<void>
  onBindingEnded?: (callback: (id: string) => void) => () => void
}
