'use client';

import * as React from 'react';
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';
import { BulkAssignToolbar } from '@/components/bulk-assign-toolbar';
import { FormMessage } from '@/components/auth/form-shell';
import { UncategorisedTable } from '@/app/(app)/categories/uncategorised/table';
import { bulkSetCategoryAction } from '@/server/firefly/category-actions';
import {
  bulkSetPayeeAction,
  markReviewedAction,
  type ReviewState,
} from '@/server/firefly/review-actions';
import type { Transaction } from '@/server/firefly/types';

function ReviewedButton({ count }: { count: number }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant="outline" disabled={pending || count === 0}>
      {pending ? 'Saving…' : `Looks right — mark ${count} reviewed`}
    </Button>
  );
}

/**
 * Review inbox: transactions the SMS webhook could not place with confidence (tag `needs-review`: unknown payee booked to
 * Fallback, unknown account, missing destination). Pick a payee and/or a category in bulk, or confirm they are fine.
 */
export function ReviewClient({
  transactions,
  timezone,
}: {
  transactions: Transaction[];
  timezone: string;
}) {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const ids = React.useMemo(() => transactions.map((t) => t.id), [transactions]);
  const clear = () => setSelected(new Set());
  const [state, dispatch] = useActionState<ReviewState, FormData>(markReviewedAction, {});

  React.useEffect(() => {
    if (state.ok) clear();
  }, [state]);

  return (
    <>
      <div className="space-y-2">
        <BulkAssignToolbar
          action={bulkSetPayeeAction}
          endpoint="accounts"
          valueName="destination_name"
          applyLabel="Set payee on"
          placeholder="Pick or type the payee…"
          selectedIds={[...selected]}
          onSuccess={clear}
        />
        <BulkAssignToolbar
          action={bulkSetCategoryAction}
          endpoint="categories"
          valueName="category_name"
          applyLabel="Set category on"
          placeholder="Pick or type a category…"
          selectedIds={[...selected]}
          onSuccess={clear}
        />
        <form action={dispatch} className="flex flex-wrap items-center gap-3">
          {[...selected].map((id) => (
            <input key={id} type="hidden" name="ids" value={id} />
          ))}
          <ReviewedButton count={selected.size} />
          {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
          {state.notice ? <FormMessage tone="notice">{state.notice}</FormMessage> : null}
        </form>
      </div>
      <UncategorisedTable
        transactions={transactions}
        timezone={timezone}
        selected={selected}
        onToggle={(id) =>
          setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
        onToggleAll={() =>
          setSelected((prev) => (prev.size === ids.length ? new Set() : new Set(ids)))
        }
      />
    </>
  );
}
