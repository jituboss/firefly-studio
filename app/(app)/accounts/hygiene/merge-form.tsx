'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';
import { FormMessage } from '@/components/auth/form-shell';
import { mergePayeeAction, type ReviewState } from '@/server/firefly/review-actions';

function Submit({ source, target }: { source: string; target: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant="outline" disabled={pending}>
      {pending ? 'Merging…' : `Merge “${source}” into “${target}”`}
    </Button>
  );
}

/** One duplicate → the account to keep. Re-points its withdrawals and deletes it once empty. */
export function MergeForm({
  sourceId,
  sourceName,
  targetName,
}: {
  sourceId: string;
  sourceName: string;
  targetName: string;
}) {
  const [state, dispatch] = useActionState<ReviewState, FormData>(mergePayeeAction, {});
  return (
    <form action={dispatch} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="sourceId" value={sourceId} />
      <input type="hidden" name="sourceName" value={sourceName} />
      <input type="hidden" name="targetName" value={targetName} />
      <Submit source={sourceName} target={targetName} />
      {state.ok ? <span className="text-muted-foreground text-xs">Merged.</span> : null}
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
    </form>
  );
}
