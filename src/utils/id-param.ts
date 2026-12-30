/**
 * Route params arrive from deep links, so they are untrusted: a repeated query key gives an array and
 * anything can be typed into a URL. Returns the first value when it looks like one of our ids, else null.
 */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function idParam(value: string | string[] | undefined | null): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' && ID_PATTERN.test(first) ? first : null;
}
