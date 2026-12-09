/**
 * Reading what a phone sends.
 *
 * The iPhone Shortcut posts JSON (`{"sms": "…"}`) or plain text. Android forwarder apps are less
 * consistent — each names its fields differently and some send a form — so the endpoint accepts
 * the common spellings instead of asking every app to match one.
 */

export const MAX_MESSAGE_CHARS = 4000;

const TEXT_KEYS = ['sms', 'message', 'text', 'body', 'content', 'msg', 'smsBody', 'sms_body'];
const SENDER_KEYS = ['sender', 'from', 'address', 'number', 'phone', 'originatingAddress'];

export interface InboundMessage {
  text: string;
  sender: string | null;
}

function pick(record: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const hit = Object.entries(record).find(([k]) => k.toLowerCase() === key.toLowerCase());
    if (hit && typeof hit[1] === 'string' && hit[1].trim()) return hit[1];
  }
  return null;
}

export function parseInbound(contentType: string, raw: string): InboundMessage | null {
  const type = contentType.toLowerCase();
  let text: string | null = null;
  let sender: string | null = null;

  if (type.includes('application/json')) {
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return null;
    }
    if (typeof body === 'string') text = body;
    else if (body && typeof body === 'object' && !Array.isArray(body)) {
      text = pick(body as Record<string, unknown>, TEXT_KEYS);
      sender = pick(body as Record<string, unknown>, SENDER_KEYS);
    }
  } else if (type.includes('application/x-www-form-urlencoded')) {
    const params = Object.fromEntries(new URLSearchParams(raw));
    text = pick(params, TEXT_KEYS);
    sender = pick(params, SENDER_KEYS);
  } else {
    text = raw;
  }

  const cleaned = (text ?? '').replace(/\r\n/g, '\n').trim().slice(0, MAX_MESSAGE_CHARS);
  return cleaned ? { text: cleaned, sender: sender?.trim().slice(0, 60) || null } : null;
}

/** Whitespace-insensitive form of a message, so a retry with different line endings is still the same. */
export const normaliseForHash = (text: string): string =>
  text.replace(/\s+/g, ' ').trim().toLowerCase();
