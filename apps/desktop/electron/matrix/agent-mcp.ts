import type { IpcMain, IpcMainInvokeEvent } from 'electron'

import type {
  MatrixAgentMcpRequest,
  MatrixMcpResult,
  MatrixMcpSnapshot
} from '../../shared/matrix-mcp-settings'

import { readDomainJson } from './domain'
import { addInput, catalogRows, environment, oneLine, probeTools, serverRows, toolName } from './pages-mcp'

/**
 * A cloud assistant's MCP servers, managed through its own Hermes (Settings › Advanced › MCP servers).
 *
 * The Mac's MCP page (pages-mcp.ts) drives a Hermes on this Mac. A cloud assistant's Hermes runs on
 * its cloud computer, and the one owner path into it is the existing host agent-control route:
 * Shell `/api/host/agent-control` with `action: 'mcp_admin'`, then the G14 host runs the agent's own
 * Hermes MCP dashboard handlers in its home. No second MCP store: list, catalog, add, remove,
 * enable, probe (with its last log lines), per-tool switch and catalog install are Hermes's own.
 *
 * The window names a principal and one closed request; main validates both, holds the bearer and
 * answers with the same closed snapshot/result shapes the Mac page uses.
 */

export type MatrixAgentMcpError = 'invalid' | 'denied' | 'missing' | 'conflict' | 'offline' | 'unavailable' | 'busy'

export class MatrixAgentMcpRequestError extends Error {
  constructor(readonly code: MatrixAgentMcpError) {
    super(`matrix_agent_mcp_${code}`)
    this.name = 'MatrixAgentMcpRequestError'
  }
}

type NativeMcpCommand =
  | { operation: 'list' }
  | { operation: 'test' | 'remove'; name: string }
  | { operation: 'enabled'; name: string; enabled: boolean }
  | { operation: 'tool'; name: string; tool: string; enabled: boolean }
  | { operation: 'install'; name: string; env: Record<string, string> }
  | {
      operation: 'add'
      name: string
      server:
        | { command: string; args: string[]; env: Record<string, string> }
        | { url: string; auth: 'none' }
        | { url: string; auth: 'header'; bearer_token: string }
    }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/u
const ANSWER_BYTES = 70_000

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function keys(value: Record<string, unknown>, expected: string[]): boolean {
  return Object.keys(value).sort().join(',') === [...expected].sort().join(',')
}

function name(value: unknown): string {
  if (typeof value !== 'string' || !NAME.test(value)) {
    throw new MatrixAgentMcpRequestError('invalid')
  }

  return value
}

function enabled(value: unknown): boolean {
  if (typeof value !== 'boolean') {
    throw new MatrixAgentMcpRequestError('invalid')
  }

  return value
}

/** The window's request as one closed native command. Anything else never leaves this Mac. */
export function matrixAgentMcpCommand(value: unknown): NativeMcpCommand {
  if (!record(value)) {
    throw new MatrixAgentMcpRequestError('invalid')
  }

  try {
    switch (value.kind) {
      case 'snapshot':
        if (keys(value, ['kind'])) {
          return { operation: 'list' }
        }

        break

      case 'test':

      case 'remove':
        if (keys(value, ['kind', 'name'])) {
          return { operation: value.kind, name: name(value.name) }
        }

        break

      case 'enabled':
        if (keys(value, ['kind', 'name', 'enabled'])) {
          return { operation: 'enabled', name: name(value.name), enabled: enabled(value.enabled) }
        }

        break

      case 'tool':
        if (keys(value, ['kind', 'name', 'tool', 'enabled']) && toolName(value.tool)) {
          return { operation: 'tool', name: name(value.name), tool: value.tool, enabled: enabled(value.enabled) }
        }

        break

      case 'install':
        if (keys(value, ['kind', 'name', 'env'])) {
          return { operation: 'install', name: name(value.name), env: environment(value.env) }
        }

        break
      case 'add': {
        if (!keys(value, ['kind', 'input'])) {
          break
        }

        const input = addInput(value.input)

        if (input.transport === 'stdio') {
          return { operation: 'add', name: input.name, server: { command: input.command, args: input.args, env: input.env } }
        }

        // A browser sign-in cannot finish through the owner route (no callback into the cloud computer).
        if (input.auth === 'oauth') {
          break
        }

        return {
          operation: 'add',
          name: input.name,
          server:
            input.auth === 'header'
              ? { url: input.url, auth: 'header', bearer_token: input.bearerToken! }
              : { url: input.url, auth: 'none' }
        }
      }
    }
  } catch (error) {
    if (error instanceof MatrixAgentMcpRequestError) {
      throw error
    }
  }

  throw new MatrixAgentMcpRequestError('invalid')
}

function invalidAnswer(): never {
  throw new MatrixAgentMcpRequestError('unavailable')
}

/** The host's closed answer, in the shape the MCP page already renders. */
export function matrixAgentMcpAnswer(command: NativeMcpCommand, value: unknown): MatrixMcpSnapshot | MatrixMcpResult {
  if (!record(value) || value.action !== 'mcp_admin' || !keys(value, ['action', 'mcp']) || !record(value.mcp)) {
    return invalidAnswer()
  }

  const answer = value.mcp

  if (command.operation === 'list') {
    if (!Array.isArray(answer.servers) || !Array.isArray(answer.catalog)) {
      return invalidAnswer()
    }

    try {
      return {
        servers: serverRows({ servers: answer.servers }),
        catalog: catalogRows({ entries: answer.catalog })
      }
    } catch {
      return invalidAnswer()
    }
  }

  if (command.operation === 'test') {
    if (typeof answer.ok !== 'boolean' || !Array.isArray(answer.tools)) {
      return invalidAnswer()
    }

    const count = (each: unknown) =>
      typeof each === 'number' && Number.isSafeInteger(each) && each >= 0 ? Math.min(each, 1_000_000) : 0

    const tools = answer.ok ? probeTools(answer.tools) : []

    const log = Array.isArray(answer.log)
      ? answer.log.slice(-6).map(oneLine).filter(line => line.length > 0)
      : []

    return {
      status: 'tested',
      ok: answer.ok,
      toolCount: tools.length,
      prompts: answer.ok ? count(answer.prompts) : 0,
      resources: answer.ok ? count(answer.resources) : 0,
      tools,
      log,
      ...(answer.ok ? {} : { error: oneLine(answer.error) })
    }
  }

  if (answer.applied !== true || !keys(answer, ['applied'])) {
    return invalidAnswer()
  }

  return { status: 'applied' }
}

export async function requestNativeAgentMcp(
  base: string,
  token: string,
  principal: string,
  command: NativeMcpCommand,
  signal: AbortSignal,
  fetcher: typeof fetch
): Promise<unknown> {
  const url = new URL(base)

  if (url.protocol !== 'https:' || url.username || url.password || !UUID.test(principal)) {
    throw new MatrixAgentMcpRequestError('invalid')
  }

  let response: Response

  try {
    response = await fetcher(new URL('/api/host/agent-control', url), {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Origin: url.origin,
        'X-Atum-Host-Bridge-Contract': 'atum.s2.host-bridge/1.0.0'
      },
      body: JSON.stringify({ agent: principal, action: 'mcp_admin', command }),
      signal
    })
  } catch {
    throw new MatrixAgentMcpRequestError('offline')
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {})

    if (response.status === 401) {
      throw new Error('matrix_s1_authentication')
    }

    const errors: Partial<Record<number, MatrixAgentMcpError>> = {
      400: 'invalid',
      403: 'denied',
      404: 'missing',
      409: 'conflict',
      429: 'busy',
      503: 'offline'
    }

    throw new MatrixAgentMcpRequestError(errors[response.status] ?? 'unavailable')
  }

  return readDomainJson(response, ANSWER_BYTES)
}

/** A probe or catalog install connects to the server from the cloud computer (Shell waits 30 s). */
const SLOW_MS = 35_000
const FAST_MS = 25_000

export class MatrixAgentMcp {
  /** One configuration change per assistant at a time; reads and probes never queue behind it. */
  private readonly writing = new Set<string>()

  constructor(
    private readonly options: {
      /** The owner's assistants whose Hermes runs on a cloud computer (S2 host runtime). */
      agents(): readonly string[]
      request(principal: string, command: NativeMcpCommand, signal: AbortSignal): Promise<unknown>
      /** Closed operational diagnostics only: never a server name, tool, URL or key. */
      failureLog?(message: string): void
    }
  ) {}

  async request(principal: unknown, request: unknown): Promise<MatrixMcpSnapshot | MatrixMcpResult> {
    if (typeof principal !== 'string' || !this.options.agents().includes(principal)) {
      throw new MatrixAgentMcpRequestError('denied')
    }

    const command = matrixAgentMcpCommand(request)
    const write = !['list', 'test'].includes(command.operation)

    if (write && this.writing.has(principal)) {
      throw new MatrixAgentMcpRequestError('busy')
    }

    if (write) {
      this.writing.add(principal)
    }

    const slow = command.operation === 'test' || command.operation === 'install'

    try {
      return matrixAgentMcpAnswer(
        command,
        await this.options.request(principal, command, AbortSignal.timeout(slow ? SLOW_MS : FAST_MS))
      )
    } catch (error) {
      const code = error instanceof MatrixAgentMcpRequestError ? error.code : 'unavailable'
      this.options.failureLog?.(`[Matrix] assistant MCP ${command.operation} failed code=${code}`)

      throw error instanceof MatrixAgentMcpRequestError ? error : new MatrixAgentMcpRequestError('unavailable')
    } finally {
      if (write) {
        this.writing.delete(principal)
      }
    }
  }
}

export const MATRIX_AGENT_MCP_IPC = 'matrix:agent-mcp:request'

export function registerMatrixAgentMcpIpc(
  ipc: Pick<IpcMain, 'handle'>,
  mcp: MatrixAgentMcp,
  requireCaller: (event: IpcMainInvokeEvent) => void
) {
  ipc.handle(MATRIX_AGENT_MCP_IPC, (event, principal: unknown, request: unknown) => {
    requireCaller(event)

    // Only the code crosses the IPC boundary; the window maps it to its own copy.
    return mcp.request(principal, request as MatrixAgentMcpRequest).catch(error => {
      throw new Error(error instanceof MatrixAgentMcpRequestError ? error.message : 'matrix_agent_mcp_unavailable')
    })
  })
}
