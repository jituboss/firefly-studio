'use client';

import * as React from 'react';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  LIABILITY_KINDS,
  formatLiabilities,
  type LiabilityKind,
  type LiabilityProfile,
} from '@/lib/agent/scopes';
import type { LiabilityAccount } from '@/server/agent/liability-accounts';

const KIND_LABEL: Record<LiabilityKind, string> = {
  card: 'Card',
  loan: 'Loan',
  mortgage: 'Mortgage',
  other: 'Other',
};

interface Row {
  name: string;
  guess: LiabilityKind | null;
  kind: LiabilityKind | '';
  limit: string;
  due: string;
}

function rowsOf(
  accounts: readonly LiabilityAccount[],
  profiles: Record<string, LiabilityProfile>,
): Row[] {
  const saved = new Map(
    Object.entries(profiles).map(([n, p]) => [n.toLowerCase(), [n, p] as const]),
  );
  const row = (name: string, guess: LiabilityKind | null, p?: LiabilityProfile): Row => ({
    name,
    guess,
    kind: p?.kind ?? '',
    limit: p?.limit ?? '',
    due: p?.dueDay ? String(p.dueDay) : '',
  });
  const rows = accounts.map((a) => {
    const hit = saved.get(a.name.toLowerCase());
    saved.delete(a.name.toLowerCase());
    return row(a.name, a.guess, hit?.[1]);
  });
  // Saved for a name Firefly does not list (renamed, closed, or Firefly unreachable): keep it.
  return [...rows, ...[...saved.values()].map(([name, p]) => row(name, null, p))];
}

function profilesOf(rows: readonly Row[]): Record<string, LiabilityProfile> {
  const out: Record<string, LiabilityProfile> = {};
  for (const r of rows) {
    const profile: LiabilityProfile = {};
    if (r.kind) profile.kind = r.kind;
    const limit = r.limit.replace(/[,\s]/g, '');
    const card = (r.kind || r.guess) === 'card';
    if (card && limit) profile.limit = limit;
    if (r.due) profile.dueDay = Number.parseInt(r.due, 10);
    if (Object.keys(profile).length) out[r.name] = profile;
  }
  return out;
}

/** One row per card or loan. Submits the same `liabilities` field the settings have always read. */
export function LiabilityEditor({
  accounts,
  profiles,
  idPrefix,
}: {
  accounts: readonly LiabilityAccount[];
  profiles: Record<string, LiabilityProfile>;
  idPrefix: string;
}) {
  const [rows, setRows] = React.useState(() => rowsOf(accounts, profiles));
  const set = (i: number, patch: Partial<Row>) =>
    setRows((all) => all.map((r, at) => (at === i ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-3">
      <input type="hidden" name="liabilities" value={formatLiabilities(profilesOf(rows))} />
      {rows.length === 0 ? (
        <p className="text-muted-foreground rounded-xl border border-dashed p-4 text-sm">
          Firefly lists no cards or loans.
        </p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {rows.map((r, i) => {
            const card = (r.kind || r.guess) === 'card';
            const id = `${idPrefix}-liability-${i}`;
            return (
              <li
                key={r.name}
                className="grid grid-cols-2 items-end gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_9rem_8rem_5.5rem]"
              >
                <p className="col-span-2 self-center text-sm font-medium break-words sm:col-span-1">
                  {r.name}
                  {r.guess === null ? (
                    <span className="text-muted-foreground block text-xs font-normal">
                      Not in Firefly’s active accounts
                    </span>
                  ) : null}
                </p>
                <label className="space-y-1" htmlFor={`${id}-kind`}>
                  <span className="text-muted-foreground block text-xs">Type</span>
                  <Select
                    id={`${id}-kind`}
                    aria-label={`Type of ${r.name}`}
                    value={r.kind}
                    onChange={(e) => set(i, { kind: e.target.value as Row['kind'] })}
                  >
                    <option value="">{r.guess ? `Auto: ${KIND_LABEL[r.guess]}` : 'Auto'}</option>
                    {LIABILITY_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                </label>
                {card ? (
                  <label className="space-y-1" htmlFor={`${id}-limit`}>
                    <span className="text-muted-foreground block text-xs">Credit limit</span>
                    <Input
                      id={`${id}-limit`}
                      aria-label={`Credit limit of ${r.name}`}
                      inputMode="decimal"
                      pattern="[0-9, ]*(\.[0-9]{1,4})?"
                      value={r.limit}
                      onChange={(e) => set(i, { limit: e.target.value })}
                    />
                  </label>
                ) : (
                  <span aria-hidden="true" className="hidden sm:block" />
                )}
                <label className="space-y-1" htmlFor={`${id}-due`}>
                  <span className="text-muted-foreground block text-xs">Due day</span>
                  <Select
                    id={`${id}-due`}
                    aria-label={`Payment due day of ${r.name}`}
                    value={r.due}
                    onChange={(e) => set(i, { due: e.target.value })}
                  >
                    <option value="">—</option>
                    {Array.from({ length: 31 }, (_, d) => (
                      <option key={d + 1} value={d + 1}>
                        {d + 1}
                      </option>
                    ))}
                  </Select>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
