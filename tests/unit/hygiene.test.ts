import { describe, expect, it } from 'vitest';
import { findDuplicateGroups, normPayee, withoutReviewTag } from '@/lib/hygiene';

describe('normPayee', () => {
  it('collapses spellings of one payee', () => {
    const keys = ['FOODI', 'Foodi Express', 'FOODI EXPRESS LIMITED'].map(normPayee);
    expect(new Set(keys)).toEqual(new Set(['foodi']));
    expect(normPayee('firsttrip.com')).toBe(normPayee('FIRSTTRIP LIMITED'));
  });

  it('keeps different payees apart', () => {
    expect(normPayee('Coffee Express')).not.toBe(normPayee('Coffee World'));
    expect(normPayee('EBL Home Loan')).not.toBe(normPayee('EBL Home Loan Interest'));
  });
});

describe('findDuplicateGroups', () => {
  const accounts = [
    { id: '1', name: 'FOODI EXPRESS LIMITED' },
    { id: '2', name: 'Foodi' },
    { id: '3', name: 'FOODI' },
    { id: '4', name: 'Chaldal' },
    { id: '5', name: 'Coffee Express' },
    { id: '6', name: 'Coffee World' },
    { id: '7', name: '!!!' },
  ];

  it('groups only exact normalised matches, plainest spelling first', () => {
    const groups = findDuplicateGroups(accounts);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.map((a) => a.name)).toEqual(['Foodi', 'FOODI', 'FOODI EXPRESS LIMITED']);
  });
});

describe('withoutReviewTag', () => {
  it('drops only the review tag', () => {
    expect(withoutReviewTag(['AI', 'needs-review', 'bkash'])).toEqual(['AI', 'bkash']);
    expect(withoutReviewTag(null)).toEqual([]);
  });
});
