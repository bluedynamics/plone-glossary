/**
 * A segment of a content path: the characters that Zope allows in an id
 * (the rule `bad_id` of OFS), without `#`. Neither `?`, `#`, `%`, `\`, `+`,
 * `:`, nor a control character or a character beyond ASCII can occur.
 */
const SEGMENT = /^[A-Za-z0-9\-_~,.$() @]+$/;

/** Whether `segment` can be a segment of a content path. */
const isContentSegment = (segment: string): boolean =>
  SEGMENT.test(segment) &&
  segment !== '.' &&
  segment !== '..' &&
  // A segment that starts with `@` names a service or a view of the
  // backend, not content.
  !segment.startsWith('@');

/**
 * The content path that the splat of the terms route names, as React Router
 * passes it: `'/'` for the site root, `'/a/b'` for `'a/b'`. `null` for a
 * splat that is no content path: one with an empty segment, a `.` or `..`
 * segment, a segment that names a service or a view, or a character that no
 * id of the backend holds. The route then asks the backend for nothing.
 */
export function navrootOf(splat: string | undefined): string | null {
  if (!splat) return '/';
  return splat.split('/').every(isContentSegment) ? `/${splat}` : null;
}
