'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { arrange } from '@/lib/account-appearance';
import { arrangeAccountsAction } from '@/server/account-appearance-actions';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Archive,
  ArrowUpDown,
  Banknote,
  CreditCard,
  Landmark,
  PiggyBank,
  Search,
  Settings2,
  Store,
  Wallet,
  X,
} from 'lucide-react';
import { Amount } from '@/components/ui/amount';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { isNegative, toDecimal } from '@/lib/money';
import { formatDate } from '@/lib/date';
import type { AccountBucket, MoneyKind } from '@/lib/account-summary';

/** The shared look of the small toggles under the search box. */
const CHIP =
  'text-muted-foreground hover:text-foreground inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors';

export interface AccountRow {
  /** E4-09 — the person's own colour for this account. */
  colour?: string;
  id: string;
  name: string;
  bucket: AccountBucket;
  kind: MoneyKind | null;
  role: string;
  balance: string;
  currency: string;
  decimals: number;
  active: boolean;
  countsTowardNetWorth: boolean;
  lastActivity: string | null;
  detail: string | null;
  /** Disclosure for a converted or partly unconverted figure ("incl. USD converted"). */
  note?: string;
}

type View = AccountBucket;

const VIEWS: Array<{ id: View; label: string }> = [
  { id: 'money', label: 'Your money' },
  { id: 'payee', label: 'Payees' },
  { id: 'income', label: 'Income' },
  { id: 'internal', label: 'Internal' },
];

/** Section order and presentation for the "Your money" view. */
const MONEY_SECTIONS: Array<{
  kind: MoneyKind;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { kind: 'checking', label: 'Checking', icon: Wallet },
  { kind: 'savings', label: 'Savings', icon: PiggyBank },
  { kind: 'cash', label: 'Cash', icon: Banknote },
  { kind: 'credit', label: 'Credit cards', icon: CreditCard },
  { kind: 'loan', label: 'Loans & debts', icon: Landmark },
];

const VIEW_COPY: Record<
  View,
  { empty: string; valueLabel: string; icon: React.ComponentType<{ className?: string }> }
> = {
  money: { empty: 'No accounts yet.', valueLabel: 'Balance', icon: Wallet },
  // An expense account's "balance" is really lifetime spend at that payee, and
  // a revenue account's is lifetime received. Calling either a balance, as the
  // old page did, invited people to read a merchant like a bank account.
  payee: { empty: 'No payees yet.', valueLabel: 'Total spent', icon: Store },
  income: { empty: 'No income sources yet.', valueLabel: 'Total received', icon: Landmark },
  internal: { empty: 'Nothing here.', valueLabel: 'Balance', icon: Settings2 },
};

export function AccountBrowser({
  order,
  rows,
  view,
  timezone,
  locale,
}: {
  order: string[];
  rows: AccountRow[];
  view: View;
  timezone: string;
  locale: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [query, setQuery] = React.useState('');
  const [showArchived, setShowArchived] = React.useState(false);

  const counts = React.useMemo(() => {
    const result: Record<View, number> = { money: 0, payee: 0, income: 0, internal: 0 };
    for (const row of rows) result[row.bucket] += 1;
    return result;
  }, [rows]);

  const visible = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (row.bucket !== view) return false;
      if (!row.active && !showArchived) return false;
      if (!needle) return true;
      return (
        row.name.toLowerCase().includes(needle) ||
        (row.detail ?? '').toLowerCase().includes(needle) ||
        row.role.toLowerCase().includes(needle)
      );
    });
  }, [rows, view, query, showArchived]);

  const archivedInView = rows.filter((row) => row.bucket === view && !row.active).length;
  const archivedToggle =
    archivedInView > 0 ? (
      // A chip, not a bare checkbox: same height and shape as Arrange beside it,
      // and a tap target a thumb can hit. The input stays a real checkbox.
      <label
        className={cn(
          CHIP,
          'has-[:checked]:border-primary/50 has-[:checked]:bg-primary/10 has-[:checked]:text-foreground has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-2',
        )}
      >
        <input
          type="checkbox"
          checked={showArchived}
          onChange={(event) => setShowArchived(event.target.checked)}
          className="sr-only"
        />
        <Archive className="size-3.5" aria-hidden="true" />
        Show archived ({archivedInView})
      </label>
    ) : null;

  function switchView(next: View) {
    const search = new URLSearchParams(params.toString());
    if (next === 'money') search.delete('view');
    else search.set('view', next);
    const qs = search.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <div className="min-w-0 space-y-4">
      {/*
         On mobile the tabs and search bar compete for the same narrow row,
         squeezing the search input to a sliver. Stack them vertically below
         the tab bar on small screens; sit them side-by-side from `sm` up.
      */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div
          role="tablist"
          aria-label="Account category"
          className="bg-muted inline-flex min-w-0 flex-wrap gap-1 rounded-lg p-0.5"
        >
          {VIEWS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={view === entry.id}
              onClick={() => switchView(entry.id)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors max-sm:py-2',
                view === entry.id
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {entry.label}
              <span className="text-muted-foreground tabular text-[0.6875rem]">
                {counts[entry.id]}
              </span>
            </button>
          ))}
        </div>

        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search accounts…"
            aria-label="Search accounts"
            className="pl-8"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>

        {view !== 'money' ? archivedToggle : null}
      </div>

      {visible.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center">
            <p className="text-muted-foreground text-sm">
              {query ? `Nothing matches “${query}”.` : VIEW_COPY[view].empty}
            </p>
          </CardContent>
        </Card>
      ) : view === 'money' ? (
        <MoneyView
          rows={visible}
          timezone={timezone}
          locale={locale}
          order={order}
          toggle={archivedToggle}
        />
      ) : (
        <RankedView rows={visible} view={view} timezone={timezone} locale={locale} />
      )}
    </div>
  );
}

function MoneyView({
  rows,
  timezone,
  locale,
  order,
  toggle,
}: {
  rows: AccountRow[];
  timezone: string;
  locale: string;
  order: string[];
  /** "Show archived", sharing a line with Arrange instead of costing its own. */
  toggle?: React.ReactNode;
}) {
  const [arranging, setArranging] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {toggle}
        <button
          type="button"
          onClick={() => setArranging(!arranging)}
          aria-pressed={arranging}
          className={cn(
            CHIP,
            'focus-visible:ring-ring ml-auto focus-visible:ring-2 focus-visible:outline-none',
            arranging && 'border-primary/50 bg-primary/10 text-foreground',
          )}
        >
          <ArrowUpDown className="size-3.5" aria-hidden="true" />
          {arranging ? 'Done arranging' : 'Arrange'}
        </button>
      </div>
      {MONEY_SECTIONS.map((section) => {
        // Largest first, then whatever the person has arranged by hand.
        const items = arrange(
          rows
            .filter((row) => row.kind === section.kind)
            .sort((a, b) => toDecimal(b.balance).abs().comparedTo(toDecimal(a.balance).abs())),
          order,
        );
        const move = (index: number, by: number) => {
          const ids = items.map((row) => row.id);
          const [id] = ids.splice(index, 1);
          ids.splice(index + by, 0, id!);
          startTransition(() => arrangeAccountsAction(ids));
        };
        if (items.length === 0) return null;

        return (
          <section key={section.kind} className="min-w-0 space-y-2">
            <div className="flex items-center gap-2">
              <section.icon className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold">{section.label}</h2>
              <span className="text-muted-foreground text-xs">{items.length}</span>
            </div>
            {arranging ? (
              <Card>
                <CardContent className="p-0">
                  <ul className="divide-border divide-y">
                    {items.map((row, index) => (
                      <li key={row.id} className="flex items-center gap-2 px-4 py-2">
                        <span className="min-w-0 flex-1 truncate text-sm">{row.name}</span>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={pending || index === 0}
                          aria-label={`Move ${row.name} up`}
                          onClick={() => move(index, -1)}
                        >
                          ↑
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={pending || index === items.length - 1}
                          aria-label={`Move ${row.name} down`}
                          onClick={() => move(index, 1)}
                        >
                          ↓
                        </Button>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ) : (
              <AccountList rows={items} timezone={timezone} locale={locale} />
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * Payees and income sources are most useful ranked by size — "where does the
 * money actually go" — rather than alphabetically, which is how the old page
 * buried a 2M merchant between two 500-taka ones.
 */
function RankedView({
  rows,
  view,
  timezone,
  locale,
}: {
  rows: AccountRow[];
  view: View;
  timezone: string;
  locale: string;
}) {
  const ranked = [...rows].sort((a, b) =>
    toDecimal(b.balance).abs().comparedTo(toDecimal(a.balance).abs()),
  );

  return (
    <section className="min-w-0 space-y-2">
      <p className="text-muted-foreground text-xs">
        {ranked.length} sorted by {VIEW_COPY[view].valueLabel.toLowerCase()}, largest first
      </p>
      <AccountList rows={ranked} timezone={timezone} locale={locale} showRank />
    </section>
  );
}

function AccountList({
  rows,
  timezone,
  locale,
  showRank = false,
}: {
  rows: AccountRow[];
  timezone: string;
  locale: string;
  showRank?: boolean;
}) {
  const anyColour = rows.some((row) => row.colour);
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardContent className="p-0">
        <ul className="divide-border divide-y">
          {rows.map((row, index) => (
            <li key={row.id}>
              <Link
                href={`/accounts/${row.id}`}
                className="hover:bg-accent/50 flex items-center gap-3 px-4 py-2.5 transition-colors"
              >
                {showRank ? (
                  <span className="text-muted-foreground tabular w-5 shrink-0 text-right text-xs">
                    {index + 1}
                  </span>
                ) : null}

                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 sm:flex-nowrap">
                    {row.colour ? (
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: row.colour }}
                      />
                    ) : anyColour ? (
                      // Keeps the names on one left edge when only some accounts have a colour.
                      <span aria-hidden="true" className="size-2.5 shrink-0" />
                    ) : null}
                    <span className="min-w-0 text-sm font-medium break-words sm:truncate">
                      {row.name}
                    </span>
                    {!row.active ? <Badge variant="secondary">Archived</Badge> : null}
                    {row.active && !row.countsTowardNetWorth ? (
                      <Badge variant="outline">Off net worth</Badge>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground line-clamp-2 text-xs sm:line-clamp-1">
                    {[
                      row.role,
                      row.detail,
                      row.note,
                      row.lastActivity
                        ? formatDate(row.lastActivity, { timezone, locale, style: 'relative' })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>

                <Amount
                  value={row.balance}
                  currency={row.currency}
                  decimalPlaces={row.decimals}
                  showSign={false}
                  compact
                  tone={isNegative(row.balance) ? 'expense' : 'neutral'}
                  className="shrink-0"
                />
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
