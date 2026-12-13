import 'server-only';
import { Agent } from 'undici';
import { guardedLookup } from './url-guard';

const dispatcher = new Agent({ connect: { lookup: guardedLookup } });

/**
 * `fetch` for an address a user supplied: every connection it opens is checked
 * against the SSRF rules. Call `resolveAndCheck` first — it covers IP literals,
 * which are never looked up, and gives the readable error.
 */
export function guardedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, dispatcher } as RequestInit);
}
