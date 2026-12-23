export function isObject(value: unknown): value is Record<string, unknown> {
  // A number kept as text (see numbers.ts) is an object to JavaScript, but must never be taken apart.
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !JSON.isRawJSON(value);
}

/** The objects in `value` if it is an array, otherwise nothing. Files may hold null or junk entries. */
export function objectsIn(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}
