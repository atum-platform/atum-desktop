import * as z from 'zod/v4-mini'

/** Zod reads inherited fields, and some v4 releases skip __proto__ when checking extra keys.
 * Check the original object before decoding a closed wire shape (zod/v4-mini edition). */
export function strictWireObjectMini<T extends z.core.$ZodShape>(shape: T) {
  const keys = Object.keys(shape)

  return z.pipe(
    z.custom<Record<string, unknown>>(
      value =>
        value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        !Object.hasOwn(value, '__proto__') &&
        keys.every(key => !(key in value) || Object.hasOwn(value, key))
    ),
    z.strictObject(shape)
  )
}
