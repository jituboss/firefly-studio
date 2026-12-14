/**
 * E1-15 — what must not leave with a trace: query strings (search terms carry
 * payee names, links carry one-time tokens) and Firefly's cron token, which
 * travels in the path.
 */
export function scrubTraceValue(value: string): string {
  return value
    .replace(/\?[^\s"']*/g, '')
    .replace(/(\/cron\/)(?!notifications)[^/\s"']+/g, '$1[redacted]');
}
