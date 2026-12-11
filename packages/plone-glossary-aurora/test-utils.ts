/** A login token with the payload `payload`, encoded as base64url, unsigned. */
export function jwt(payload: object): string {
  const encode = (part: object) =>
    btoa(JSON.stringify(part))
      .replace(/=+$/, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${encode({ typ: 'JWT', alg: 'HS256' })}.${encode(payload)}.signature`;
}
