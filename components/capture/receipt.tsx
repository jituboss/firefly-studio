import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatMoney } from '@/lib/money';
import type { Candidate } from '@/lib/ingest/types';
import { cn } from '@/lib/utils';

const TYPE = {
  withdrawal: { label: 'Withdrawal', icon: ArrowUpRight, tone: 'bg-expense-muted text-expense' },
  deposit: { label: 'Deposit', icon: ArrowDownLeft, tone: 'bg-income-muted text-income' },
  transfer: { label: 'Transfer', icon: ArrowLeftRight, tone: 'bg-transfer-muted text-transfer' },
} as const;

/** What would be (or was) written to Firefly, laid out like the transaction it will become. */
export function Receipt({
  candidate,
  heading,
  className,
}: {
  candidate: Partial<Candidate>;
  heading?: string;
  className?: string;
}) {
  const type = TYPE[candidate.type ?? 'withdrawal'];
  const Icon = type.icon;
  const tags = candidate.tags ?? [];
  return (
    <div className={cn('bg-card overflow-hidden rounded-xl border shadow-xs', className)}>
      {heading ? (
        <p className="text-muted-foreground border-b px-4 py-2 text-[11px] font-medium tracking-wide uppercase">
          {heading}
        </p>
      ) : null}
      <div className="flex items-start gap-3 p-4">
        <span
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-full',
            type.tone,
          )}
        >
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="truncate font-medium">{candidate.description ?? type.label}</p>
            {candidate.amount ? (
              <p className="text-lg font-semibold tabular-nums">
                {candidate.currency
                  ? formatMoney(candidate.amount, { currency: candidate.currency })
                  : candidate.amount}
              </p>
            ) : null}
          </div>
          <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-1.5 text-sm">
            <span className="text-foreground">{candidate.source ?? '—'}</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
            <span className="text-foreground">{candidate.destination ?? '—'}</span>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">{type.label}</Badge>
            {candidate.date ? <Badge variant="outline">{candidate.date}</Badge> : null}
            {candidate.category ? <Badge variant="secondary">{candidate.category}</Badge> : null}
            {candidate.budget ? (
              <Badge variant="secondary">Budget · {candidate.budget}</Badge>
            ) : null}
            {tags.map((tag) => (
              <Badge key={tag} variant={tag === 'needs-review' ? 'warning' : 'outline'}>
                {tag}
              </Badge>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
