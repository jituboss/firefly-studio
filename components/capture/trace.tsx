import { AlertTriangle, ArrowRightLeft, Check, CircleDot, SkipForward, X } from 'lucide-react';
import type { TraceStep } from '@/lib/ingest/types';
import { cn } from '@/lib/utils';

const STAGE_LABEL: Record<string, string> = {
  filter: 'Is it a transaction?',
  template: 'Reading',
  model: 'Language model',
  date: 'Date',
  accounts: 'Your accounts',
  rule: 'Your rules',
  payee: 'Payee',
  category: 'Category',
  budget: 'Budget',
  policy: 'Safety net',
  dedupe: 'Duplicates',
};

const ICON = {
  pass: { icon: Check, tone: 'bg-income-muted text-income' },
  change: { icon: ArrowRightLeft, tone: 'bg-transfer-muted text-transfer' },
  info: { icon: CircleDot, tone: 'bg-muted text-muted-foreground' },
  skip: { icon: SkipForward, tone: 'bg-muted text-muted-foreground' },
  fail: { icon: X, tone: 'bg-expense-muted text-expense' },
} as const;

/** The pipeline's reasoning as a vertical timeline — what it saw and what it changed, in order. */
export function TraceTimeline({
  steps,
  className,
}: {
  steps: readonly TraceStep[];
  className?: string;
}) {
  if (steps.length === 0) {
    return <p className="text-muted-foreground text-sm">No trace was recorded for this message.</p>;
  }
  return (
    <ol className={cn('relative space-y-0', className)} aria-label="How this message was read">
      {steps.map((step, i) => {
        const { icon: Icon, tone } = ICON[step.outcome] ?? ICON.info;
        const last = i === steps.length - 1;
        return (
          <li key={`${step.stage}-${i}`} className="relative flex gap-3 pb-4 last:pb-0">
            {!last ? (
              <span
                aria-hidden="true"
                className="bg-border absolute top-6 bottom-0 left-[11px] w-px"
              />
            ) : null}
            <span
              className={cn(
                'z-10 flex size-6 shrink-0 items-center justify-center rounded-full',
                tone,
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 pt-px">
              <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
                {STAGE_LABEL[step.stage] ?? step.stage}
              </p>
              <p className="text-sm leading-snug">{step.label}</p>
              {step.detail ? (
                <p className="text-muted-foreground mt-0.5 text-xs leading-snug">{step.detail}</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function NeedsAttentionNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="bg-warning-muted text-warning flex items-start gap-2 rounded-lg px-3 py-2 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
