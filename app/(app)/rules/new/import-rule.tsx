'use client';

import { useActionState } from 'react';
import { importRuleAction } from '@/server/firefly/rule-json-actions';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormMessage } from '@/components/auth/form-shell';

export function ImportRule({ groups }: { groups: Array<{ id: string; title: string }> }) {
  const [state, action, pending] = useActionState(importRuleAction, {});
  return (
    <details className="rounded-lg border p-4">
      <summary className="cursor-pointer text-sm font-medium">Import a rule from JSON</summary>
      <form action={action} className="mt-3 space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="rule-json">Rule JSON</Label>
          <textarea
            id="rule-json"
            name="json"
            required
            rows={8}
            className="border-input bg-background w-full rounded-md border p-2 font-mono text-xs"
          />
        </div>
        <Select name="rule_group_id" aria-label="Rule group">
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.title}
            </option>
          ))}
        </Select>
        <p className="text-muted-foreground text-xs">
          It is added switched off, so you can read it before it runs.
        </p>
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
        <Button type="submit" size="sm" disabled={pending}>
          Import
        </Button>
      </form>
    </details>
  );
}
