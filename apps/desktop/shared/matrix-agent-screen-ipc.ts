/**
 * Pure IPC channel constants for Agent Screen streaming.
 * Split from `./matrix-agent-screen` so Electron preload bundles do not pull Zod schemas.
 */
export const MATRIX_AGENT_SCREEN_IPC = {
  request: 'matrix:agent-screen:request',
  stream: 'matrix:agent-screen:stream',
  data: 'matrix:agent-screen:data'
} as const
