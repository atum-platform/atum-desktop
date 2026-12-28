type AccountListener = (accountKey: string | null) => void

let currentAccount: string | null | undefined
const listeners = new Set<AccountListener>()

export function activeTeamSpaceAccount(): string | null | undefined {
  return currentAccount
}

export function onTeamSpaceAccountChange(listener: AccountListener): () => void {
  listeners.add(listener)

  if (currentAccount !== undefined) {
    listener(currentAccount)
  }

  return () => {
    listeners.delete(listener)
  }
}

export function notifyTeamSpaceAccountChange(accountKey: string | null): void {
  currentAccount = accountKey

  for (const listener of listeners) {
    listener(accountKey)
  }
}
