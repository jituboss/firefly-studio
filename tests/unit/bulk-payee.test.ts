import { describe, expect, it } from 'vitest';
import { payeePatchFor } from '@/lib/bulk-payee';

describe('payeePatchFor', () => {
  it('sets the destination of a withdrawal', () => {
    expect(payeePatchFor({ type: 'withdrawal' }, 'Banking Expenses')).toEqual({
      kind: 'set',
      patch: { destination_name: 'Banking Expenses' },
    });
  });

  it('sets the source of a deposit', () => {
    expect(payeePatchFor({ type: 'deposit' }, 'Employer')).toEqual({
      kind: 'set',
      patch: { source_name: 'Employer' },
    });
  });

  it.each(['transfer', 'reconciliation', 'opening balance'] as const)(
    'never touches a %s',
    (type) => {
      expect(payeePatchFor({ type: type as never }, 'Anyone')).toEqual({
        kind: 'skip',
        reason: type,
      });
    },
  );
});
