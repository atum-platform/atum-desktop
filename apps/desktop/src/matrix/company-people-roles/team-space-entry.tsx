import { type ReactNode, useMemo } from 'react'

import { useCompanyPeopleRoles, useCompanyPeopleRolesScope } from './context'
import { useCompanyPeopleRolesCopy } from './copy'
import { CompanyPeopleRolesDialog } from './directory'
import type { PeopleRolesProfile } from './model'

export interface TeamSpacePeopleRolesInput {
  /** The Team Space company on screen; undefined while none is. */
  companyId: string | undefined
  authorityGeneration: number | undefined
  /** The company roster the workspace already read: display names, handles and avatars. */
  roster: ReadonlyArray<{ memberRef: string } & PeopleRolesProfile>
  channels: ReadonlyArray<{ id: string; displayName: string }> | undefined
  fallbackName: string
}

export interface TeamSpacePeopleRoles {
  /** The company-menu entry, present only while an authoritative roster for this company is held. */
  menuEntry: { label: string; onOpen(): void } | undefined
  dialog: ReactNode
}

/**
 * The only way into People & roles: the Team Space workspace calls this for the company on screen. Leaving Team Space
 * unmounts the workspace, which withdraws the binding and closes the directory.
 */
export function useTeamSpacePeopleRoles({ authorityGeneration, channels, companyId, fallbackName, roster }: TeamSpacePeopleRolesInput): TeamSpacePeopleRoles {
  useCompanyPeopleRolesScope(companyId, authorityGeneration)
  const view = useCompanyPeopleRoles()
  const copy = useCompanyPeopleRolesCopy()

  const profiles = useMemo(
    () => new Map(roster.map(member => [member.memberRef, {
      displayName: member.displayName,
      handle: member.handle,
      ...(member.avatarUri ? { avatarUri: member.avatarUri } : {})
    }])),
    [roster]
  )

  const channelNames = useMemo(() => new Map((channels ?? []).map(channel => [channel.id, channel.displayName])), [channels])

  if (!view) {
    return { menuEntry: undefined, dialog: null }
  }

  return {
    menuEntry: view.available ? { label: copy.title, onOpen: view.openDirectory } : undefined,
    dialog: view.open ? (
      <CompanyPeopleRolesDialog
        channelNames={channelNames}
        fallbackName={fallbackName}
        onClose={view.closeDirectory}
        open
        profiles={profiles}
        state={view.state}
        store={view.store}
      />
    ) : null
  }
}
