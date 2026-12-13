/**
 * Identity checks the call engine owns (plan §3.4 "Token identity" step 2, §3.8 "Identity
 * agreement"). The gate verified the token's signature; the client only reads its claims to
 * refuse a token that names another identity or room before connecting with it.
 */

export interface TokenClaims {
  room?: string
  sub?: string
}

export function readTokenClaims(jwt: string): TokenClaims | null {
  const payload = jwt.split('.')[1]

  if (!payload) {
    return null
  }

  try {
    const binary = atob(payload.replace(/-/gu, '+').replace(/_/gu, '/'))

    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, char => char.charCodeAt(0)))) as {
      sub?: unknown
      video?: { room?: unknown }
    }

    return {
      room: typeof json.video?.room === 'string' ? json.video.room : undefined,
      sub: typeof json.sub === 'string' ? json.sub : undefined
    }
  } catch {
    return null
  }
}

/**
 * A remote SFU participant may be keyed and rendered only when its identity is one of the
 * authorized live-membership identities (which the SDK window binds to the Olm-authenticated
 * user and device) and a key has been installed for exactly that identity.
 */
export function identitiesAgree(
  sfuIdentity: string,
  authorized: ReadonlySet<string>,
  hasKey: (identity: string) => boolean
): boolean {
  return authorized.has(sfuIdentity) && hasKey(sfuIdentity)
}
