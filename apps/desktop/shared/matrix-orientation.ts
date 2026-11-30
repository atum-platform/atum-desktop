/** Help › How Atum works: main asks the window to play the first-run orientation again. */
export const MATRIX_ORIENTATION_IPC = {
  replay: 'matrix-orientation:replay'
} as const

export interface MatrixOrientationBridge {
  /** Called each time the person picks Help › How Atum works. Returns the unsubscribe. */
  onReplay(listener: () => void): () => void
}
