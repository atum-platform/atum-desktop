import type {
  MatrixMcpAddInput,
  MatrixMcpCatalogEntry,
  MatrixMcpServer,
  MatrixMcpTool
} from '../../shared/matrix-mcp-settings'

function denied(): never {
  throw new Error('matrix_pages_request_forbidden')
}

function invalid(): never {
  throw new Error('matrix_mcp_response_invalid')
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown, max = 1024, empty = false): value is string {
  return (
    typeof value === 'string' && value.length <= max && (empty || value.trim().length > 0) && !/[\p{Cc}]/u.test(value)
  )
}

function name(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(value)
}

function exact(value: unknown, fields: string[], optional: string[] = []): Record<string, unknown> {
  if (
    !record(value) ||
    fields.some(key => !(key in value)) ||
    Object.keys(value).some(key => !fields.includes(key) && !optional.includes(key))
  ) {
    denied()
  }

  return value
}

export function environment(value: unknown): Record<string, string> {
  if (!record(value) || Object.keys(value).length > 32) {
    denied()
  }

  const result: Record<string, string> = {}

  for (const [key, secret] of Object.entries(value)) {
    if (!/^[A-Z_][A-Z0-9_]{0,127}$/.test(key) || !text(secret, 8192, true)) {
      denied()
    }

    result[key] = secret
  }

  return result
}

function connectionUrl(value: unknown): string {
  if (!text(value, 4096)) {
    denied()
  }

  try {
    const url = new URL(value)

    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
      denied()
    }

    return value
  } catch {
    return denied()
  }
}

export function addInput(value: unknown): MatrixMcpAddInput {
  if (!record(value) || !name(value.name)) {
    denied()
  }

  if (value.transport === 'stdio') {
    exact(value, ['name', 'transport', 'command', 'args', 'env'])

    if (
      !text(value.command, 2048) ||
      !Array.isArray(value.args) ||
      value.args.length > 64 ||
      value.args.some(arg => !text(arg, 2048, true))
    ) {
      denied()
    }

    return {
      name: value.name,
      transport: 'stdio',
      command: value.command,
      args: value.args as string[],
      env: environment(value.env)
    }
  }

  exact(value, ['name', 'transport', 'url', 'auth'], ['bearerToken'])

  if (value.transport !== 'http' || !['none', 'oauth', 'header'].includes(String(value.auth))) {
    denied()
  }

  const url = connectionUrl(value.url)

  if (value.auth === 'header' ? !text(value.bearerToken, 8192) : value.bearerToken !== undefined) {
    denied()
  }

  return {
    name: value.name,
    transport: 'http',
    url,
    auth: value.auth as 'none' | 'oauth' | 'header',
    ...(value.auth === 'header' ? { bearerToken: value.bearerToken as string } : {})
  }
}

export function serverRows(value: unknown): MatrixMcpServer[] {
  if (!record(value) || !Array.isArray(value.servers) || value.servers.length > 512) {
    invalid()
  }

  return value.servers.flatMap(each => {
    if (!record(each) || !name(each.name)) {
      return []
    }

    const transport = each.transport === 'http' || each.transport === 'stdio' ? each.transport : 'unknown'

    const auth =
      each.auth === 'oauth' || each.auth === 'header'
        ? each.auth
        : each.auth == null || each.auth === 'none'
          ? 'none'
          : 'unknown'

    return [{ name: each.name, transport, auth, enabled: each.enabled !== false } as MatrixMcpServer]
  })
}

export function catalogRows(value: unknown): MatrixMcpCatalogEntry[] {
  if (!record(value) || !Array.isArray(value.entries) || value.entries.length > 1024) {
    invalid()
  }

  return value.entries.flatMap(each => {
    if (!record(each) || !name(each.name)) {
      return []
    }

    const requiredEnv: MatrixMcpCatalogEntry['requiredEnv'] = []

    if (Array.isArray(each.required_env) && each.required_env.length <= 32) {
      for (const variable of each.required_env) {
        if (record(variable) && typeof variable.name === 'string' && /^[A-Z_][A-Z0-9_]{0,127}$/.test(variable.name)) {
          requiredEnv.push({
            name: variable.name,
            prompt: text(variable.prompt, 256) ? variable.prompt : variable.name,
            required: variable.required === true
          })
        }
      }
    }

    return [
      {
        name: each.name,
        description: text(each.description, 1024, true) ? each.description : '',
        transport: each.transport === 'stdio' || each.transport === 'http' ? each.transport : 'unknown',
        auth: ['none', 'oauth', 'api_key'].includes(String(each.auth_type))
          ? (each.auth_type as 'none' | 'oauth' | 'api_key')
          : 'unknown',
        installed: each.installed === true,
        enabled: each.enabled === true,
        needsInstall: each.needs_install === true,
        requiredEnv
      } as MatrixMcpCatalogEntry
    ]
  })
}

/** A discovered tool name: plain text, never a filter pattern. */
export function toolName(value: unknown): value is string {
  return text(value, 256) && !/[*?[]/.test(value)
}

/** One readable line of a probe's (already redacted) failure. */
export function oneLine(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 300) : ''
}

/** The probe's tools, each with whether the agent registers it; an older runtime omits the switch. */
export function probeTools(value: unknown): MatrixMcpTool[] {
  return Array.isArray(value)
    ? value.slice(0, 512).flatMap(each =>
        record(each) && toolName(each.name) ? [{ name: each.name, enabled: each.enabled !== false }] : []
      )
    : []
}
