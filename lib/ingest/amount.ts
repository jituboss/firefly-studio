import { Decimal } from '@/lib/money';

/**
 * Amounts as the messages write them: "1,234.50", "9,99,999.99" (lakh grouping), "17 000.00",
 * "BDT 5000", "USD20". Always returns a plain two-place string, or null when it is not a positive number.
 */
export function normaliseAmount(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw)
    .replace(/(?:BDT|Tk\.?|USD|Taka|৳|\$)/gi, '')
    .replace(/(?<=\d)[\s,](?=\d{3}\b)/g, '')
    .replace(/,/g, '')
    .trim();
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const value = new Decimal(cleaned);
  if (!value.isFinite() || value.lte(0)) return null;
  return value.toFixed(2);
}

/** Two amounts are "the same" for duplicate purposes when they differ by less than 50 paisa. */
export function sameAmount(a: string, b: string): boolean {
  return new Decimal(a).minus(new Decimal(b)).abs().lt(0.5);
}
