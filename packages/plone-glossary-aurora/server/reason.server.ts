/**
 * What the log says about a failure: the status of a rejected request or the
 * error's text, never the token.
 */
export function reasonOf(error: unknown, token: string | undefined): string {
  const reason =
    typeof error === 'object' && error !== null && 'status' in error
      ? `status ${String(error.status)}`
      : String(error);
  return token ? reason.split(token).join('[token]') : reason;
}
