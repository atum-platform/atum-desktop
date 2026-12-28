/** Snapshot only own JSON data properties. Never evaluate a getter or read an inherited permission. */
export function readWireRecord(input: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input)) { return null }
    const prototype: unknown = Object.getPrototypeOf(input)

    // Structured clones can have a different realm's Object.prototype.
    if (prototype !== null && Object.getPrototypeOf(prototype) !== null) { return null }
    const result: Record<string, unknown> = Object.create(null)

    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== 'string' || !keys.has(key)) { return null }
      const property = Object.getOwnPropertyDescriptor(input, key)

      if (!property?.enumerable || !Object.hasOwn(property, 'value')) { return null }
      result[key] = property.value
    }

    for (const key of keys) {
      if (key in input && !Object.hasOwn(result, key)) { return null }
    }

    return result
  } catch {
    return null
  }
}
