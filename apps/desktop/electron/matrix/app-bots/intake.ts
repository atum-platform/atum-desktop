import { createHash } from 'node:crypto'

import { appBotDisclosureVersion, type AppDescriptor } from '../../../shared/app-catalog'
import {
  APP_INTAKE_DIRECT_PROFILE,
  type AppBotIntakeSetup,
  type AppBotIntakeSetupState,
  type AppBotIntakeTarget,
  type AppIntakeDraft,
  type IntakeFieldOption,
  type IntakeFieldSpec,
  type IntakeStatus,
  MAX_INTAKE_FIELD_VALUE_LENGTH,
  MAX_INTAKE_FIELDS,
  MAX_INTAKE_OPTIONS,
  parseAppIntakeStatus
} from '../../../shared/app-intake'
import { AppSurfaceError, REMOTE_APP_MANIFEST_PROFILE, safeWebOriginText } from '../../../shared/app-view/protocol'
import { isCanonicalMatrixRoomId } from '../../../shared/matrix-app-bot-dm'
import type { MatrixAccount } from '../account'
import { readDomainJson } from '../domain'

import { appBotIntakeAuthorized } from './authority'

const profile = APP_INTAKE_DIRECT_PROFILE
const providerPath = '/api/atum/native-intake/v1'
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u
const opaque = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u
const fieldName = /^[a-z][a-z0-9_]{0,63}$/u
const schemaRevision = /^[A-Za-z0-9._-]{1,128}$/u
const locale = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u
const MAX_BODY = 128 * 1024

interface Binding {
  app_version_id: string
  initiation_id: string
  link_epoch: number
  session_id: string
}

interface IntakePort {
  account: Pick<MatrixAccount, 'appRequest' | 'appBotRequest' | 'appIntakeRequest' | 'appDirectIntakeRequest'>
  accountResource: string
  app: AppDescriptor
  current(): boolean
  canSubmit?(): boolean
  start(sessionId: string): Promise<string>
  open(roomId: string): Promise<void>
}

/** One explicitly opened intake dialog per authenticated Matrix window. */
export function createIntakeDialogLifetime() {
  let active: { sender: number; appId: string; roomId: string; id: string } | undefined

  return {
    begin(sender: number, appId: string, roomId: string, id: unknown) {
      if (!matches(id, uuid)) {
        fail('app_surface_cancelled')
      }
      active = { sender, appId, roomId, id }
    },
    cancel(sender: number, id: unknown) {
      if (active?.sender === sender && active.id === id) {
        active = undefined
      }
    },
    current(sender: number, appId: string, roomId: string, id: unknown) {
      return active?.sender === sender && active.appId === appId && active.roomId === roomId && active.id === id
    }
  }
}

interface Submission {
  draft: unknown
  values: unknown
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function fail(code = 'app_surface_unavailable'): never {
  throw new AppSurfaceError(code)
}

function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

function appIntakeTarget(value: unknown, app: AppDescriptor): AppBotIntakeTarget {
  const target = record(value)
  if (!target || target.appVersionId !== app.app_version_id || target.profile !== (app.intake_profile ?? null) ||
      !matches(target.locale, locale) || target.locale.length > 32) {
    return fail('app_surface_cancelled')
  }
  return {
    appVersionId: app.app_version_id, profile: app.intake_profile ?? null, locale: target.locale,
    ...(typeof target.linkKey === 'string' ? { linkKey: target.linkKey } : {})
  }
}

function parseBinding(value: unknown): Binding {
  const body = record(value)
  if (!body || !matches(body.app_version_id, uuid) || !matches(body.initiation_id, uuid) ||
      !matches(body.session_id, uuid) || typeof body.link_epoch !== 'number' ||
      !Number.isInteger(body.link_epoch) || body.link_epoch < 1 || body.link_epoch > 2_147_483_647) {
    return fail()
  }
  return {
    app_version_id: body.app_version_id,
    initiation_id: body.initiation_id,
    link_epoch: body.link_epoch,
    session_id: body.session_id
  }
}

function boundResponse(value: unknown, binding: Binding): Record<string, unknown> {
  const body = record(value)
  const actual = record(body?.binding)
  if (!body || body.profile !== profile || !actual ||
      actual.app_version_id !== binding.app_version_id || actual.initiation_id !== binding.initiation_id ||
      actual.link_epoch !== binding.link_epoch || actual.session_id !== binding.session_id) {
    return fail()
  }
  return body
}

function boundedCopy(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim() !== '' && !/\p{Cc}/u.test(value) && Array.from(value).length <= max
}

function options(value: unknown): IntakeFieldOption[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_INTAKE_OPTIONS) {
    return fail()
  }
  const seen = new Set<string>()
  return value.map(entry => {
    const option = record(entry)
    if (!option || !boundedCopy(option.value, MAX_INTAKE_FIELD_VALUE_LENGTH) ||
        !boundedCopy(option.label, 1000) || seen.has(option.value)) {
      return fail()
    }
    seen.add(option.value)
    return { value: option.value, label: option.label }
  })
}

function parseForm(body: Record<string, unknown>, language: string, binding: Binding): IntakeStatus & { draft: AppIntakeDraft } {
  if (body.state !== 'form' || !matches(body.schema_revision, schemaRevision) || body.locale !== language ||
      !Array.isArray(body.fields) || body.fields.length < 1 || body.fields.length > MAX_INTAKE_FIELDS) {
    return fail()
  }

  const names = new Set<string>()
  const fields = body.fields.map((entry): IntakeFieldSpec => {
    const field = record(entry)
    if (!field || !matches(field.name, fieldName) || names.has(field.name) ||
        !boundedCopy(field.label, 1000) || typeof field.required !== 'boolean' ||
        (field.type !== 'text' && field.type !== 'date' && field.type !== 'time' && field.type !== 'select')) {
      return fail()
    }
    names.add(field.name)
    return {
      name: field.name, type: field.type, label: field.label, required: field.required,
      placeholder: null, options: field.type === 'select' ? options(field.options) : []
    }
  })

  return { complete: false, fields, draft: { schemaRevision: body.schema_revision, sessionId: binding.session_id } }
}

function submitValues(value: unknown, fields: IntakeFieldSpec[]) {
  const supplied = record(value)
  const entries = supplied && Object.entries(supplied)
  if (!entries || entries.length > fields.length) {
    return fail('intake_values_invalid')
  }
  const values: Record<string, string> = {}
  for (const [name, answer] of entries) {
    const field = fields.find(candidate => candidate.name === name)
    if (!field || typeof answer !== 'string' || Array.from(answer).length > MAX_INTAKE_FIELD_VALUE_LENGTH ||
        (field.type === 'select' && !field.options.some(option => option.value === answer)) ||
        (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/u.test(answer)) ||
        (field.type === 'time' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(answer))) {
      return fail('intake_values_invalid')
    }
    values[name] = answer
  }
  if (fields.some(field => field.required && (!Object.hasOwn(values, field.name) || !values[field.name].trim()))) {
    return fail('intake_values_invalid')
  }
  return values
}

function live(port: IntakePort) {
  if (!port.current()) {
    fail('app_surface_cancelled')
  }
}

async function requireConsent(port: IntakePort) {
  live(port)
  const status = await port.account.appBotRequest(port.app.app, 'read')
  live(port)
  if (!appBotIntakeAuthorized(status, appBotDisclosureVersion(port.app))) {
    fail('app_surface_unavailable')
  }
}

export async function readAppIntakeSetup(port: IntakePort, target: unknown): Promise<{
  state: AppBotIntakeSetupState
  initiationId: string | null
}> {
  if (appIntakeTarget(target, port.app).profile !== profile) {
    return fail()
  }
  live(port)
  const response = await port.account.appDirectIntakeRequest(port.app.app, 'setup', port.current)
  live(port)
  const setup = record(response.body)
  if (response.status !== 200 || !setup || setup.profile !== profile || setup.app_version_id !== port.app.app_version_id) {
    return fail()
  }
  if (setup.state === 'connect' || setup.state === 'waiting') {
    return { state: setup.state, initiationId: null }
  }
  if (setup.state === 'ready' && matches(setup.initiation_id, uuid)) {
    return { state: 'ready', initiationId: setup.initiation_id }
  }
  return fail()
}

export function projectAppIntakeSetup(setup: Awaited<ReturnType<typeof readAppIntakeSetup>>): AppBotIntakeSetup {
  if (setup.state === 'ready' && setup.initiationId) {
    return { state: 'ready', linkKey: readyLinkKey(setup.initiationId) }
  }
  return { state: setup.state === 'connect' ? 'connect' : 'waiting' }
}

function readyLinkKey(initiationId: string): string {
  return createHash('sha256').update(initiationId).digest('hex')
}

async function verifiedOrigin(port: IntakePort) {
  const workspace = record(await port.account.appRequest(
    { app: port.app.app, action: 'manifest' }, undefined, { nativeIntake: true, current: port.current }
  ))
  const manifest = record(workspace?.manifest)
  const identity = record(manifest?.app)
  const origin = safeWebOriginText(workspace?.web_origin)
  if (workspace?.profile !== 'atum.app-workspace/1' || manifest?.profile !== REMOTE_APP_MANIFEST_PROFILE ||
      manifest.intake_profile !== profile || identity?.id !== port.app.app_id || identity.slug !== port.app.app ||
      identity.app_version_id !== port.app.app_version_id || !origin || origin !== workspace.web_origin) {
    return fail()
  }
  const host = new URL(origin).hostname
  if (host === new URL(port.accountResource).hostname || host === 'api.atumplatform.com') {
    return fail()
  }
  return origin
}

async function providerRequest(
  port: IntakePort, origin: string, token: string, expires: number, language: string, payload?: unknown
) {
  const bodyText = payload ? JSON.stringify(payload) : undefined
  live(port)
  if (payload && port.canSubmit?.() === false) {
    return fail('app_surface_cancelled')
  }
  if (Date.now() >= expires) {
    return fail()
  }
  const response = await fetch(origin + providerPath, {
    method: payload ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Accept-Language': language,
      ...(payload ? { 'Content-Type': 'application/json' } : {})
    },
    ...(bodyText === undefined ? {} : { body: bodyText }),
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000)
  })

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    return fail()
  }
  const body = await readDomainJson(response, MAX_BODY)
  live(port)
  return { status: response.status, body }
}

async function redeem(port: IntakePort, body: Record<string, unknown>, binding: Binding): Promise<IntakeStatus> {
  if (body.state !== 'complete' || !matches(body.receipt, opaque)) {
    return fail()
  }
  const payload = { profile, binding, receipt: body.receipt }
  const complete = () => port.account.appDirectIntakeRequest(port.app.app, 'complete', port.current, payload)
  let response = await complete()
  live(port)
  let started: string | undefined

  if (response.status === 409 && record(response.body)?.error === 'room_pending') {
    live(port)
    started = await port.start(binding.session_id)
    response = await complete()
  }
  if (response.status !== 200) {
    return fail()
  }
  const room = boundResponse(response.body, binding).room_id
  if (!isCanonicalMatrixRoomId(room) || (started !== undefined && started !== room)) {
    return fail()
  }
  live(port)
  if (started === undefined) {
    await port.open(room)
  }
  live(port)
  return { complete: true, fields: [] }
}

export async function appBotIntake(
  port: IntakePort, requestedTarget: unknown, submission?: Submission
): Promise<IntakeStatus> {
  const target = appIntakeTarget(requestedTarget, port.app)
  if (target.profile === null) {
    await requireConsent(port)
    return parseAppIntakeStatus(await port.account.appIntakeRequest(
      port.app.app, submission ? 'submit' : 'read', submission?.values,
      { appId: port.app.app_id, appVersionId: target.appVersionId,
        current: () => port.current() && (!submission || port.canSubmit?.() !== false) }
    ))
  }
  if (target.profile !== profile) {
    return fail()
  }

  const setup = await readAppIntakeSetup(port, target)
  if (setup.state !== 'ready' || !setup.initiationId) {
    return fail()
  }
  if (target.linkKey && target.linkKey !== readyLinkKey(setup.initiationId)) {
    return fail('app_intake_link_changed')
  }
  await requireConsent(port)
  const origin = await verifiedOrigin(port)
  const authority = await port.account.appDirectIntakeRequest(port.app.app, 'authority', port.current, {
    profile, app_version_id: target.appVersionId, initiation_id: setup.initiationId, locale: target.locale
  })
  const grant = record(authority.body)
  if (authority.status !== 200 || !grant || grant.profile !== profile || grant.origin !== origin ||
      !matches(grant.token, opaque) || typeof grant.issued_at !== 'string' || typeof grant.expires_at !== 'string') {
    return fail()
  }
  const binding = parseBinding(grant.binding)
  const issued = Date.parse(grant.issued_at)
  const expires = Date.parse(grant.expires_at)
  if (binding.app_version_id !== target.appVersionId || binding.initiation_id !== setup.initiationId ||
      !Number.isFinite(issued) || !Number.isFinite(expires) || expires <= issued || expires - issued > 300_000) {
    return fail()
  }

  // Read with the current grant before prompting or writing. An earlier POST may have saved
  // the form even if its response was lost. A relink or changed revision invalidates the draft.
  const token = grant.token
  const askProvider = (payload?: unknown) => providerRequest(port, origin, token, expires, target.locale, payload)
  const status = await askProvider()
  if (status.status !== 200) {
    return fail()
  }
  const body = boundResponse(status.body, binding)
  if (body.state === 'complete') {
    return redeem(port, body, binding)
  }

  const form = parseForm(body, target.locale, binding)
  const draft = record(submission?.draft)
  if (!submission || draft?.schemaRevision !== form.draft.schemaRevision || draft.sessionId !== form.draft.sessionId) {
    return form
  }

  const response = await askProvider({ profile, schema_revision: form.draft.schemaRevision, values: submitValues(submission.values, form.fields) })
  const outcome = boundResponse(response.body, binding)
  if (response.status === 200) {
    return redeem(port, outcome, binding)
  }
  if (response.status === 409) {
    return parseForm(outcome, target.locale, binding)
  }
  if (response.status === 400 && outcome.state === 'invalid') {
    const field = form.fields.find(item => item.name === outcome.field)
    throw new AppSurfaceError('intake_values_invalid', 400, null, field ? { field: field.name } : null)
  }
  return fail()
}
