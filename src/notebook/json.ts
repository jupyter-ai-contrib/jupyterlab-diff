/**
 * Copy a JSON value without its `__proto__` keys.
 *
 * `JSON.parse` keeps such a key as data, but assigning it to a copy sets the
 * prototype of the copy, which then inherits its values.
 */
export function copyJSON<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(copyJSON) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const copy: { [key: string]: unknown } = {};
    for (const key of Object.keys(value)) {
      if (key !== '__proto__') {
        copy[key] = copyJSON((value as { [key: string]: unknown })[key]);
      }
    }
    return copy as T;
  }
  return value;
}
