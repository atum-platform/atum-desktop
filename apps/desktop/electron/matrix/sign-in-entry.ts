import type { MatrixEmailSignIn } from '../../shared/matrix'

const PROBE_MS = 8_000

type Fetch = (input: string, init: RequestInit) => Promise<Response>

/**
 * Whether the sign-in server takes email sign-in at all, asked once in the background when
 * the sign-in window opens so the window offers only ways in that work. Atum's MAS home page
 * publishes MAS's own login flags in one hidden marker (atum-platform
 * deploy/chat/signup_state.py): `data-atum-email-login="on"` is `available`, `"off"` is
 * `unavailable`. A server without the marker (a stock MAS, a custom homeserver), an error or
 * being offline is `unknown`, and the window keeps every way in.
 *
 * Where the browser opens for each way in is no longer probed here: main sends the choice as
 * MAS's `atum_entry` hint on `/authorize` (authorization.ts).
 */
export async function matrixEmailSignIn({
  issuer,
  fetch: request = (input, init) => fetch(input, init),
  timeoutMs = PROBE_MS
}: {
  issuer: string
  fetch?: Fetch
  timeoutMs?: number
}): Promise<MatrixEmailSignIn> {
  try {
    const response = await request(new URL('./', issuer).href, {
      redirect: 'manual',
      headers: { accept: 'text/html' },
      signal: AbortSignal.timeout(timeoutMs)
    })

    if (!response.ok) {
      return 'unknown'
    }

    const flag = /<span\b[^>]*\sdata-atum-email-login\s*=\s*(["'])(on|off)\1/i.exec(await response.text())?.[2]

    return flag === 'on' ? 'available' : flag === 'off' ? 'unavailable' : 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * Main's answer to "does the server take email sign-in", for every snapshot while nobody is
 * signed in. `want` starts the background probe when the answer is still unknown (at most
 * once per `retryMs`, so an offline Mac doesn't keep asking); `learn` records an answer a
 * sign-in found out by itself. `onChange` republishes the snapshot.
 */
export function matrixEmailSignInState({
  probe,
  onChange,
  now = Date.now,
  retryMs = 60_000
}: {
  probe(): Promise<MatrixEmailSignIn>
  onChange(): void
  now?: () => number
  retryMs?: number
}) {
  let value: MatrixEmailSignIn = 'unknown'
  let running = false
  let tried = Number.NEGATIVE_INFINITY

  const learn = (next: MatrixEmailSignIn) => {
    if (next !== 'unknown' && next !== value) {
      value = next
      onChange()
    }
  }

  return {
    value: () => value,
    learn,
    want() {
      if (value !== 'unknown' || running || now() - tried < retryMs) {
        return
      }

      running = true
      tried = now()
      void probe()
        .catch((): MatrixEmailSignIn => 'unknown')
        .then(answer => {
          running = false

          if (value === 'unknown') {
            learn(answer)
          }
        })
    }
  }
}
