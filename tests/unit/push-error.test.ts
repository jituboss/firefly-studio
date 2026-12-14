import { describe, expect, it } from 'vitest';
import { googleError } from '@/lib/push-error';

const body = (error: unknown) => JSON.stringify({ error });

describe("reporting Google's refusal", () => {
  it('keeps the status name, the error code and the message', () => {
    const said = googleError(
      'FCM',
      403,
      body({
        status: 'PERMISSION_DENIED',
        message: 'SenderId mismatch',
        details: [{ errorCode: 'SENDER_ID_MISMATCH' }],
      }),
    );
    expect(said).toBe('FCM 403 PERMISSION_DENIED SENDER_ID_MISMATCH: SenderId mismatch');
  });

  it('names a switched-off API', () => {
    const said = googleError(
      'FCM',
      403,
      body({ status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }] }),
    );
    expect(said).toContain('SERVICE_DISABLED');
  });

  it('reads the token endpoint, which answers differently', () => {
    expect(
      googleError(
        'Google refused the service account',
        400,
        JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }),
      ),
    ).toBe('Google refused the service account 400 invalid_grant: Invalid JWT Signature.');
  });

  it('never repeats a token, and copes with a body that is not JSON', () => {
    const token = 'a'.repeat(160);
    expect(googleError('FCM', 400, body({ message: `bad token ${token}` }))).not.toContain(token);
    expect(googleError('FCM', 502, '<html>bad gateway</html>')).toBe('FCM 502');
  });
});
