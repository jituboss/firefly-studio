import type { EnvelopeStatus } from './envelope';

export const CALL_STATUS: Record<
  string,
  { label: string; badge: 'income' | 'expense' | 'warning' | 'secondary' | 'transfer' | 'outline' }
> = {
  booked: { label: 'Booked', badge: 'income' },
  ok: { label: 'Done', badge: 'secondary' },
  needs_review: { label: 'Needs you', badge: 'warning' },
  duplicate: { label: 'Duplicate', badge: 'secondary' },
  queued: { label: 'Queued', badge: 'transfer' },
  refused: { label: 'Refused', badge: 'expense' },
  running: { label: 'Running', badge: 'transfer' },
};

export const callStatus = (status: EnvelopeStatus | string) =>
  CALL_STATUS[status] ?? { label: status, badge: 'outline' as const };
