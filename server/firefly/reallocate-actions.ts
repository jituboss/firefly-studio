'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '@/server/auth/session';
import { fireflyGet, fireflyWrite, FireflyRequestError } from './api';
import type { BudgetLimit, Paged } from './types';
import { moveBetween } from '@/lib/reallocate';

export interface LimitRef {
  budgetId: string;
  limitId: string;
}

/** The limit as Firefly has it now — the amounts on screen are not trusted. */
async function read({ budgetId, limitId }: LimitRef) {
  if (!/^\d+$/.test(budgetId) || !/^\d+$/.test(limitId)) return null;
  const limits = await fireflyGet<Paged<BudgetLimit>>(`/v1/budgets/${budgetId}/limits`, {
    noCache: true,
  });
  const found = limits.data.find((limit) => limit.id === limitId);
  return found
    ? {
        amount: found.attributes.amount,
        currency: found.attributes.currency_code ?? '',
        start: found.attributes.start.slice(0, 10),
        end: found.attributes.end.slice(0, 10),
      }
    : null;
}

export async function reallocateAction(
  source: LimitRef,
  target: LimitRef,
  amount: string,
): Promise<{ error?: string }> {
  await requireSession();
  if (source.limitId === target.limitId) return { error: 'Pick two different budgets.' };

  try {
    const [from, to] = await Promise.all([read(source), read(target)]);
    if (!from || !to) return { error: 'That budget limit no longer exists.' };
    const next = moveBetween(from, to, amount);
    if ('error' in next) return next;

    const save = (ref: LimitRef, limit: typeof from, value: string) =>
      fireflyWrite(`/v1/budgets/${ref.budgetId}/limits/${ref.limitId}`, 'PUT', {
        start: limit.start,
        end: limit.end,
        amount: value,
        currency_code: limit.currency,
      });

    await save(source, from, next.from);
    try {
      await save(target, to, next.to);
    } catch (error) {
      // Half a move would lose money from the plan, so put the first one back.
      await save(source, from, from.amount);
      throw error;
    }
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }

  revalidatePath('/budgets');
  revalidatePath('/dashboard');
  return {};
}
