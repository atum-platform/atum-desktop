import {
  type MatrixSubscriptionProvider,
  matrixSubscriptionProviderLabel
} from '../../shared/matrix-subscriptions'

/** Hermes's local context aliases are an execution detail, never an Atum model choice. */
export function atumChatGptModelVisible(model: string): boolean {
  return !/-900k$/iu.test(model)
}

/** Safe, untranslated service labels for a catalog; exported for tests and presentation. */
export function matrixSubscriptionLabel(provider: MatrixSubscriptionProvider): string {
  return matrixSubscriptionProviderLabel(provider)
}
