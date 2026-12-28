import type { MatrixRichDocument, MatrixRichOptions } from './limits'

export type ParseMatrixHtmlFn = (html: string, options: MatrixRichOptions) => MatrixRichDocument | null

let loadedParseMatrixHtml: ParseMatrixHtmlFn | null = null
let inFlight: Promise<ParseMatrixHtmlFn> | null = null

export function getLoadedParseMatrixHtml(): ParseMatrixHtmlFn | null {
  return loadedParseMatrixHtml
}

export function loadParseMatrixHtml(): Promise<ParseMatrixHtmlFn> {
  if (loadedParseMatrixHtml) {
    return Promise.resolve(loadedParseMatrixHtml)
  }

  if (!inFlight) {
    inFlight = import('./matrix-html')
      .then(module => {
        loadedParseMatrixHtml = module.parseMatrixHtml

        return loadedParseMatrixHtml
      })
      .catch(error => {
        inFlight = null
        throw error
      })
  }

  return inFlight
}
