import { describe, expect, it } from 'vitest';
import { trustedClientIp } from '@/lib/client-ip';

describe('trustedClientIp', () => {
  it('believes no header at all unless a proxy is declared', () => {
    // Nothing in front: the header is whatever the visitor wrote.
    expect(trustedClientIp('203.0.113.9', '203.0.113.9', false)).toBeNull();
    expect(trustedClientIp('1.2.3.4, 5.6.7.8', null, false)).toBeNull();
  });

  it('takes the entry the nearest proxy appended, not the one the client wrote', () => {
    // The client sent 6.6.6.6 and the proxy appended the address it saw.
    expect(trustedClientIp('6.6.6.6, 198.51.100.7', null, true)).toBe('198.51.100.7');
  });

  it('cannot be made to rotate by forging the front of the chain', () => {
    const seen = new Set(
      ['1.1.1.1', '2.2.2.2', '3.3.3.3'].map((forged) =>
        trustedClientIp(`${forged}, 198.51.100.7`, null, true),
      ),
    );
    expect([...seen]).toEqual(['198.51.100.7']);
  });

  it('uses a single entry as it is', () => {
    expect(trustedClientIp('198.51.100.7', null, true)).toBe('198.51.100.7');
  });

  it('falls back to x-real-ip when there is no forwarded chain', () => {
    expect(trustedClientIp(null, '198.51.100.7', true)).toBe('198.51.100.7');
    expect(trustedClientIp('', ' 198.51.100.7 ', true)).toBe('198.51.100.7');
  });

  it('is null when a trusted proxy sent nothing usable', () => {
    expect(trustedClientIp(null, null, true)).toBeNull();
    expect(trustedClientIp(' , ', undefined, true)).toBeNull();
  });

  it('folds an IPv4-mapped address onto its IPv4 spelling', () => {
    expect(trustedClientIp('::ffff:198.51.100.7', null, true)).toBe('198.51.100.7');
  });

  it('keeps an IPv6 client', () => {
    expect(trustedClientIp('2001:db8::1', null, true)).toBe('2001:db8::1');
  });

  it('refuses a value that is not shaped like an address', () => {
    // It becomes part of a stored rate-limit key; a header must not write its own.
    for (const junk of ['login:e:victim@example.com', "1.2.3.4'; drop table", 'x'.repeat(80)]) {
      expect(trustedClientIp(junk, null, true)).toBeNull();
    }
  });
});
