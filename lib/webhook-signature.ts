/**
 * E27-26 — Firefly signs each delivery as `t=<unix seconds>,v1=<hex>`, where the
 * hex is HMAC-SHA3-256 of `<t>.<raw body>` under the webhook's secret. Read off
 * a real 6.7.15 delivery; the API documentation does not say.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_AGE_SECONDS = 5 * 60;

export function validSignature(
  header: string | null,
  body: string,
  secret: string,
  nowSeconds: number,
): boolean {
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header ?? '');
  if (!match) return false;
  const [, sent, signature] = match;
  if (Math.abs(nowSeconds - Number.parseInt(sent!, 10)) > MAX_AGE_SECONDS) return false;
  const expected = createHmac('sha3-256', secret).update(`${sent}.${body}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature!, 'hex'));
}
