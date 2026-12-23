/** A number of 16 digits or more, or one with an exponent. It may also match inside text, which does no harm. */
const UNUSUAL_NUMBER = /[:[,]\s*-?(?:\d{16}|\d[\d.]*[eE])/;

/**
 * Parses JSON like JSON.parse, except that a number JavaScript would change is kept as the text it was
 * written as. JSON.stringify writes that text back.
 */
export function parseKeeping(text: string): unknown {
  if (!UNUSUAL_NUMBER.test(text)) return JSON.parse(text);
  return JSON.parse(text, (_key, value: unknown, { source }: { source?: string }) =>
    typeof value === 'number' && source !== undefined && isChanged(value) ? JSON.rawJSON(source) : value,
  );
}

function isChanged(value: number): boolean {
  return !Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value));
}
