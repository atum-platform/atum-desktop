import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { SettingsRow, SettingsSection, SettingsStatus } from '@/matrix/settings-row'

import type { MatrixWorkViewState } from '../../../shared/matrix-work'
import type {
  MatrixWorkPhoneBridge,
  WorkPhoneDirectoryPhone,
  WorkPhoneProjectSummary,
  WorkPhoneStatusSnapshot
} from '../../../shared/matrix-work-phone'

import { formatWorkPhoneCopy, workPhoneSettingsCopy, type WorkPhoneSettingsCopy } from './phone-settings-copy'
import { AttestProjectDialog, EditAccessDialog, PairPhoneDialog } from './phone-settings-dialogs'
import {
  actionErrorMessage,
  blockedStateFor,
  formatPairedDate,
  isConfirmedPersonal,
  paneState,
  permissionsList,
  phoneName,
  projectBadge,
  projectBadgeLabel,
  projectHint,
  sharedProjectCount,
  statusPill,
  summaryPhones,
  summaryProjects,
  type WorkPhoneBlockedState,
  type WorkPhoneErrorKind,
  workPhoneErrorKind,
  type WorkPhonePaneState
} from './phone-settings-model'

/**
 * Settings › This Mac › Work › Phone access (RD-7 Mobile Work, Desktop slice 3).
 *
 * Default OFF, fail closed: nothing is drawn until main's `status()` answers, and nothing at all while it reports the
 * feature off (`enabled: false` without `managed`), so a build without the flag shows no phone chrome and never asks
 * for the phone list. Once on, the pane says why phones cannot reach this Mac (managed, company Mac, Work off or
 * starting, update, connection, session) or lists the owner's phones and this Mac's projects.
 *
 * Projects take two separately worded owner acts (§4, §7.4): "Confirm as personal" (its own dialog) and the per-project
 * "Phone access" switch, which stays off and disabled until the project is confirmed personal. Act 1 never touches the
 * switch.
 *
 * Every bridge answer is checked against a monotonic token before it is drawn: a status read that started before a
 * newer answer landed is dropped, only the latest phone list is kept, and nothing is drawn after unmount.
 */
export function WorkPhoneSettings({
  bridge = window.atumMatrix?.workPhone,
  workView
}: {
  bridge?: MatrixWorkPhoneBridge
  workView: MatrixWorkViewState
}) {
  const { locale } = useI18n()
  const copy = workPhoneSettingsCopy(locale)
  const [snapshot, setSnapshot] = useState<WorkPhoneStatusSnapshot | null>(null)
  const [statusFailed, setStatusFailed] = useState(false)
  const [phones, setPhones] = useState<WorkPhoneDirectoryPhone[] | null>(null)
  const [phonesError, setPhonesError] = useState<string | null>(null)
  const [blocked, setBlocked] = useState<WorkPhoneBlockedState | undefined>(undefined)
  const [refreshing, setRefreshing] = useState(false)
  const [removedElsewhere, setRemovedElsewhere] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [pair, setPair] = useState<{ phoneId?: string } | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [attesting, setAttesting] = useState<string | null>(null)
  const [switching, setSwitching] = useState<Record<string, { enabled: boolean; viewGen: number }>>({})
  const [removingPhones, setRemovingPhones] = useState<ReadonlySet<string>>(() => new Set())
  const [seenPersonal, setSeenPersonal] = useState<ReadonlySet<string>>(() => new Set())
  const [syncedViewGen, setSyncedViewGen] = useState(-1)

  const mounted = useRef(true)
  const issued = useRef(0)
  const applied = useRef(0)
  const phonesIssued = useRef(0)
  const switchingRef = useRef(new Set<string>())
  const removingFlightsRef = useRef(new Map<string, Promise<void>>())
  const snapshotRef = useRef<WorkPhoneStatusSnapshot | null>(null)
  const workViewRef = useRef(workView)
  const viewGenRef = useRef(0)

  if (workViewRef.current !== workView) {
    workViewRef.current = workView
    viewGenRef.current += 1
  }

  const currentViewGen = viewGenRef.current

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  /** Draw a status answer unless a newer one already landed or the Work view restarted mid-flight. */
  const apply = useCallback((next: WorkPhoneStatusSnapshot, token: number, forViewGen: number): boolean => {
    if (!mounted.current || token <= applied.current || forViewGen !== viewGenRef.current) {
      return false
    }

    applied.current = token
    snapshotRef.current = next
    setSnapshot(next)
    setSyncedViewGen(forViewGen)
    setStatusFailed(false)
    setSeenPersonal(previous => {
      const personal = next.projects.filter(isConfirmedPersonal).map(project => project.projectId)

      if (personal.every(id => previous.has(id))) {
        return previous
      }

      return new Set([...previous, ...personal])
    })

    return true
  }, [])

  const readStatus = useCallback(async (): Promise<WorkPhoneStatusSnapshot | null> => {
    if (!bridge) {
      return null
    }

    const token = ++issued.current
    const forViewGen = viewGenRef.current

    try {
      const next = await bridge.status()

      if (forViewGen !== viewGenRef.current) {
        return null
      }

      apply(next, token, forViewGen)

      return mounted.current && applied.current === token ? next : snapshotRef.current
    } catch {
      // Before the first answer the pane stays undrawn (fail closed); after it, say the settings could not load.
      if (mounted.current && forViewGen === viewGenRef.current && token > applied.current && snapshotRef.current) {
        setStatusFailed(true)
      }

      return null
    }
  }, [apply, bridge])

  /** A mutation's snapshot is the newest truth for its own Work view generation; pre-restart snapshots are dropped. */
  const applyMutation = useCallback(
    (next: WorkPhoneStatusSnapshot, startedViewGen: number, phoneId?: string): boolean => {
      if (!apply(next, ++issued.current, startedViewGen)) {
        return false
      }

      // Pair, edit and remove return the saved grants. Never offer the old grants for a second edit
      // while the directory reload is pending or if it fails.
      if (phoneId) {
        const saved = next.pairedPhones.find(item => item.phoneId === phoneId)
        setPhones(previous => previous?.map(phone => {
          if (phone.phoneId !== phoneId) {
            return phone
          }

          const grants = saved?.phoneEpoch === phone.phoneEpoch ? saved : undefined

          return {
            ...phone,
            paired: Boolean(grants?.read),
            grants: { read: Boolean(grants?.read), reply: Boolean(grants?.reply), decide: Boolean(grants?.decide) }
          }
        }) ?? null)
      }

      return true
    },
    [apply]
  )

  const loadPhones = useCallback(async () => {
    if (!bridge) {
      return
    }

    const token = ++phonesIssued.current

    try {
      const list = await bridge.listPhones()

      if (!mounted.current || token !== phonesIssued.current) {
        return
      }

      const pairedBefore = new Set(snapshotRef.current?.pairedPhones.map(phone => phone.phoneId) ?? [])
      setRemovedElsewhere(
        list
          .filter(phone => phone.state === 'revoked' && pairedBefore.has(phone.phoneId))
          .map(phone => phoneName(phone, copy.phonesSectionTitle))
      )
      setPhones(list)
      setPhonesError(null)
      setBlocked(undefined)
    } catch (error) {
      if (!mounted.current || token !== phonesIssued.current) {
        return
      }

      const kind = workPhoneErrorKind(error)
      const pane = blockedStateFor(kind)

      if (kind === 'disabled' || kind === 'managed' || kind === 'stateChanged') {
        void readStatus()
      }

      if (pane) {
        setBlocked(pane)
      } else {
        setPhonesError(actionErrorMessage(copy, kind, copy.errorPhonesLoadFailed))
      }
    }
  }, [bridge, copy, readStatus])

  const canListFor = useCallback((next: WorkPhoneStatusSnapshot | null, view: MatrixWorkViewState): boolean => {
    return Boolean(next && paneState(next, view, undefined) === 'ready')
  }, [])

  const statusFreshForView = syncedViewGen === currentViewGen
  const reportedState = snapshot ? paneState(snapshot, workView, blocked) : 'hidden'
  // A restart can go straight to starting without an intervening off view. Retire the previous
  // view's dialogs and project controls until this view has its own status.
  const state: WorkPhonePaneState = !statusFreshForView && reportedState === 'ready' ? 'workNotReady' : reportedState
  // The phone list is asked for only after status has answered for the current Work view and reports ready: never when OFF or stale across a restart.
  const canList = statusFreshForView && canListFor(snapshot, workView)

  useEffect(() => {
    void readStatus()
    const onFocus = () => void readStatus()
    window.addEventListener('focus', onFocus)

    return () => window.removeEventListener('focus', onFocus)
  }, [readStatus, workView])

  useEffect(() => {
    if (state !== 'ready') {
      // Never retain open dialogs across Work off/restart or blocked transitions (prevents cached codes from reopening).
      setPair(null)
      setEditing(null)
      setRemoving(null)
      setAttesting(null)
    }

    if (!canList) {
      phonesIssued.current += 1
      setPhones(null)
      setPhonesError(null)
      setBlocked(undefined)
    }
  }, [canList, state])

  useEffect(() => {
    if (canList && phones === null && !blocked) {
      void loadPhones()
    }
  }, [blocked, canList, loadPhones, phones])

  const refresh = async () => {
    if (refreshing) {
      return
    }

    const startedViewGen = viewGenRef.current
    setRefreshing(true)
    setNotice(null)
    setFailure(null)

    try {
      const latest = await readStatus()

      if (mounted.current && startedViewGen === viewGenRef.current && canListFor(latest, workViewRef.current)) {
        await loadPhones()
      }
    } finally {
      if (mounted.current) {
        setRefreshing(false)
      }
    }
  }

  const directory = useMemo(() => phones ?? [], [phones])
  const paired = directory.filter(phone => phone.state === 'active' && phone.paired)
  const ready = directory.filter(phone => phone.state === 'active' && !phone.paired)

  if (!bridge || !snapshot || state === 'hidden') {
    return null
  }

  const shared = sharedProjectCount(snapshot)
  const pill = statusPill(snapshot, state)

  const pillWords = {
    active: copy.statusActive,
    off: copy.statusOff,
    paused: copy.statusPaused,
    unavailable: copy.statusUnavailable
  }[pill]

  const pairedCount = state === 'ready' ? snapshot.pairedPhones.length : 0

  /** A mutation failed: map it to one locked sentence, and re-read when the ground moved under it. */
  const failureFor = (error: unknown, fallback: string, extra?: Parameters<typeof actionErrorMessage>[3]): Error => {
    if (!mounted.current || currentViewGen !== viewGenRef.current) {
      return new Error(copy.errorStateChangedNotice)
    }

    const kind: WorkPhoneErrorKind = workPhoneErrorKind(error)

    if (kind === 'managed' || kind === 'disabled') {
      void readStatus()
    } else if (kind === 'stateChanged' || kind === 'folderChanged') {
      void readStatus().then(latest => {
        if (mounted.current && currentViewGen === viewGenRef.current && canListFor(latest, workViewRef.current)) {
          void loadPhones()
        }
      })
    }

    return new Error(actionErrorMessage(copy, kind, fallback, extra))
  }

  const nameOf = (phoneId: string) => {
    const phone = directory.find(item => item.phoneId === phoneId) ?? snapshot.pairedPhones.find(item => item.phoneId === phoneId)

    return phone ? phoneName(phone, copy.pairModalPhonePickerLabel) : copy.pairModalPhonePickerLabel
  }

  const confirmPair = async (phone: WorkPhoneDirectoryPhone, choice: { decide: boolean; reply: boolean }) => {
    const startedViewGen = viewGenRef.current
    const name = phoneName(phone, copy.pairModalPhonePickerLabel)
    let next: WorkPhoneStatusSnapshot

    try {
      next = await bridge.confirmPhone({
        phoneId: phone.phoneId,
        phoneEpoch: phone.phoneEpoch,
        identityKey: phone.identityKey,
        approvalKey: phone.approvalKey,
        enrollmentEpoch: phone.enrollmentEpoch,
        ...(phone.pairingCode ? { pairingCode: phone.pairingCode } : {}),
        reply: choice.reply,
        decide: choice.decide
      })
    } catch (error) {
      throw failureFor(error, formatWorkPhoneCopy(copy.errorPairFailed, { phone: name }))
    }

    if (!applyMutation(next, startedViewGen, phone.phoneId)) {
      return
    }

    if (mounted.current) {
      setPair(null)
      setNotice(formatWorkPhoneCopy(copy.phonePairedToast, { phone: name }))

      if (canListFor(next, workViewRef.current)) {
        void loadPhones()
      }
    }
  }

  const saveAccess = async (phoneId: string, choice: { decide: boolean; reply: boolean }) => {
    const startedViewGen = viewGenRef.current
    const name = nameOf(phoneId)
    let next: WorkPhoneStatusSnapshot

    try {
      next = await bridge.updatePhoneGrants({ phoneId, reply: choice.reply, decide: choice.decide })
    } catch (error) {
      throw failureFor(error, formatWorkPhoneCopy(copy.errorSaveAccessFailed, { phone: name }))
    }

    if (!applyMutation(next, startedViewGen, phoneId)) {
      return
    }

    if (mounted.current) {
      setEditing(null)
      setNotice(formatWorkPhoneCopy(copy.phoneAccessSavedToast, { phone: name }))

      if (canListFor(next, workViewRef.current)) {
        void loadPhones()
      }
    }
  }

  const removePhone = (phoneId: string): Promise<void> => {
    const existing = removingFlightsRef.current.get(phoneId)

    if (existing) {
      return existing
    }

    const startedViewGen = viewGenRef.current
    const name = nameOf(phoneId)

    setRemovingPhones(previous => new Set([...previous, phoneId]))

    const flight = (async () => {
      let next: WorkPhoneStatusSnapshot

      try {
        next = await bridge.removePhone({ phoneId })
      } catch (error) {
        throw failureFor(error, formatWorkPhoneCopy(copy.errorRemovePhoneFailed, { phone: name }))
      } finally {
        removingFlightsRef.current.delete(phoneId)

        if (mounted.current) {
          setRemovingPhones(previous => {
            if (!previous.has(phoneId)) {
              return previous
            }

            const updated = new Set(previous)
            updated.delete(phoneId)

            return updated
          })
        }
      }

      if (!applyMutation(next, startedViewGen, phoneId)) {
        return
      }

      if (mounted.current) {
        setNotice(formatWorkPhoneCopy(copy.phoneRemovedToast, { phone: name }))

        if (canListFor(next, workViewRef.current)) {
          void loadPhones()
        }
      }
    })()

    removingFlightsRef.current.set(phoneId, flight)

    return flight
  }

  const attestProject = async (project: WorkPhoneProjectSummary) => {
    const startedViewGen = viewGenRef.current
    let next: WorkPhoneStatusSnapshot

    try {
      // Act 1 only: the owner's personal confirmation. The phone access switch is a separate act and is not touched.
      next = await bridge.attestPersonalProject({ projectId: project.projectId })
    } catch (error) {
      throw failureFor(error, formatWorkPhoneCopy(copy.errorAttestFailed, { project: project.title }), {
        restricted: formatWorkPhoneCopy(copy.errorAttestRestricted, { project: project.title })
      })
    }

    if (!applyMutation(next, startedViewGen)) {
      return
    }

    if (mounted.current) {
      setAttesting(null)
      const updated = next.projects.find(item => item.projectId === project.projectId)

      if (updated && isConfirmedPersonal(updated)) {
        setFailure(null)
        setNotice(formatWorkPhoneCopy(copy.projectConfirmedToast, { project: project.title }))
      } else if (updated && (updated.classification === 'restricted' || updated.classification === 'company')) {
        setNotice(null)
        setFailure(formatWorkPhoneCopy(copy.errorAttestRestricted, { project: project.title }))
      } else {
        setNotice(null)
        setFailure(formatWorkPhoneCopy(copy.errorAttestFailed, { project: project.title }))
      }
    }
  }

  /** Act 2: the per-project switch. One request per project at a time; the switch shows the wish while it travels. */
  const setProjectSwitch = async (project: WorkPhoneProjectSummary, enabled: boolean) => {
    if (switchingRef.current.has(project.projectId)) {
      return
    }

    const startedViewGen = viewGenRef.current
    switchingRef.current.add(project.projectId)
    setSwitching(previous => ({ ...previous, [project.projectId]: { enabled, viewGen: startedViewGen } }))
    setNotice(null)
    setFailure(null)

    try {
      const next = await bridge.setProjectPhoneSwitch({ projectId: project.projectId, enabled })

      if (!applyMutation(next, startedViewGen)) {
        return
      }

      if (mounted.current) {
        setNotice(formatWorkPhoneCopy(enabled ? copy.projectSwitchOnToast : copy.projectSwitchOffToast, { project: project.title }))
      }
    } catch (error) {
      if (mounted.current && startedViewGen === viewGenRef.current) {
        setFailure(
          failureFor(error, formatWorkPhoneCopy(copy.errorProjectSwitchFailed, { project: project.title }), {
            folderChanged: formatWorkPhoneCopy(copy.errorProjectFolderChanged, { project: project.title })
          }).message
        )
      }
    } finally {
      switchingRef.current.delete(project.projectId)

      if (mounted.current) {
        setSwitching(previous => {
          const { [project.projectId]: _done, ...rest } = previous

          return rest
        })
      }
    }
  }

  const editingPhone = editing ? directory.find(phone => phone.phoneId === editing) : undefined
  const attestingProject = attesting ? snapshot.projects.find(project => project.projectId === attesting) ?? null : null

  return (
    <>
      <SettingsSection
        action={
          <Button
            aria-busy={refreshing || undefined}
            data-work-phone-refresh=""
            disabled={refreshing}
            onClick={() => void refresh()}
            size="micro"
            type="button"
            variant="text"
          >
            {refreshing ? copy.refreshingStatus : copy.refreshAction}
          </Button>
        }
        data-work-phone-settings=""
        data-work-phone-state={state}
        foot={copy.privacyFootnote}
        help={copy.paneSubtitle}
        title={copy.paneTitle}
      >
        <SettingsRow
          control={
            <SettingsStatus data-work-phone-pill={pill} done={pill === 'active'}>
              {pillWords}
            </SettingsStatus>
          }
          help={state === 'ready' ? summaryProjects(copy, shared) : undefined}
          title={state === 'ready' ? summaryPhones(copy, pairedCount) : copy.paneTitle}
        />
        <PaneStateRow copy={copy} onRetry={() => void refresh()} retrying={refreshing} state={state} />
      </SettingsSection>

      {statusFailed && (
        <NoticeBand data-work-phone-load-failed="" role="alert">
          <span className="block font-medium">{copy.errorLoadFailedTitle}</span>
          {copy.errorLoadFailedBody}
        </NoticeBand>
      )}
      {notice && (
        <NoticeBand data-work-phone-notice="" role="status" tone="notice">
          {notice}
        </NoticeBand>
      )}
      {failure && (
        <NoticeBand data-work-phone-failure="" role="alert">
          {failure}
        </NoticeBand>
      )}

      {state === 'ready' && (
        <>
          <SettingsSection
            action={
              ready.length > 0 ? (
                <Button data-work-phone-pair-open="" onClick={() => setPair({})} size="micro" type="button" variant="text">
                  {copy.pairPhoneAction}
                </Button>
              ) : undefined
            }
            before={removedElsewhere.map(name => (
              <NoticeBand key={name} role="status" tone="notice">
                {formatWorkPhoneCopy(copy.phoneRemovedElsewhereNotice, { phone: name })}
              </NoticeBand>
            ))}
            data-work-phone-phones=""
            help={copy.phonesSectionDescription}
            title={copy.phonesSectionTitle}
          >
            {phones === null && !phonesError && <SettingsRow help={copy.loadingPane} title={copy.phonesSectionTitle} />}
            {phonesError && (
              <SettingsRow
                control={
                  <Button onClick={() => void refresh()} size="sm" type="button" variant="outline">
                    {copy.retryAction}
                  </Button>
                }
                help={phonesError}
                title={copy.phonesSectionTitle}
              />
            )}
            {phones !== null && paired.length === 0 && ready.length === 0 && (
              <SettingsRow data-work-phone-empty="" help={copy.emptyPhonesBody} title={copy.emptyPhonesTitle} />
            )}
            {paired.length > 0 && <GroupHeading>{copy.pairedPhonesHeading}</GroupHeading>}
            {paired.map(phone => {
              const name = phoneName(phone, copy.pairModalPhonePickerLabel)
              const pairedAt = snapshot.pairedPhones.find(item => item.phoneId === phone.phoneId)?.pairedAt

              const access = formatWorkPhoneCopy(copy.phonePermissionsSummary, {
                permissions: permissionsList(copy, phone.grants, locale)
              })

              return (
                <SettingsRow
                  control={
                    <span className="flex items-center gap-1.5">
                      <Button onClick={() => setEditing(phone.phoneId)} size="sm" type="button" variant="outline">
                        {copy.editPhoneAccessAction}
                      </Button>
                      <Button
                        disabled={removingPhones.has(phone.phoneId)}
                        onClick={() => setRemoving(phone.phoneId)}
                        size="sm"
                        type="button"
                        variant="textDestructive"
                      >
                        {removingPhones.has(phone.phoneId) ? copy.removePhoneRemovingAction : copy.removePhoneAction}
                      </Button>
                    </span>
                  }
                  data-work-phone-paired={phone.phoneId}
                  help={pairedAt ? `${access} · ${formatWorkPhoneCopy(copy.phonePairedOn, { date: formatPairedDate(locale, pairedAt) })}` : access}
                  key={phone.phoneId}
                  title={name}
                />
              )
            })}
            {ready.length > 0 && <GroupHeading>{copy.availablePhonesHeading}</GroupHeading>}
            {paired.length === 0 && ready.length > 0 && <SettingsRow help={copy.emptyPairedPhonesHint} title={copy.phoneStatusNotPaired} />}
            {ready.map(phone => (
              <SettingsRow
                control={
                  <Button onClick={() => setPair({ phoneId: phone.phoneId })} size="sm" type="button" variant="outline">
                    {copy.setUpPhoneAction}
                  </Button>
                }
                data-work-phone-ready={phone.phoneId}
                help={copy.phoneStatusNotPaired}
                key={phone.phoneId}
                title={phoneName(phone, copy.pairModalPhonePickerLabel)}
              />
            ))}
          </SettingsSection>

          <SettingsSection
            before={
              snapshot.pairedPhones.length > 0 && shared === 0 ? (
                <NoticeBand data-work-phone-no-projects="" role="status" tone="notice">
                  {copy.pairedNoProjectsNotice}
                </NoticeBand>
              ) : undefined
            }
            data-work-phone-projects=""
            help={copy.projectsSectionDescription}
            title={copy.projectsSectionTitle}
          >
            {snapshot.projects.length === 0 && (
              <SettingsRow data-work-phone-projects-empty="" help={copy.emptyProjectsBody} title={copy.emptyProjectsTitle} />
            )}
            {snapshot.projects.map(project => (
              <ProjectRow
                copy={copy}
                key={project.projectId}
                onAttest={() => setAttesting(project.projectId)}
                onSwitch={enabled => void setProjectSwitch(project, enabled)}
                pending={switching[project.projectId]?.viewGen === currentViewGen ? switching[project.projectId]?.enabled : undefined}
                project={project}
                seenPersonal={seenPersonal}
                switching={switching[project.projectId] !== undefined}
              />
            ))}
          </SettingsSection>

          <PairPhoneDialog
            copy={copy}
            initialPhoneId={pair?.phoneId}
            onClose={() => setPair(null)}
            onConfirm={confirmPair}
            open={pair !== null}
            phones={ready}
          />
          <EditAccessDialog
            copy={copy}
            grants={{ reply: editingPhone?.grants.reply ?? false, decide: editingPhone?.grants.decide ?? false }}
            name={editing ? nameOf(editing) : ''}
            onClose={() => setEditing(null)}
            onSave={choice => (editing ? saveAccess(editing, choice) : Promise.resolve())}
            open={Boolean(editingPhone)}
          />
          <ConfirmDialog
            busyLabel={copy.removePhoneRemovingAction}
            cancelLabel={copy.cancelAction}
            confirmLabel={copy.removePhoneConfirmAction}
            description={removing ? formatWorkPhoneCopy(copy.removePhoneConfirmBody, { phone: nameOf(removing) }) : undefined}
            destructive
            key={removing ?? 'closed'}
            onClose={() => {
              const closingId = removing

              if (closingId && !removingFlightsRef.current.has(closingId)) {
                setRemoving(current => (current === closingId ? null : current))
              }
            }}
            onConfirm={() => (removing ? removePhone(removing) : undefined)}
            open={removing !== null}
            title={removing ? formatWorkPhoneCopy(copy.removePhoneConfirmTitle, { phone: nameOf(removing) }) : ''}
          />
          <AttestProjectDialog
            copy={copy}
            onClose={() => setAttesting(null)}
            onConfirm={() => (attestingProject ? attestProject(attestingProject) : Promise.resolve())}
            open={attestingProject !== null}
            project={attestingProject}
          />
        </>
      )}
    </>
  )
}

function GroupHeading({ children }: { children: string }) {
  return (
    <div aria-level={4} className="px-3 pt-2.5 pb-1 text-[0.6875rem] font-medium text-(--ui-text-tertiary)" role="heading">
      {children}
    </div>
  )
}

/** Why phones cannot reach this Mac right now, in the lock's words; `ready` draws nothing. */
function PaneStateRow({
  copy,
  onRetry,
  retrying,
  state
}: {
  copy: WorkPhoneSettingsCopy
  onRetry(): void
  retrying: boolean
  state: WorkPhonePaneState
}) {
  const words: Partial<Record<WorkPhonePaneState, { body: string; retry?: boolean; title: string }>> = {
    managed: { title: copy.managedMacTitle, body: copy.managedMacBody },
    company: { title: copy.companyMacTitle, body: copy.companyMacBody },
    workOff: { title: copy.workOffTitle, body: copy.workOffBody },
    workNotReady: { title: copy.workNotReadyTitle, body: copy.workNotReadyBody },
    updateRequired: { title: copy.workUpdateRequiredTitle, body: copy.workUpdateRequiredBody },
    connectionUnavailable: { title: copy.connectionUnavailableTitle, body: copy.connectionUnavailableBody, retry: true },
    sessionExpired: { title: copy.errorSessionExpiredTitle, body: copy.errorSessionExpiredBody, retry: true }
  }

  const shown = words[state]

  if (!shown) {
    return null
  }

  return (
    <SettingsRow
      control={
        shown.retry ? (
          <Button disabled={retrying} onClick={onRetry} size="sm" type="button" variant="outline">
            {copy.retryAction}
          </Button>
        ) : undefined
      }
      data-work-phone-blocked={state}
      help={shown.body}
      title={shown.title}
    />
  )
}

/**
 * One project: its classification badge and hint, Act 1 ("Confirm as personal") where it applies, and Act 2 (the
 * phone access switch), which is disabled until the project is confirmed personal and is never flipped by Act 1.
 */
function ProjectRow({
  copy,
  onAttest,
  onSwitch,
  pending,
  project,
  seenPersonal,
  switching
}: {
  copy: WorkPhoneSettingsCopy
  onAttest(): void
  onSwitch(enabled: boolean): void
  pending: boolean | undefined
  project: WorkPhoneProjectSummary
  seenPersonal: ReadonlySet<string>
  switching: boolean
}) {
  const hintId = useId()
  const badge = projectBadge(project, seenPersonal)
  const personal = isConfirmedPersonal(project)
  const canConfirm = badge === 'notConfirmed' || badge === 'folderChanged'
  const checked = pending ?? (personal && project.phoneEnabled)

  return (
    <SettingsRow
      control={
        <span className="flex items-center gap-2">
          {canConfirm && (
            <Button data-work-phone-attest={project.projectId} onClick={onAttest} size="sm" type="button" variant="outline">
              {badge === 'folderChanged' ? copy.projectReconfirmPersonalAction : copy.projectConfirmPersonalAction}
            </Button>
          )}
          <Switch
            aria-describedby={personal ? undefined : hintId}
            aria-label={formatWorkPhoneCopy(copy.projectSwitchAccessibilityLabel, { project: project.title })}
            checked={checked}
            data-work-phone-project-switch={project.projectId}
            disabled={!personal || switching}
            onCheckedChange={onSwitch}
          />
          {!personal && (
            <span className="sr-only" id={hintId}>
              {copy.projectSwitchRequiresPersonalHint}
            </span>
          )}
        </span>
      }
      data-work-phone-project={project.projectId}
      data-work-phone-project-badge={badge}
      help={projectHint(copy, badge)}
      title={
        <span className="flex items-center gap-1.5">
          {project.title}
          <Badge size="xs" variant={personal ? 'default' : badge === 'folderChanged' ? 'warn' : 'muted'}>
            {projectBadgeLabel(copy, badge)}
          </Badge>
        </span>
      }
    />
  )
}
