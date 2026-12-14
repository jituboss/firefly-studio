'use client';

import * as React from 'react';
import { GripVertical } from 'lucide-react';
import { reallocateAction, type LimitRef } from '@/server/firefly/reallocate-actions';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Amount } from '@/components/ui/amount';

export interface EnvelopeRow extends LimitRef {
  name: string;
  amount: string;
  currency: string;
}

/**
 * Drag one envelope onto another, or pick both from the lists — the lists are
 * the whole feature for anyone without a pointer.
 */
export function Reallocate({ rows }: { rows: EnvelopeRow[] }) {
  const [from, setFrom] = React.useState(rows[0]?.limitId ?? '');
  const [to, setTo] = React.useState(rows[1]?.limitId ?? '');
  const [amount, setAmount] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [pending, startTransition] = React.useTransition();
  const input = React.useRef<HTMLInputElement>(null);

  const move = (event: React.FormEvent) => {
    event.preventDefault();
    const source = rows.find((row) => row.limitId === from);
    const target = rows.find((row) => row.limitId === to);
    if (!source || !target) return;
    startTransition(async () => {
      const result = await reallocateAction(source, target, amount.trim());
      setMessage(result.error ?? `Moved from ${source.name} to ${target.name}.`);
      if (!result.error) setAmount('');
    });
  };

  const picker = (id: string, label: string, value: string, set: (next: string) => void) => (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value} onChange={(event) => set(event.target.value)}>
        {rows.map((row) => (
          <option key={row.limitId} value={row.limitId}>
            {row.name}
          </option>
        ))}
      </Select>
    </div>
  );

  return (
    <details className="rounded-lg border p-4">
      <summary className="cursor-pointer text-sm font-medium">Move money between budgets</summary>
      <div className="mt-3 space-y-3">
        <ul className="flex flex-wrap gap-2">
          {rows.map((row) => (
            <li
              key={row.limitId}
              draggable
              onDragStart={(event) => event.dataTransfer.setData('text/plain', row.limitId)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const dragged = event.dataTransfer.getData('text/plain');
                if (!rows.some((other) => other.limitId === dragged) || dragged === row.limitId) {
                  return;
                }
                setFrom(dragged);
                setTo(row.limitId);
                input.current?.focus();
              }}
            >
              <Card className="cursor-grab">
                <CardContent className="flex items-center gap-2 px-3 py-2 text-sm">
                  <GripVertical className="text-muted-foreground size-4" aria-hidden="true" />
                  {row.name}
                  <Amount
                    value={row.amount}
                    currency={row.currency}
                    size="sm"
                    showSign={false}
                    tone="neutral"
                  />
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
        <form onSubmit={move} className="grid items-end gap-3 sm:grid-cols-4">
          {picker('move-from', 'From', from, setFrom)}
          {picker('move-to', 'To', to, setTo)}
          <div className="space-y-1.5">
            <Label htmlFor="move-amount">Amount</Label>
            <Input
              ref={input}
              id="move-amount"
              inputMode="decimal"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={pending || from === to}>
            Move
          </Button>
        </form>
        <p role="status" className="text-muted-foreground text-sm">
          {message}
        </p>
      </div>
    </details>
  );
}
