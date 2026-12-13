'use client';

import { useActionState, useEffect } from 'react';
import { forgetLessonAction, type RestoreState } from '@/server/firefly/history-actions';
import { Button } from '@/components/ui/button';
import { FormMessage } from '@/components/auth/form-shell';

export function UndoLesson({
  transactionId,
  mappingId,
}: {
  transactionId: string;
  mappingId: string;
}) {
  const [state, action, pending] = useActionState<RestoreState, FormData>(forgetLessonAction, {});
  useEffect(() => {
    if (state.redirectTo) window.location.assign(state.redirectTo);
  }, [state]);
  return (
    <form action={action}>
      <input type="hidden" name="transactionId" value={transactionId} />
      <input type="hidden" name="mappingId" value={mappingId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? 'Removing…' : 'Undo'}
      </Button>
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
    </form>
  );
}
