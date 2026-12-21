'use client';

import * as React from 'react';
import Link from 'next/link';
import { useActionState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Loader2,
  MinusCircle,
  RotateCw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormMessage } from '@/components/auth/form-shell';
import { Receipt } from '@/components/capture/receipt';
import { TraceTimeline } from '@/components/capture/trace';
import { formatMoney } from '@/lib/money';
import { preview, STATUS_META, timeAgo } from '@/lib/ingest/format';
import type { Candidate, MessageStatus, TraceStep } from '@/lib/ingest/types';
import {
  bookManualAction,
  dismissMessageAction,
  mapAccountAction,
  retryMessageAction,
  type ActionState,
} from '@/server/ingest/actions';
import { cn } from '@/lib/utils';

export interface MessageView {
  id: string;
  sourceLabel: string;
  status: MessageStatus;
  skipCode: string | null;
  reason: string | null;
  parser: string | null;
  sender: string | null;
  candidate: Partial<Candidate> | null;
  trace: TraceStep[];
  fireflyGroupId: string | null;
  error: string | null;
  attempts: number;
  receivedAt: string;
  text: string | null;
}

const ICON: Record<
  MessageStatus,
  { icon: React.ComponentType<{ className?: string }>; tone: string }
> = {
  booked: { icon: CheckCircle2, tone: 'bg-income-muted text-income' },
  needs_input: { icon: AlertCircle, tone: 'bg-warning-muted text-warning' },
  failed: { icon: AlertCircle, tone: 'bg-expense-muted text-expense' },
  skipped: { icon: MinusCircle, tone: 'bg-muted text-muted-foreground' },
  duplicate: { icon: Copy, tone: 'bg-muted text-muted-foreground' },
  held: { icon: Clock, tone: 'bg-transfer-muted text-transfer' },
  received: { icon: Loader2, tone: 'bg-transfer-muted text-transfer' },
  processing: { icon: Loader2, tone: 'bg-transfer-muted text-transfer' },
};

function headline(m: MessageView): string {
  const c = m.candidate;
  if (m.status === 'booked' && c?.amount) {
    const who = c.type === 'deposit' ? c.source : c.destination;
    return `${c.currency ? formatMoney(c.amount, { currency: c.currency }) : c.amount}${who ? ` · ${who}` : ''}`;
  }
  if (m.status === 'skipped' || m.status === 'duplicate')
    return m.reason ?? STATUS_META[m.status].label;
  if (m.status === 'held') return m.reason ?? STATUS_META.held.hint;
  if (m.status === 'needs_input' || m.status === 'failed')
    return m.reason ?? m.error ?? STATUS_META[m.status].hint;
  return STATUS_META[m.status].hint;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-muted-foreground text-xs">{label}</Label>
      {children}
    </div>
  );
}

function ManualForm({ m, names }: { m: MessageView; names: string[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(bookManualAction, {});
  const c = m.candidate ?? {};
  const listId = `names-${m.id}`;
  return (
    <form action={action} className="bg-muted/40 space-y-3 rounded-xl border p-4">
      <input type="hidden" name="messageId" value={m.id} />
      <p className="text-sm font-medium">Book it by hand</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Type">
          <Select name="type" defaultValue={c.type ?? 'withdrawal'}>
            <option value="withdrawal">Withdrawal</option>
            <option value="deposit">Deposit</option>
            <option value="transfer">Transfer</option>
          </Select>
        </Field>
        <Field label="Amount">
          <Input name="amount" inputMode="decimal" defaultValue={c.amount ?? ''} required />
        </Field>
        <Field label="Date">
          <Input
            name="date"
            placeholder="YYYY-MM-DD"
            defaultValue={c.date ?? m.receivedAt.slice(0, 10)}
            required
          />
        </Field>
        <Field label="From">
          <Input name="source" list={listId} defaultValue={c.source ?? ''} required />
        </Field>
        <Field label="To">
          <Input name="destination" list={listId} defaultValue={c.destination ?? ''} required />
        </Field>
        <Field label="Category (optional)">
          <Input name="category" defaultValue={c.category ?? ''} />
        </Field>
        <div className="sm:col-span-3">
          <Field label="Description">
            <Input name="description" defaultValue={c.description ?? ''} required />
          </Field>
        </div>
      </div>
      {c.currency ? (
        <input type="hidden" name="currency" value={c.currency} />
      ) : (
        <Field label="Currency">
          <Input name="currency" placeholder="USD" maxLength={3} required />
        </Field>
      )}
      <datalist id={listId}>
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? 'Booking…' : 'Book this transaction'}
        </Button>
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
        {state.notice ? <FormMessage tone="notice">{state.notice}</FormMessage> : null}
      </div>
    </form>
  );
}

function MapAccountForm({ m, accounts }: { m: MessageView; accounts: string[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(mapAccountAction, {});
  const ref =
    m.candidate?.accountRef ?? /Which of your accounts is (.+?)\?/.exec(m.reason ?? '')?.[1] ?? '';
  return (
    <form
      action={action}
      className="bg-warning-muted/50 space-y-3 rounded-xl border border-dashed p-4"
    >
      <input type="hidden" name="messageId" value={m.id} />
      <input type="hidden" name="ref" value={ref} />
      <p className="flex items-center gap-2 text-sm font-medium">
        <Wand2 className="size-4" aria-hidden="true" />
        Which account is{' '}
        <code className="bg-background rounded px-1.5 py-0.5 font-mono text-xs">{ref}</code>?
      </p>
      <p className="text-muted-foreground text-xs">
        Pick it once and every future message from this card or account is booked correctly. This
        message is re-read right away.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Select name="account" required defaultValue="" aria-label="Your account">
            <option value="" disabled>
              Choose one of your accounts…
            </option>
            {accounts.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? 'Saving…' : 'Remember and re-read'}
        </Button>
      </div>
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      {state.notice ? <FormMessage tone="notice">{state.notice}</FormMessage> : null}
    </form>
  );
}

export function MessageCard({
  message: m,
  names,
  accounts,
  defaultOpen = false,
}: {
  message: MessageView;
  names: string[];
  accounts: string[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const [manual, setManual] = React.useState(false);
  const meta = STATUS_META[m.status];
  const { icon: Icon, tone } = ICON[m.status];
  const needsAccount = m.status === 'needs_input' && /Which of your accounts/.test(m.reason ?? '');
  const settleable = m.status === 'needs_input' || m.status === 'failed';

  return (
    <article
      className={cn(
        'bg-card overflow-hidden rounded-xl border transition-shadow',
        open ? 'shadow-md' : 'hover:shadow-sm',
        settleable && 'border-warning/40',
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="focus-visible:outline-ring flex w-full items-start gap-3 p-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <span
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
            tone,
          )}
        >
          <Icon
            className={cn(
              'size-4',
              (m.status === 'processing' || m.status === 'received') && 'animate-spin',
            )}
            aria-hidden="true"
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{headline(m)}</span>
            {m.parser === 'model' ? (
              <Badge variant="transfer">
                <Sparkles className="size-3" aria-hidden="true" />
                model
              </Badge>
            ) : null}
          </span>
          <span className="text-muted-foreground mt-0.5 block truncate text-sm">
            {preview(m.text)}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1.5">
          <Badge variant={meta.badge}>{meta.label}</Badge>
          <span className="text-muted-foreground text-xs whitespace-nowrap">
            {timeAgo(m.receivedAt)}
          </span>
        </span>
        <ChevronDown
          className={cn(
            'text-muted-foreground mt-2 size-4 shrink-0 transition-transform',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="space-y-5 border-t p-4">
          <div className="inner-wide:grid-cols-2 grid gap-5 lg:grid-cols-2">
            <div className="space-y-4">
              <div>
                <p className="text-muted-foreground mb-1.5 text-[11px] font-medium tracking-wide uppercase">
                  The message
                </p>
                <p className="bg-muted/60 rounded-2xl rounded-tl-sm border px-4 py-3 text-sm leading-relaxed break-words whitespace-pre-wrap">
                  {m.text ?? 'The raw text has been removed after the retention period.'}
                </p>
                <p className="text-muted-foreground mt-1.5 text-xs">
                  {m.sourceLabel}
                  {m.sender ? ` · from ${m.sender}` : ''} ·{' '}
                  {m.receivedAt.slice(0, 16).replace('T', ' ')} UTC
                  {m.parser ? ` · read by ${m.parser.replace('template:', 'template ')}` : ''}
                  {m.attempts > 1 ? ` · ${m.attempts} attempts` : ''}
                </p>
              </div>
              {m.candidate?.amount ? (
                <Receipt
                  candidate={m.candidate}
                  heading={
                    m.status === 'booked'
                      ? 'Booked as'
                      : m.status === 'held'
                        ? 'Waiting to be booked as'
                        : 'Would be booked as'
                  }
                />
              ) : null}
            </div>
            <div>
              <p className="text-muted-foreground mb-2 text-[11px] font-medium tracking-wide uppercase">
                How it was read
              </p>
              <TraceTimeline steps={m.trace} />
            </div>
          </div>

          {m.error && m.status === 'failed' ? (
            <FormMessage tone="error">{m.error}</FormMessage>
          ) : null}

          {needsAccount ? <MapAccountForm m={m} accounts={accounts} /> : null}
          {manual ? <ManualForm m={m} names={names} /> : null}

          <div className="flex flex-wrap items-center gap-2">
            {m.status === 'booked' && m.fireflyGroupId ? (
              <Button asChild size="sm" variant="outline">
                <Link href={`/transactions/${m.fireflyGroupId}`}>Open the transaction</Link>
              </Button>
            ) : null}
            {m.status !== 'booked' ? (
              <form action={retryMessageAction}>
                <input type="hidden" name="id" value={m.id} />
                <Button type="submit" size="sm" variant="outline">
                  <RotateCw className="size-3.5" aria-hidden="true" />
                  {m.status === 'held' ? 'Book it on its own now' : 'Read again'}
                </Button>
              </form>
            ) : null}
            {m.status !== 'booked' && !manual ? (
              <Button type="button" size="sm" variant="outline" onClick={() => setManual(true)}>
                Book by hand
              </Button>
            ) : null}
            {settleable ? (
              <form action={dismissMessageAction}>
                <input type="hidden" name="id" value={m.id} />
                <Button type="submit" size="sm" variant="ghost">
                  Dismiss
                </Button>
              </form>
            ) : null}
          </div>
        </div>
      ) : null}
    </article>
  );
}
