import { describe, expect, it } from 'vitest';
import { passkeyFailure } from '@/lib/passkey-error';

const named = (name: string) => Object.assign(new Error('x'), { name });

describe('saying why a passkey was not made', () => {
  it('blames HTTPS only when the page is not secure', () => {
    expect(passkeyFailure(named('NotAllowedError'), 'money.example', false)).toContain(
      'https://money.example',
    );
    expect(passkeyFailure(named('NotAllowedError'), 'money.example', true)).not.toContain('HTTPS');
  });

  it('tells a synced passkey apart from a wrong address', () => {
    expect(passkeyFailure(named('InvalidStateError'), 'a', true)).toContain('already has');
    expect(passkeyFailure(named('SecurityError'), 'a', true)).toContain('does not match');
  });

  it('copes with something that is not an error', () => {
    expect(passkeyFailure('nope', undefined, true)).toContain('No passkey was created');
  });
});
