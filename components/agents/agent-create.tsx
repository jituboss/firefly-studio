'use client';

import * as React from 'react';
import Link from 'next/link';
import { useActionState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormMessage } from '@/components/auth/form-shell';
import { CopyField } from '@/components/capture/copy-button';
import {
  AlertFields,
  BookingFields,
  CardFields,
  CorrectionFields,
  PermissionFields,
  ReportFields,
} from '@/components/agents/settings-fields';
import type { LiabilityAccount } from '@/server/agent/liability-accounts';
import { ConnectionDetails } from '@/components/agents/connection-details';
import { createAgentAction, type AgentActionState } from '@/server/agent/actions';
import { AGENT_DEFAULTS } from '@/lib/agent/scopes';

const fieldId = (name: string) => `new-${name}`;

export function AgentCreate({
  connections,
  accounts,
  liabilities,
  origin,
}: {
  connections: { id: string; label: string; isDefault: boolean }[];
  accounts: string[];
  liabilities: LiabilityAccount[];
  origin: string;
}) {
  const [state, action, pending] = useActionState<AgentActionState, FormData>(
    createAgentAction,
    {},
  );

  if (state.created) {
    return (
      <div className="space-y-6">
        <div className="bg-card space-y-4 rounded-2xl border p-6">
          <div className="flex items-start gap-3">
            <span className="bg-income-muted text-income flex size-9 shrink-0 items-center justify-center rounded-lg">
              <ShieldCheck className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-semibold">“{state.created.label}” is ready</h2>
              <p className="text-muted-foreground text-sm">
                Copy the token now. It is shown only once; Studio keeps just a fingerprint of it.
              </p>
            </div>
          </div>
          <CopyField label="Token" value={state.created.token} secret />
        </div>
        <div className="bg-card space-y-4 rounded-2xl border p-6">
          <h2 className="font-semibold">Connect it</h2>
          <ConnectionDetails origin={origin} token={state.created.token} />
        </div>
        <Button asChild>
          <Link href={`/capture/agents/${state.created.id}`}>Open the agent</Link>
        </Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        // By hand, so a refused submit does not reset the fields.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        React.startTransition(() => action(data));
      }}
      className="bg-card space-y-6 rounded-2xl border p-6"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="agent-label">Name</Label>
          <Input
            id="agent-label"
            name="label"
            required
            maxLength={80}
            placeholder="Kitchen assistant"
          />
        </div>
        {connections.length > 1 ? (
          <div className="space-y-1.5">
            <Label htmlFor="agent-connection">Acts on</Label>
            <Select
              id="agent-connection"
              name="connectionId"
              defaultValue={connections.find((c) => c.isDefault)?.id ?? connections[0]?.id}
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>

      <PermissionFields settings={AGENT_DEFAULTS} id={fieldId} />

      {/* The rest has sensible defaults; closed sections are still part of the form. */}
      <div className="divide-y rounded-xl border">
        {(
          [
            [
              'Booking',
              <BookingFields key="b" settings={AGENT_DEFAULTS} id={fieldId} accounts={accounts} />,
            ],
            [
              'Cards & loans',
              <CardFields
                key="c"
                settings={AGENT_DEFAULTS}
                id={fieldId}
                liabilities={liabilities}
              />,
            ],
            ['Alerts', <AlertFields key="a" settings={AGENT_DEFAULTS} id={fieldId} />],
            ['Reports', <ReportFields key="r" settings={AGENT_DEFAULTS} id={fieldId} />],
            [
              'Balance corrections',
              <CorrectionFields key="x" settings={AGENT_DEFAULTS} id={fieldId} />,
            ],
          ] as const
        ).map(([title, body]) => (
          <details key={title} className="px-4">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">{title}</summary>
            <div className="pb-4">{body}</div>
          </details>
        ))}
      </div>

      <details className="text-sm">
        <summary className="text-muted-foreground min-h-10 cursor-pointer py-2">
          The agent already has a token
        </summary>
        <div className="space-y-1.5 pt-2">
          <Label htmlFor="agent-existing">Keep this token</Label>
          <Input
            id="agent-existing"
            name="existingToken"
            autoComplete="off"
            spellCheck={false}
            placeholder="Leave empty to make a new one"
          />
          <p className="text-muted-foreground text-xs">
            So the agent’s configuration does not need to change. Studio stores only a fingerprint.
          </p>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Creating…' : 'Create the agent'}
        </Button>
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      </div>
    </form>
  );
}
