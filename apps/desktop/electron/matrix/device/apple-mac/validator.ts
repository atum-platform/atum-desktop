/**
 * Strict schema, forbidden-field, invariant, and state-machine validator for `atum.apple-mac/1`.
 * Driven directly by the frozen contract snapshot at `apps/desktop/contracts/apple-mac-v1/contract.json`.
 */
import contractJson from '../../../../contracts/apple-mac-v1/contract.json'

import {
  type AppleMacCancelEnvelope,
  type AppleMacProgressEnvelope,
  type AppleMacReceiptMetadata,
  type AppleMacRequestEnvelope,
  type AppleMacResponseEnvelope,
  canonicalSortedJson,
  parseStrictInstantMs
} from './contract'

export type AppleMacViolationCategory =
  | 'type'
  | 'missing'
  | 'unknown_field'
  | 'enum'
  | 'const'
  | 'bound'
  | 'pattern'
  | 'normalization'
  | 'unique'
  | 'variant'
  | 'forbidden_field'
  | 'invariant'
  | 'transition'

export interface AppleMacViolation {
  readonly category: AppleMacViolationCategory
  readonly path: string
}

interface SchemaNode {
  readonly ref?: string
  readonly anyOf?: readonly SchemaNode[]
  readonly const?: unknown
  readonly enum?: readonly string[]
  readonly type?: 'string' | 'integer' | 'boolean' | 'null' | 'object' | 'array'
  readonly min?: number
  readonly max?: number
  readonly maxEncodedBytes?: number
  readonly notValues?: readonly string[]
  readonly pattern?: string
  readonly normalization?: 'NFC' | 'NFD' | 'NFKC' | 'NFKD'
  readonly minProperties?: number
  readonly maxProperties?: number
  readonly utf8ByteCount?: readonly [string, string]
  readonly instantSpanMs?: { readonly start: string; readonly end: string; readonly min: number; readonly max: number }
  readonly required?: Readonly<Record<string, SchemaNode>>
  readonly optional?: Readonly<Record<string, SchemaNode>>
  readonly additional?: boolean | SchemaNode
  readonly additionalKeys?: SchemaNode
  readonly items?: SchemaNode
  readonly prefixItems?: readonly SchemaNode[]
  readonly unique?: boolean
}

interface InvariantRule {
  readonly id: string
  readonly message: string
  readonly op: string
  readonly when?: { readonly path: string; readonly equals: unknown }
  readonly left?: string
  readonly right?: string | readonly string[]
  readonly required?: boolean
  readonly matchPresence?: boolean
  readonly offset?: number
  readonly min?: number
  readonly minExclusive?: number
  readonly max?: number
  readonly maxExclusive?: number
}

interface StateMachineSpec {
  readonly states: readonly string[]
  readonly initial: readonly string[]
  readonly terminal: readonly string[]
  readonly transitions: readonly (readonly [string, string, string])[]
}

interface ContractSpec {
  readonly directions: Readonly<Record<string, { readonly forbidden_fields: readonly string[] }>>
  readonly types: Readonly<Record<string, SchemaNode>>
  readonly messages: Readonly<Record<string, { readonly direction: string; readonly schema: SchemaNode }>>
  readonly invariants: readonly InvariantRule[]
  readonly state_machines: Readonly<Record<string, StateMachineSpec>>
}

const CONTRACT = contractJson as unknown as ContractSpec

const MISSING = Symbol('missing')

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const hasOwn = (object: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(object, key)

const sameValue = (left: unknown, right: unknown): boolean =>
  canonicalSortedJson(left) === canonicalSortedJson(right)

const codePointLength = (text: string): number => [...text].length

export class StrictAppleMacJsonError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StrictAppleMacJsonError'
  }
}

/**
 * Strict JSON parser matching `spec/_tools/contract_pack.mjs`:
 * rejects BOM, duplicate object keys, non-integer numbers, unsafe integers,
 * raw control characters in strings, and trailing content.
 */
export function parseStrictAppleMacJson(input: string | Buffer): unknown {
  let text: string

  if (Buffer.isBuffer(input)) {
    if (input.length >= 3 && input[0] === 0xef && input[1] === 0xbb && input[2] === 0xbf) {
      throw new StrictAppleMacJsonError('byte order mark')
    }

    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(input)
    } catch {
      throw new StrictAppleMacJsonError('invalid utf-8')
    }
  } else {
    if (input.charCodeAt(0) === 0xfeff) {
      throw new StrictAppleMacJsonError('byte order mark')
    }

    text = input
  }

  let index = 0
  const fail = (message: string): never => {
    throw new StrictAppleMacJsonError(message)
  }

  const skipWhitespace = () => {
    while (index < text.length && ' \t\n\r'.includes(text[index]!)) {
      index += 1
    }
  }

  const expect = (literal: string) => {
    if (text.slice(index, index + literal.length) !== literal) {
      fail(`invalid JSON at ${index}`)
    }

    index += literal.length
  }

  const readString = (): string => {
    expect('"')
    let out = ''

    for (;;) {
      if (index >= text.length) {
        fail('unterminated string')
      }

      const char = text[index]!

      if (char === '"') {
        index += 1

        return out
      }

      if (char === '\\') {
        const next = text[index + 1]
        const simple: Record<string, string> = {
          '"': '"',
          '\\': '\\',
          '/': '/',
          b: '\b',
          f: '\f',
          n: '\n',
          r: '\r',
          t: '\t'
        }

        if (next && next in simple) {
          out += simple[next]!
          index += 2
          continue
        }

        if (next === 'u') {
          const hex = text.slice(index + 2, index + 6)

          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            fail('invalid unicode escape')
          }

          out += String.fromCharCode(Number.parseInt(hex, 16))
          index += 6
          continue
        }

        fail('invalid escape')
      }

      if (char.charCodeAt(0) < 0x20) {
        fail('control character in string')
      }

      out += char
      index += 1
    }
  }

  const readNumber = (): number => {
    const match = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(text.slice(index))

    if (!match) {
      fail(`invalid number at ${index}`)
    }

    const token = match[0]

    if (/[.eE]/.test(token)) {
      fail(`non-integer number ${token}`)
    }

    const value = Number(token)

    if (!Number.isSafeInteger(value)) {
      fail('integer outside safe range')
    }

    index += token.length

    return value
  }

  const readValue = (): unknown => {
    skipWhitespace()
    const char = text[index]

    if (char === '{') {
      index += 1
      const out: Record<string, unknown> = {}
      const seen = new Set<string>()
      skipWhitespace()

      if (text[index] === '}') {
        index += 1

        return out
      }

      for (;;) {
        skipWhitespace()
        const key = readString()

        if (seen.has(key)) {
          fail('duplicate object key')
        }

        seen.add(key)
        skipWhitespace()
        expect(':')
        Object.defineProperty(out, key, {
          value: readValue(),
          enumerable: true,
          writable: true,
          configurable: true
        })
        skipWhitespace()

        if (text[index] === ',') {
          index += 1
          continue
        }

        expect('}')

        return out
      }
    }

    if (char === '[') {
      index += 1
      const out: unknown[] = []
      skipWhitespace()

      if (text[index] === ']') {
        index += 1

        return out
      }

      for (;;) {
        out.push(readValue())
        skipWhitespace()

        if (text[index] === ',') {
          index += 1
          continue
        }

        expect(']')

        return out
      }
    }

    if (char === '"') {
      return readString()
    }

    if (char === 't') {
      expect('true')

      return true
    }

    if (char === 'f') {
      expect('false')

      return false
    }

    if (char === 'n') {
      expect('null')

      return null
    }

    return readNumber()
  }

  const result = readValue()
  skipWhitespace()

  if (index !== text.length) {
    fail('trailing content')
  }

  return result
}

function checkSchema(
  schema: SchemaNode,
  value: unknown,
  path: string,
  types: Readonly<Record<string, SchemaNode>>,
  out: AppleMacViolation[]
): void {
  if (schema.ref !== undefined) {
    const target = types[schema.ref]

    if (!target) {
      out.push({ category: 'type', path })

      return
    }

    checkSchema(target, value, path, types, out)

    return
  }

  if (schema.anyOf !== undefined) {
    for (const option of schema.anyOf) {
      const trial: AppleMacViolation[] = []
      checkSchema(option, value, path, types, trial)

      if (trial.length === 0) {
        return
      }
    }

    out.push({ category: 'variant', path })

    return
  }

  if (Object.prototype.hasOwnProperty.call(schema, 'const')) {
    if (!sameValue(value, schema.const)) {
      out.push({ category: 'const', path })
    }

    return
  }

  if (schema.enum !== undefined) {
    if (typeof value !== 'string' || !schema.enum.includes(value)) {
      out.push({ category: 'enum', path })
    }

    return
  }

  switch (schema.type) {
    case 'string': {
      if (typeof value !== 'string') {
        out.push({ category: 'type', path })

        return
      }

      const size = codePointLength(value)

      if (
        schema.maxEncodedBytes !== undefined &&
        Buffer.byteLength(JSON.stringify(value), 'utf8') - 2 > schema.maxEncodedBytes
      ) {
        out.push({ category: 'bound', path })
      }

      if (size < (schema.min ?? 0) || (schema.max !== undefined && size > schema.max)) {
        out.push({ category: 'bound', path })
      }

      if (schema.notValues !== undefined && schema.notValues.includes(value)) {
        out.push({ category: 'enum', path })
      }

      if (schema.pattern !== undefined && !new RegExp(`^(?:${schema.pattern})$`, 'u').test(value)) {
        out.push({ category: 'pattern', path })
      }

      if (schema.normalization !== undefined && value.normalize(schema.normalization) !== value) {
        out.push({ category: 'normalization', path })
      }

      return
    }

    case 'integer': {
      if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
        out.push({ category: 'type', path })

        return
      }

      if ((schema.min !== undefined && value < schema.min) || (schema.max !== undefined && value > schema.max)) {
        out.push({ category: 'bound', path })
      }

      return
    }

    case 'boolean':
      if (typeof value !== 'boolean') {
        out.push({ category: 'type', path })
      }

      return

    case 'null':
      if (value !== null) {
        out.push({ category: 'type', path })
      }

      return

    case 'object': {
      if (!isPlainObject(value)) {
        out.push({ category: 'type', path })

        return
      }

      const keys = Object.keys(value)

      if (schema.utf8ByteCount) {
        const [field, countField] = schema.utf8ByteCount

        if (typeof value[field] !== 'string' || Buffer.byteLength(value[field] as string, 'utf8') !== value[countField]) {
          out.push({ category: 'bound', path })
        }
      }

      if (schema.instantSpanMs) {
        const { start, end, min, max } = schema.instantSpanMs
        const hasStart = hasOwn(value, start)
        const hasEnd = hasOwn(value, end)
        const a = hasStart ? parseStrictInstantMs(value[start]) : undefined
        const b = hasEnd ? parseStrictInstantMs(value[end]) : undefined

        if (
          (hasStart && a === null) ||
          (hasEnd && b === null) ||
          (a !== undefined && b !== undefined && a !== null && b !== null && (b - a < min || b - a > max))
        ) {
          out.push({ category: 'bound', path })
        }
      }

      if (
        (schema.minProperties !== undefined && keys.length < schema.minProperties) ||
        (schema.maxProperties !== undefined && keys.length > schema.maxProperties)
      ) {
        out.push({ category: 'bound', path })
      }

      if (
        schema.maxEncodedBytes !== undefined &&
        Buffer.byteLength(canonicalSortedJson(value), 'utf8') > schema.maxEncodedBytes
      ) {
        out.push({ category: 'bound', path })
      }

      const required = schema.required ?? {}
      const optional = schema.optional ?? {}

      for (const [key, child] of Object.entries(required)) {
        if (!hasOwn(value, key)) {
          out.push({ category: 'missing', path: `${path}.${key}` })
        } else {
          checkSchema(child, value[key], `${path}.${key}`, types, out)
        }
      }

      for (const [key, child] of Object.entries(optional)) {
        if (hasOwn(value, key)) {
          checkSchema(child, value[key], `${path}.${key}`, types, out)
        }
      }

      for (const key of keys) {
        if (hasOwn(required as Record<string, unknown>, key) || hasOwn(optional as Record<string, unknown>, key)) {
          continue
        }

        if (!schema.additional) {
          out.push({ category: 'unknown_field', path: `${path}.${key}` })
        } else if (typeof schema.additional === 'object') {
          if (schema.additionalKeys) {
            checkSchema(schema.additionalKeys, key, `${path}.${key}#key`, types, out)
          }

          checkSchema(schema.additional, value[key], `${path}.${key}`, types, out)
        }
      }

      return
    }

    case 'array': {
      if (!Array.isArray(value)) {
        out.push({ category: 'type', path })

        return
      }

      if (value.length < (schema.min ?? 0) || (schema.max !== undefined && value.length > schema.max)) {
        out.push({ category: 'bound', path })
      }

      if (
        schema.maxEncodedBytes !== undefined &&
        Buffer.byteLength(canonicalSortedJson(value), 'utf8') > schema.maxEncodedBytes
      ) {
        out.push({ category: 'bound', path })
      }

      if (schema.unique && new Set(value.map(canonicalSortedJson)).size !== value.length) {
        out.push({ category: 'unique', path })
      }

      if (schema.prefixItems) {
        value.forEach((item, index) => {
          if (index >= schema.prefixItems!.length) {
            out.push({ category: 'bound', path: `${path}[${index}]` })
          } else {
            checkSchema(schema.prefixItems![index]!, item, `${path}[${index}]`, types, out)
          }
        })
      } else if (schema.items) {
        value.forEach((item, index) => checkSchema(schema.items!, item, `${path}[${index}]`, types, out))
      }

      return
    }

    default:
      out.push({ category: 'type', path })
  }
}

const forbiddenMatcherCache = new Map<string, { exact: Set<string>; wildcards: RegExp[] }>()

function forbiddenMatchersFor(direction: string): { exact: Set<string>; wildcards: RegExp[] } {
  const cached = forbiddenMatcherCache.get(direction)

  if (cached) {
    return cached
  }

  const fields = CONTRACT.directions[direction]?.forbidden_fields ?? []
  const exact = new Set<string>()
  const wildcards: RegExp[] = []

  for (const field of fields) {
    if (field.includes('*')) {
      const pattern = field
        .split('*')
        .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*')

      wildcards.push(new RegExp(`^${pattern}$`, 'isu'))
    } else {
      exact.add(field)
    }
  }

  const entry = { exact, wildcards }
  forbiddenMatcherCache.set(direction, entry)

  return entry
}

export function checkForbiddenFields(
  value: unknown,
  direction: string,
  path: string,
  out: AppleMacViolation[]
): void {
  const { exact, wildcards } = forbiddenMatchersFor(direction)

  if (exact.size === 0 && wildcards.length === 0) {
    return
  }

  const visit = (node: unknown, currentPath: string) => {
    if (Array.isArray(node)) {
      node.forEach((child, index) => visit(child, `${currentPath}[${index}]`))

      return
    }

    if (!isPlainObject(node)) {
      return
    }

    for (const [key, child] of Object.entries(node)) {
      if (exact.has(key) || wildcards.some(re => re.test(key))) {
        out.push({ category: 'forbidden_field', path: `${currentPath}.${key}` })
      }

      visit(child, `${currentPath}.${key}`)
    }
  }

  visit(value, path)
}

function lookupPath(value: unknown, dotted: string): unknown {
  let current: unknown = value

  for (const key of dotted.split('.')) {
    if (!isPlainObject(current) || !hasOwn(current, key)) {
      return MISSING
    }

    current = current[key]
  }

  return current
}

function checkInvariants(message: string, body: unknown, out: AppleMacViolation[]): void {
  for (const rule of CONTRACT.invariants) {
    if (rule.message !== message) {
      continue
    }

    if (rule.when) {
      const found = lookupPath(body, rule.when.path)

      if (found === MISSING || !sameValue(found, rule.when.equals)) {
        continue
      }
    }

    if (rule.op === 'same' && typeof rule.left === 'string' && typeof rule.right === 'string') {
      const left = lookupPath(body, rule.left)
      const right = lookupPath(body, rule.right)

      if (left === MISSING || right === MISSING) {
        if (rule.required || (rule.matchPresence && left !== right)) {
          out.push({ category: 'invariant', path: rule.id })
        }

        continue
      }

      if (!sameValue(left, right)) {
        out.push({ category: 'invariant', path: rule.id })
      }
    } else if (rule.op === 'not_same' && typeof rule.left === 'string' && typeof rule.right === 'string') {
      const left = lookupPath(body, rule.left)
      const right = lookupPath(body, rule.right)

      if (left === MISSING || right === MISSING) {
        if (rule.required) {
          out.push({ category: 'invariant', path: rule.id })
        }

        continue
      }

      if (sameValue(left, right)) {
        out.push({ category: 'invariant', path: rule.id })
      }
    } else if (
      (rule.op === 'le' || rule.op === 'eq') &&
      typeof rule.left === 'string' &&
      Array.isArray(rule.right)
    ) {
      const left = lookupPath(body, rule.left)
      const rights = rule.right.map(item => lookupPath(body, item))
      const values = [left, ...rights]

      if (values.some(item => item === MISSING)) {
        if (rule.required) {
          out.push({ category: 'invariant', path: rule.id })
        }

        continue
      }

      if (values.some(item => typeof item !== 'number' || !Number.isSafeInteger(item))) {
        out.push({ category: 'invariant', path: rule.id })
        continue
      }

      const total = (rights as number[]).reduce((sum, item) => sum + item, 0) + (rule.offset ?? 0)

      if ((rule.op === 'le' && (left as number) > total) || (rule.op === 'eq' && (left as number) !== total)) {
        out.push({ category: 'invariant', path: rule.id })
      }
    } else if (rule.op === 'difference_bounds' && typeof rule.left === 'string' && typeof rule.right === 'string') {
      const left = lookupPath(body, rule.left)
      const right = lookupPath(body, rule.right)

      if (left === MISSING || right === MISSING) {
        if (rule.required) {
          out.push({ category: 'invariant', path: rule.id })
        }

        continue
      }

      if (
        typeof left !== 'number' ||
        typeof right !== 'number' ||
        !Number.isSafeInteger(left) ||
        !Number.isSafeInteger(right)
      ) {
        out.push({ category: 'invariant', path: rule.id })
        continue
      }

      const diff = left - right

      if (
        !Number.isSafeInteger(diff) ||
        (rule.min !== undefined && diff < rule.min) ||
        (rule.minExclusive !== undefined && diff <= rule.minExclusive) ||
        (rule.max !== undefined && diff > rule.max) ||
        (rule.maxExclusive !== undefined && diff >= rule.maxExclusive)
      ) {
        out.push({ category: 'invariant', path: rule.id })
      }
    }
  }
}

/** Validates any declared message in `atum.apple-mac/1` (all 53 messages). */
export function validateContractMessage(message: string, value: unknown): AppleMacViolation[] {
  const entry = CONTRACT.messages[message]

  if (!entry) {
    return [{ category: 'enum', path: '$' }]
  }

  const violations: AppleMacViolation[] = []
  checkForbiddenFields(value, entry.direction, '$', violations)
  checkSchema(entry.schema, value, '$', CONTRACT.types, violations)

  if (violations.length === 0) {
    checkInvariants(message, value, violations)
  }

  return violations
}

/** Validates a transition sequence for a declared state machine (`write_effect` or `mac_request_waiter`). */
export function validateStateMachineSequence(
  machineName: 'write_effect' | 'mac_request_waiter',
  sequence: unknown
): AppleMacViolation[] {
  const machine = CONTRACT.state_machines[machineName]

  if (!machine || !isPlainObject(sequence)) {
    return [{ category: 'type', path: '$' }]
  }

  const steps = sequence.steps

  if (!Array.isArray(steps) || steps.length === 0) {
    return [{ category: 'bound', path: '$.steps' }]
  }

  const transitions = new Map<string, string>()

  for (const [from, to, event] of machine.transitions) {
    transitions.set(`${from}\0${event}`, to)
  }

  let state: string | null = null
  const violations: AppleMacViolation[] = []

  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]

    if (
      !isPlainObject(step) ||
      typeof step.from !== 'string' ||
      typeof step.event !== 'string' ||
      typeof step.to !== 'string'
    ) {
      violations.push({ category: 'type', path: `$.steps[${index}]` })

      return violations
    }

    if (index === 0) {
      if (!machine.initial.includes(step.from)) {
        violations.push({ category: 'transition', path: `$.steps[${index}]` })

        return violations
      }

      state = step.from
    }

    const expected = transitions.get(`${state}\0${step.event}`)

    if (step.from !== state || expected === undefined || expected !== step.to) {
      violations.push({ category: 'transition', path: `$.steps[${index}]` })

      return violations
    }

    state = expected
  }

  return violations
}

export function validateAppleMacRequest(
  value: unknown
): { readonly ok: true; readonly value: AppleMacRequestEnvelope } | { readonly ok: false; readonly violations: readonly AppleMacViolation[] } {
  const violations = validateContractMessage('apple_mac.request', value)

  if (violations.length > 0) {
    return { ok: false, violations }
  }

  return { ok: true, value: value as AppleMacRequestEnvelope }
}

export function validateAppleMacProgress(
  value: unknown
): { readonly ok: true; readonly value: AppleMacProgressEnvelope } | { readonly ok: false; readonly violations: readonly AppleMacViolation[] } {
  const violations = validateContractMessage('apple_mac.progress', value)

  if (violations.length > 0) {
    return { ok: false, violations }
  }

  return { ok: true, value: value as AppleMacProgressEnvelope }
}

export function validateAppleMacResponse(
  value: unknown
): { readonly ok: true; readonly value: AppleMacResponseEnvelope } | { readonly ok: false; readonly violations: readonly AppleMacViolation[] } {
  const violations = validateContractMessage('apple_mac.response', value)

  if (violations.length > 0) {
    return { ok: false, violations }
  }

  return { ok: true, value: value as AppleMacResponseEnvelope }
}

export function validateAppleMacCancel(
  value: unknown
): { readonly ok: true; readonly value: AppleMacCancelEnvelope } | { readonly ok: false; readonly violations: readonly AppleMacViolation[] } {
  const violations = validateContractMessage('apple_mac.cancel', value)

  if (violations.length > 0) {
    return { ok: false, violations }
  }

  return { ok: true, value: value as AppleMacCancelEnvelope }
}

export function validateReceiptMetadata(
  value: unknown
): { readonly ok: true; readonly value: AppleMacReceiptMetadata } | { readonly ok: false; readonly violations: readonly AppleMacViolation[] } {
  const violations = validateContractMessage('receipt.metadata', value)

  if (violations.length > 0) {
    return { ok: false, violations }
  }

  return { ok: true, value: value as AppleMacReceiptMetadata }
}
