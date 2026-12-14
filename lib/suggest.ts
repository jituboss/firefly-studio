/** E7-06 — the category this payee has usually been filed under. */
export function usualCategory(names: Array<string | null | undefined>): string | null {
  const counts = new Map<string, number>();
  for (const name of names) {
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const [best] = [...counts].sort((a, b) => b[1] - a[1]);
  if (!best) return null;
  // At least twice, and more often than not: a guess that is usually wrong is noise.
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  return best[1] >= 2 && best[1] * 2 > total ? best[0] : null;
}
