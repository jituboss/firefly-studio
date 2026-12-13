import { beforeAll, describe, expect, it } from 'vitest';
import { resetEnvCache } from '@/lib/env';
import { CURRENT_KEY_VERSION, isSealedWithCurrentKey, open, seal } from '@/server/crypto';
import { sealContext } from '@/server/crypto/contexts';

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

  it('rejects a truncated auth tag', () => {
    const sealed = seal('secret', 'ctx');
    const short = Buffer.from(sealed.authTag, 'base64').subarray(0, 4).toString('base64');
    expect(() => open({ ...sealed, authTag: short }, 'ctx')).toThrow();
  });

  it('rejects the wrong key version', () => {
    const sealed = seal('secret', 'ctx');
    expect(() => open({ ...sealed, keyVersion: sealed.keyVersion + 1 }, 'ctx')).toThrow();
  });
});

describe('key rotation', () => {
  const key = (byte: number) => Buffer.alloc(32, byte).toString('base64');
  const use = (current: number, previous?: number) => {
    process.env.APP_ENCRYPTION_KEY = key(current);
    if (previous === undefined) delete process.env.APP_ENCRYPTION_KEY_PREVIOUS;
    else process.env.APP_ENCRYPTION_KEY_PREVIOUS = key(previous);
    resetEnvCache();
  };

  it('reads old values only while the previous key is set', () => {
    use(1);
    const old = seal('token', 'ctx');
    use(3, 1);
    expect(open(old, 'ctx')).toBe('token');
    expect(isSealedWithCurrentKey(old, 'ctx')).toBe(false);
    expect(isSealedWithCurrentKey(seal('token', 'ctx'), 'ctx')).toBe(true);
    use(3);
    expect(() => open(old, 'ctx')).toThrow();
    use(1);
  });

  // A changed context string would orphan every value already stored.
  it('keeps the derivation contexts stable', () => {
    expect([
      sealContext.mfaSecret,
      sealContext.connectionToken('a'),
      sealContext.managedPassword('a'),
      sealContext.ingestMessage('a'),
      sealContext.aiKey('a'),
    ]).toEqual([
      'mfa:totp',
      'connection:a:token',
      'managed-firefly:a:password',
      'ingest-message:a:raw',
      'ai-settings:a:key',
    ]);
  });
});
