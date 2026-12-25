export interface MatrixPagesForwardRequest {
  path: string
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
}
