import type { MessageStatus } from './types';

/** How a status reads in the inbox. Pure, so server and client components share it. */
export const STATUS_META: Record<
  MessageStatus,
  {
    label: string;
    badge: 'income' | 'expense' | 'warning' | 'secondary' | 'transfer' | 'outline';
    hint: string;
  }
> = {
  received: { label: 'Queued', badge: 'secondary', hint: 'Stored, waiting to be read.' },
  processing: { label: 'Reading', badge: 'transfer', hint: 'Being read right now.' },
  booked: { label: 'Booked', badge: 'income', hint: 'A transaction was created in Firefly.' },
  skipped: {
    label: 'Skipped',
    badge: 'secondary',
    hint: 'Not a transaction, or ignored on purpose.',
  },
  duplicate: {
    label: 'Duplicate',
    badge: 'secondary',
    hint: 'Already booked — nothing was added twice.',
  },
  needs_input: {
    label: 'Needs you',
    badge: 'warning',
    hint: 'A decision is needed before it can be booked.',
  },
  held: {
    label: 'Waiting',
    badge: 'transfer',
    hint: 'Read, and waiting for the other half of a two-message event before it is booked.',
  },
  failed: {
    label: 'Failed',
    badge: 'expense',
    hint: 'Something went wrong. It will be retried, or you can retry now.',
  },
};

/** "just now", "5 min ago", "yesterday", "3 Mar". Rounded down, in the viewer's own time. */
export function timeAgo(then: Date | string, at: Date = new Date()): string {
  const t = typeof then === 'string' ? Date.parse(then) : then.getTime();
  const seconds = Math.max(0, Math.floor((at.getTime() - t) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** A message shortened for a list row, keeping the part that says what happened. */
export function preview(text: string | null, max = 140): string {
  if (!text) return 'Raw text no longer kept';
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
