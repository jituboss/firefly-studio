/** E13-06 — what is actually held in this currency. */
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { fireflyGet } from '@/server/firefly/api';

interface Listed {
  data: Array<{
    id: string;
    attributes: {
      name?: string;
      title?: string;
      group_title?: string | null;
      start?: string;
      transactions?: Array<{ description: string }>;
    };
  }>;
  meta?: { pagination?: { total?: number } };
}

const KINDS = [
  { path: 'accounts', label: 'Accounts', href: (id: string) => `/accounts/${id}` },
  { path: 'transactions', label: 'Transactions', href: (id: string) => `/transactions/${id}` },
  { path: 'bills', label: 'Subscriptions', href: (id: string) => `/bills/${id}` },
  { path: 'recurrences', label: 'Recurring', href: (id: string) => `/recurring/${id}` },
  { path: 'budget-limits', label: 'Budget limits', href: null },
  { path: 'rules', label: 'Rules', href: (id: string) => `/rules/${id}` },
] as const;

export async function CurrencyUsage({ code }: { code: string }) {
  const sections = await Promise.all(
    KINDS.map(async (kind) => {
      // One kind that cannot be read is left out; the page is still usable.
      const list = await fireflyGet<Listed>(
        `/v1/currencies/${encodeURIComponent(code)}/${kind.path}?limit=5`,
      ).catch(() => null);
      return list && list.data.length > 0 ? { kind, list } : null;
    }),
  );
  const used = sections.filter((section) => section !== null);
  if (used.length === 0) return null;

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <h2 className="text-sm font-medium">Used by</h2>
        {used.map(({ kind, list }) => (
          <section key={kind.path} className="space-y-1">
            <h3 className="text-muted-foreground text-xs">
              {kind.label} ({list.meta?.pagination?.total ?? list.data.length})
            </h3>
            <ul>
              {list.data.map((item) => {
                const a = item.attributes;
                const text =
                  a.name ??
                  a.title ??
                  a.group_title ??
                  a.transactions?.[0]?.description ??
                  a.start?.slice(0, 10) ??
                  `#${item.id}`;
                return (
                  <li key={item.id} className="truncate text-sm">
                    {kind.href ? (
                      <Link className="hover:underline" href={kind.href(item.id)}>
                        {text}
                      </Link>
                    ) : (
                      text
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}
