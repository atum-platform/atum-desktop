import { installMatrixDiagnostics } from './diagnostics'
import { type DesktopMatrixSdkHostPort, serveDesktopMatrixSdk } from './sdk-display-transport'

// The desktop's host: the SDK window's preload bridges the port to the main process over
// IPC (electron/matrix/sdk-preload.ts), and for the human host wires the direct display port
// (C4B-1). Browser and headless hosts continue using `serveMatrixSdk` through the same seam.
const host = (window as unknown as { matrixSdkHost: DesktopMatrixSdkHostPort }).matrixSdkHost

installMatrixDiagnostics()
serveDesktopMatrixSdk(host)
