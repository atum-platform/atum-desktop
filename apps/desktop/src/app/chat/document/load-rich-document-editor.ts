import { lazy } from 'react'

export function loadRichDocumentEditor() {
  return import('./rich-document-editor').then(module => ({ default: module.RichDocumentEditor }))
}

export const RichDocumentEditor = lazy(loadRichDocumentEditor)
