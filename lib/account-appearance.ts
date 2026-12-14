/** E4-09 — the person's own order and colours for their accounts. */
export const ACCOUNT_COLOURS = [
  { id: 'red', label: 'Red', value: '#dc2626' },
  { id: 'orange', label: 'Orange', value: '#ea580c' },
  { id: 'amber', label: 'Amber', value: '#d97706' },
  { id: 'green', label: 'Green', value: '#16a34a' },
  { id: 'teal', label: 'Teal', value: '#0d9488' },
  { id: 'blue', label: 'Blue', value: '#2563eb' },
  { id: 'violet', label: 'Violet', value: '#7c3aed' },
  { id: 'pink', label: 'Pink', value: '#db2777' },
] as const;

export interface AccountAppearance {
  order: string[];
  colours: Record<string, string>;
}

export function parseAppearance(raw: unknown): AccountAppearance {
  const value = (raw ?? {}) as { order?: unknown; colours?: unknown };
  const order = Array.isArray(value.order)
    ? value.order.filter((id): id is string => typeof id === 'string' && /^\d+$/.test(id))
    : [];
  const colours: Record<string, string> = {};
  for (const [id, colour] of Object.entries((value.colours ?? {}) as Record<string, unknown>)) {
    if (/^\d+$/.test(id) && ACCOUNT_COLOURS.some((entry) => entry.id === colour)) {
      colours[id] = String(colour);
    }
  }
  return { order, colours };
}

export const colourValue = (id: string | undefined) =>
  ACCOUNT_COLOURS.find((entry) => entry.id === id)?.value;

/** Arranged accounts first, in that order; the rest keep the order given. */
export function arrange<T extends { id: string }>(rows: T[], order: string[]): T[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...rows].sort(
    (a, b) => (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length),
  );
}
