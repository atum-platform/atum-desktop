export const PLAN_PROVIDER_DEFAULTS = {
  codex: { driver: 'codex', enabled: true, config: { setupMode: 'existing' } },
  claudeAgent: { driver: 'claudeAgent', enabled: true },
  antigravity: { driver: 'antigravity', enabled: true }
}

export const LOCAL_PLAN_PROVIDER_DEFAULTS = {
  copilot: { driver: 'acpRegistry', enabled: true, displayName: 'GitHub Copilot', config: {
    source: 'local', commandPath: 'copilot', commandArgs: ['--acp']
  } },
  kiro: { driver: 'kiro', enabled: true },
  'openrouter-free': {
    driver: 'opencode', enabled: true, displayName: 'OpenRouter Free',
    // Work clones the parent environment only when the instance supplies a setting.
    environment: [{ name: 'OPENCODE_DISABLE_PROJECT_CONFIG', value: '1', sensitive: false }]
  }
}

// The built-in T3 instances and the corresponding registry identifiers.
export const PLAN_PROVIDER_BY_INSTANCE = {
  codex: 'codex',
  claudeAgent: 'claude',
  antigravity: 'antigravity',
  opencode: 'opencode-go'
} as const

export type AccountPlanProvider = (typeof PLAN_PROVIDER_BY_INSTANCE)[keyof typeof PLAN_PROVIDER_BY_INSTANCE]
export const ACCOUNT_PLAN_PROVIDERS = Object.values(PLAN_PROVIDER_BY_INSTANCE)
