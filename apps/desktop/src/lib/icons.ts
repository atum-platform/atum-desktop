// Every app icon is Phosphor (Atum Kit 0.1; the owner chose Phosphor Light, Fill for selected states).
// Split into eager core (icons-core.ts) and lazy extended (icons-extra.ts) so cold boot only bundles
// icons needed on the initial shell.
export * from './icons-core'
export * from './icons-extra'
