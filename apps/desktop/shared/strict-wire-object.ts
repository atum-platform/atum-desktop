import * as z from 'zod'

/** Zod reads inherited fields, and some v4 releases skip __proto__ when checking extra keys.
 * Check the original object before decoding a closed wire shape. */
export function strictWireObject<T extends z.ZodRawShape>(shape: T) {
  const keys = Object.keys(shape)

  return z
    .custom<Record<string, unknown>>(
      value =>
        value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        !Object.hasOwn(value, '__proto__') &&
        keys.every(key => !(key in value) || Object.hasOwn(value, key))
    )
    .pipe(z.strictObject(shape))
}
