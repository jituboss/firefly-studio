/** E5-18 / E22-08 — one rapidly entered expense, and the queue it waits in. */
import { z } from 'zod';

export const quickEntry = z.object({
  /** Stored on the transaction, so a replay can tell it has already arrived. */
  id: z.string().regex(/^studio-[a-z0-9]{8,40}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(1).max(255),
  amount: z
    .string()
    .trim()
    .regex(/^\d{1,12}(\.\d{1,8})?$/)
    .refine((value) => /[1-9]/.test(value)),
  sourceId: z.string().regex(/^\d+$/),
  destination: z.string().trim().max(255),
  category: z.string().trim().max(255),
});

export type QuickEntry = z.infer<typeof quickEntry>;

/** Anything unreadable in storage is dropped rather than replayed. */
export function parseQueue(raw: string | null): QuickEntry[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.flatMap((item) => {
      const parsed = quickEntry.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}
