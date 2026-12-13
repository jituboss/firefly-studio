'use client';

import { useActionState, useEffect } from 'react';
import { RotateCcw } from 'lucide-react';
import { restoreVersionAction, type RestoreState } from '@/server/firefly/history-actions';
import { ConfirmButton } from '@/components/ui/confirm';
import { FormMessage } from '@/components/auth/form-shell';

export function RestoreButton({
  id,
  versionId,
  when,
  disabled,
}: {
  id: string;
  versionId: string;
  when: string;
  disabled: boolean;
}) {
  const [state, action] = useActionState<RestoreState, FormData>(restoreVersionAction, {});
  useEffect(() => {
    if (state.redirectTo) window.location.assign(state.redirectTo);
  }, [state]);
  return (
    <form action={action} className="contents">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="versionId" value={versionId} />
      <ConfirmButton
        title="Restore this version?"
        message={`The transaction goes back to how it was on ${when}. The present state stays in the history, so you can return to it.`}
        confirmLabel="Restore"
        pendingLabel="Restoring…"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-label={`Restore the version from ${when}`}
      >
        <RotateCcw className="size-4" aria-hidden="true" />
        Restore
      </ConfirmButton>
      {state.error ? (
        <div className="basis-full">
          <FormMessage tone="error">{state.error}</FormMessage>
        </div>
      ) : null}
    </form>
  );
}
