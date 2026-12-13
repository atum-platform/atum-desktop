# Desktop: pin app root tab first on the left & bind chat look accent to ground ink

1. **Workbench tab ordering (`apps/desktop/src/matrix/workbench.tsx`)**:
   In a bot-app DM room, the app's pinned `launcher` root tab (`pinned: true`) was appended
   after `...browserTabs`, so opening links pushed the app's root tab to the right. Moved the
   pinned `botApp` root tab to the front of `tabs` (beside the agent root tab) while keeping
   the non-bot generic launcher tab at the end.

2. **Branded chat link contrast (`apps/desktop/src/matrix/look/resolve-look.ts`)**:
   `groundStyle` overrode `--atum-ink*` for a branded light/dark ground without rebinding
   `--atum-accent`, causing `<a className="... text-(--atum-accent) ...">` links inside a
   light chat bubble to inherit the dark-mode window's near-white `--atum-accent`. Bound
   `--atum-accent` to `inks.ink` in `groundStyle` (floating window sheets inside
   `[data-atum-chat]` already reset `--atum-accent: var(--atum-root-ink)` in `styles.css`).
