/**
 * Google's refusal, in its own words. The status alone cannot tell an API that
 * is switched off from a key taken from the wrong project.
 */
export function googleError(prefix: string, status: number, body: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(body) as {
      // FCM answers with an object; the token endpoint with two strings.
      error?: string | { status?: string; message?: string; details?: unknown };
      error_description?: string;
    };
    if (typeof parsed.error === 'string') {
      detail = [parsed.error, parsed.error_description].filter(Boolean).join(': ');
    } else if (parsed.error) {
      const { status: name, message, details } = parsed.error;
      const codes = (Array.isArray(details) ? details : [])
        .map((entry: { errorCode?: string; reason?: string }) => entry.errorCode ?? entry.reason)
        .filter((code): code is string => Boolean(code));
      detail = [[...new Set([name, ...codes])].filter(Boolean).join(' '), message]
        .filter(Boolean)
        .join(': ');
    }
  } catch {
    // Not JSON, such as a proxy's error page: the status is all there is to say.
  }
  // Anything as long as a token has no business in a log or on screen.
  detail = detail
    .replace(/[\w:.-]{80,}/g, '…')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  return detail ? `${prefix} ${status} ${detail}` : `${prefix} ${status}`;
}
