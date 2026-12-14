/** E9-06 — when a savings goal is reached at a given monthly pace. */
import { divide, toDecimal } from '@/lib/money';

export interface Projection {
  /** Months until the target, or null when the pace never gets there. */
  months: number | null;
  /** Balance at the end of month 0, 1, 2 … capped at five years. */
  points: number[];
}

export function projectSavings(current: string, target: string, perMonth: string): Projection {
  const have = toDecimal(current);
  const goal = toDecimal(target);
  const pace = toDecimal(perMonth);
  if (have.greaterThanOrEqualTo(goal)) return { months: 0, points: [have.toNumber()] };
  if (!pace.greaterThan(0)) return { months: null, points: [have.toNumber()] };
  const months = divide(goal.minus(have), pace).ceil().toNumber();
  const points = Array.from({ length: Math.min(months, 60) + 1 }, (_, month) =>
    Math.min(goal.toNumber(), have.plus(pace.times(month)).toNumber()),
  );
  return { months, points };
}
