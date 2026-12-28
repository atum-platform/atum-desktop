/**
 * Lightweight primary-assistant rename lock check (D1) kept separate from the 36 KiB
 * Unicode confusables table in `matrix-assistant-name.ts` so roster menus don't pull it eagerly.
 */
export const PRIMARY_ASSISTANT_KEEPS_NAME: boolean = false

export function isAssistantNameLocked(agent: { isDefault: boolean }): boolean {
  return agent.isDefault && PRIMARY_ASSISTANT_KEEPS_NAME
}
