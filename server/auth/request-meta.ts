import 'server-only';
import { headers } from 'next/headers';
import { trustedClientIp } from '@/lib/client-ip';

/**
 * IP and user-agent for the current request, as recorded on sessions and audit
 * rows.
 *
 * Lives outside `actions.ts` because that file is `'use server'`: every export
 * from a `'use server'` module becomes a callable Server Action with a public
 * endpoint, so a plain helper cannot be exported from there just to share it.
 */
export async function requestMeta(): Promise<{ ip: string | null; userAgent: string | null }> {
  const headerList = await headers();
  return {
    // The per-IP sign-in and sign-up limits key on this, so a header the client
    // controls must not reach it — see `trustedClientIp`.
    ip: trustedClientIp(
      headerList.get('x-forwarded-for'),
      headerList.get('x-real-ip'),
      process.env.ACCESS_LOG_TRUST_PROXY === 'true',
    ),
    userAgent: headerList.get('user-agent') ?? null,
  };
}
