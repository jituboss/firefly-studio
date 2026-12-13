import { beforeAll, describe, expect, it } from 'vitest';
import { resetEnvCache } from '@/lib/env';
import { CURRENT_KEY_VERSION, open, seal } from '@/server/crypto';

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  process.env.AUTH_SECRET = Buffer.alloc(32, 2).toString('base64');
  process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/db';
  resetEnvCache();
});

describe('seal / open', () => {
  it('round-trips, including unicode', () => {
    const sealed = seal('tök€n-🔑', 'connection:1');
    expect(sealed.keyVersion).toBe(CURRENT_KEY_VERSION);
    expect(open(sealed, 'connection:1')).toBe('tök€n-🔑');
  });

  it('never repeats a nonce or ciphertext', () => {
    const a = seal('same', 'ctx');
    const b = seal('same', 'ctx');
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('refuses a value moved to another row', () => {
    expect(() => open(seal('secret', 'connection:1'), 'connection:2')).toThrow();
  });

  it.each(['ciphertext', 'nonce', 'authTag'] as const)('rejects a tampered %s', (field) => {
    const sealed = seal('secret', 'ctx');
    const bytes = Buffer.from(sealed[field], 'base64');
    bytes[0] = bytes[0]! ^ 0xff;
    expect(() => open({ ...sealed, [field]: bytes.toString('base64') }, 'ctx')).toThrow();
  });

  it('rejects the wrong key version', () => {
    const sealed = seal('secret', 'ctx');
    expect(() => open({ ...sealed, keyVersion: sealed.keyVersion + 1 }, 'ctx')).toThrow();
  });
});
