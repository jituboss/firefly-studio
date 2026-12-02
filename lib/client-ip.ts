/**
 * The address a request came from, for the places that DECIDE something with it
 * — the per-IP sign-in and sign-up limits — and for the audit trail.
 *
 * **`x-forwarded-for` is the client's to write.** With nothing in front of the
 * app it is whatever the visitor sent, and the first entry of a chain is
 * whatever the visitor sent even behind a proxy, because proxies append to the
 * header rather than replace it. `requestMeta` used to take that first entry
 * unconditionally and the rate limiter keyed on it, so rotating the header on
 * every attempt gave an attacker a fresh "IP" each time and the per-IP limit
 * never fired — credential stuffing across many accounts, free.
 *
 * So the header is believed only when the operator says a proxy sits in front
 * (`ACCESS_LOG_TRUST_PROXY`, the same switch the access log already uses), and
 * then the LAST entry is used: it is the one the nearest proxy appended itself,
 * which a client cannot forge. Without that switch there is no address — the
 * server action has no socket to read — and callers fall back to one shared
 * bucket, which is the safe direction for a limiter to fail.
 */
export function trustedClientIp(
  forwardedFor: string | null | undefined,
  realIp: string | null | undefined,
  trustProxy: boolean,
): string | null {
  if (!trustProxy) return null;

  const hops = (forwardedFor ?? '')
    .split(',')
    .map((hop) => hop.trim())
    .filter(Boolean);
  const last = hops[hops.length - 1];
  const candidate = last ?? realIp?.trim();
  if (!candidate) return null;

  // Node reports an IPv4 client on a dual-stack socket as ::ffff:10.0.0.1, and
  // a limiter keyed on both spellings would count one client twice.
  const address = candidate.startsWith('::ffff:') ? candidate.slice(7) : candidate;
  // A key is built from this, and it is stored: refuse anything that is not
  // shaped like an address rather than letting a header write its own bucket.
  return /^[0-9a-fA-F:.]{2,45}$/.test(address) ? address : null;
}
