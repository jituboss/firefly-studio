import 'server-only';
import { parseConfig } from '@/lib/custom-report';
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '@/server/db';
import { fireflyConnections, savedReports, users } from '@/server/db/schema';
import { getBasicSummary, getExpenseByCategory } from '@/server/firefly/queries';
import { withConnection } from '@/server/firefly/connection-context';
import { localParts } from '@/lib/notifications/settings';
import { shiftDays } from '@/lib/notifications/rules';
import { toDecimal } from '@/lib/money';
import { notify, settingsFor } from './service';
import { loadConnection } from './ledger-sweep';

/** Weekly and monthly summaries, and saved reports on a schedule. */

async function figures(start: string, end: string, currency: string) {
  const [summary, categories] = await Promise.all([
    getBasicSummary(start, end),
    getExpenseByCategory(start, end),
  ]);
  const value = (prefix: string) =>
    toDecimal(
      summary[`${prefix}-in-${currency}`]?.value_parsed
        ? String(summary[`${prefix}-in-${currency}`]!.monetary_value)
        : '0',
    )
      .abs()
      .toFixed(2);
  const top = categories
    .filter((entry) => entry.currency_code === currency)
    .sort((a, b) => Math.abs(b.difference_float) - Math.abs(a.difference_float))
    .slice(0, 3)
    .map((entry) => entry.name ?? 'Uncategorised')
    .join(', ');
  return { spent: value('spent'), earned: value('earned'), top, currency };
}

/** The period a digest or schedule covers if it is due right now, else null. */
export function duePeriod(
  frequency: 'weekly' | 'monthly',
  at: { date: string; hour: number; weekday: number },
  settings: { digestDay: number; digestHour: number },
): { start: string; end: string } | null {
  if (at.hour < settings.digestHour) return null;
  const end = shiftDays(at.date, -1);
  if (frequency === 'weekly') {
    return at.weekday === settings.digestDay ? { start: shiftDays(at.date, -7), end } : null;
  }
  return at.date.endsWith('-01') ? { start: `${end.slice(0, 7)}-01`, end } : null;
}

export async function runDigests(userId: string): Promise<void> {
  const [row] = await db
    .select({ id: fireflyConnections.id, timezone: users.timezone })
    .from(fireflyConnections)
    .innerJoin(users, eq(fireflyConnections.userId, users.id))
    .where(and(eq(users.id, userId), eq(fireflyConnections.isDefault, true)))
    .limit(1);
  if (!row) return;

  const settings = await settingsFor(userId);
  const at = localParts(new Date(), row.timezone ?? 'UTC');
  const weekly = duePeriod('weekly', at, settings);
  const monthly = duePeriod('monthly', at, settings);

  if (weekly || monthly) {
    const loaded = await loadConnection(row.id);
    if (loaded) {
      await withConnection(loaded.active, async () => {
        for (const [kind, period] of [
          ['digest.weekly', weekly],
          ['digest.monthly', monthly],
        ] as const) {
          if (!period) continue;
          await notify({
            userId,
            connectionId: row.id,
            kind,
            payload: {
              ...period,
              ...(await figures(period.start, period.end, loaded.active.primaryCurrency)),
              month: period.start.slice(0, 7),
            },
            dedupeKey: `${kind}:${period.end}`,
          });
        }
      });
    }
  }

  const scheduled = await db
    .select()
    .from(savedReports)
    .where(and(eq(savedReports.userId, userId), isNotNull(savedReports.scheduleCron)));
  for (const report of scheduled) {
    const frequency = report.scheduleCron === 'weekly' ? 'weekly' : 'monthly';
    const period = duePeriod(frequency, at, settings);
    if (!period) continue;
    await notify({
      userId,
      kind: 'report.scheduled',
      payload: {
        reportId: report.id,
        name: report.name,
        ...period,
        // What the link opens: the saved definition, over the period just ended.
        query: new URLSearchParams({
          ...period,
          ...Object.fromEntries(
            Object.entries(parseConfig(report.config)).map(([key, value]) => [key, String(value)]),
          ),
        }).toString(),
      },
      dedupeKey: `report.scheduled:${report.id}:${period.end}`,
    });
  }
}
