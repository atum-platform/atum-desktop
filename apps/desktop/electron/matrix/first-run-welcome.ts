/**
 * The first evaluation of an account's welcome (the conversational first run). The welcome and its
 * inline connector card belong to a new account, never to one that already talks to its assistant, and
 * "no folder answer yet" is not a sign of a new account: every cloud-first account that signed up
 * before the welcome existed has none. So the first time this app sees an account with no welcome
 * record, it asks `matrixFirstRunEligibility` (shared with the tests: a folder answer, or dialogue
 * with the primary, means the account already exists) and writes the verdict once, into the
 * account's own data (`io.atum.onboarding.first_run.v2`, src/matrix/first-run-onboarding.ts):
 * `open` for a new account, so every device agrees whether the greeting may open,
 * `done` for one that is not, so the welcome never appears above its history.
 *
 * Nothing is written while the verdict is unknown (offline, not synced, no primary yet, a chat whose
 * loaded history cannot say), and a record that is already there, from any device, stands. A failed
 * write is tried again after a pause using the latest snapshot; an existing record ends the retry.
 */
import type { MatrixIdentity, MatrixSnapshot } from '../../shared/matrix'
import { matrixFirstRunEligibility } from '../../shared/matrix-first-run-eligibility'

const RETRY_MS = [1_000, 5_000, 30_000] as const

export interface MatrixFirstRunWelcomeDeps {
  /** Writes the record through the account's own SDK; it never replaces one already there. */
  write(identity: MatrixIdentity, state: 'open' | 'done'): Promise<void>
  snapshot(): MatrixSnapshot | undefined
  log(line: string): void
}

interface WelcomeEvaluation {
  key: string
  status: 'idle' | 'writing' | 'settled'
  failures: number
  retry?: ReturnType<typeof setTimeout>
}

export class MatrixFirstRunWelcome {
  private evaluation?: WelcomeEvaluation

  constructor(private readonly deps: MatrixFirstRunWelcomeDeps) {}

  /** Asked with every published snapshot; does nothing unless this account has no welcome record yet. */
  observe(snapshot: MatrixSnapshot): void {
    const identity = snapshot.identity
    const key = identity && `${identity.userId}\n${identity.deviceId}`

    if (this.evaluation && this.evaluation.key !== key) {
      this.reset()
    }

    if (!identity || !key) {
      return
    }

    const current = this.evaluation
    const welcome = snapshot.firstRunWelcome

    if (welcome !== 'unseen') {
      if (current && (welcome === 'open' || welcome === 'done' || welcome === 'dismissed')) {
        current.status = 'settled'
        clearTimeout(current.retry)
        current.retry = undefined
      }

      return
    }

    if (current && (current.status !== 'idle' || current.retry)) {
      return
    }

    const verdict = matrixFirstRunEligibility(snapshot)

    if (verdict === 'unknown') {
      return
    }

    const evaluation: WelcomeEvaluation = current ?? { key, status: 'idle', failures: 0 }
    evaluation.status = 'writing'
    this.evaluation = evaluation
    const state = verdict === 'new' ? 'open' : 'done'

    void this.deps
      .write(identity, state)
      .then(() => {
        if (this.evaluation !== evaluation) {
          return
        }

        evaluation.status = 'settled'
        this.deps.log(
          `[Matrix] first run: the welcome is ${state === 'open' ? 'open for a new account' : 'not offered: the account already exists'}`
        )
      })
      .catch(() => {
        if (this.evaluation !== evaluation || evaluation.status === 'settled') {
          return
        }

        evaluation.status = 'idle'
        this.deps.log('[Matrix] first run: the welcome could not be evaluated yet; trying again shortly')
        const delay = RETRY_MS[Math.min(evaluation.failures++, RETRY_MS.length - 1)]!
        evaluation.retry = setTimeout(() => {
          evaluation.retry = undefined
          const latest = this.deps.snapshot()

          if (this.evaluation === evaluation && latest?.identity?.userId === identity.userId &&
              latest.identity.deviceId === identity.deviceId) {
            this.observe(latest)
          }
        }, delay)
        evaluation.retry.unref?.()
      })
  }

  /** Signed out or another account: nothing carries over. */
  reset(): void {
    clearTimeout(this.evaluation?.retry)
    this.evaluation = undefined
  }
}
