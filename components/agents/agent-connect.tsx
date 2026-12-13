'use client';

import * as React from 'react';
import { useActionState } from 'react';
import { FlaskConical, KeyRound, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm';
import { FormMessage } from '@/components/auth/form-shell';
import { CopyField } from '@/components/capture/copy-button';
import { ConnectionDetails } from '@/components/agents/connection-details';
import {
  deleteAgentAction,
  rotateAgentTokenAction,
  testAgentAction,
  type AgentActionState,
  type TestState,
} from '@/server/agent/actions';
import { cn } from '@/lib/utils';

/** The "Connect" tab: how to reach Studio, the token, a test, and revoking. */
export function AgentConnect({
  agent,
  origin,
}: {
  agent: { id: string; tokenHint: string };
  origin: string;
}) {
  const [rotated, rotate, rotating] = useActionState<AgentActionState, FormData>(
    rotateAgentTokenAction,
    {},
  );
  const [tested, test, testing] = useActionState<TestState, FormData>(testAgentAction, {});

  return (
    <div className="space-y-6">
      <section className="bg-card space-y-4 rounded-2xl border p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Connect it</h2>
            <p className="text-muted-foreground text-sm">
              Token <code className="font-mono text-xs">{agent.tokenHint}</code>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <form action={test}>
              <input type="hidden" name="agentId" value={agent.id} />
              <Button type="submit" variant="outline" disabled={testing}>
                <FlaskConical className="size-4" aria-hidden="true" />
                {testing ? 'Testing…' : 'Send a test'}
              </Button>
            </form>
            <form action={rotate}>
              <input type="hidden" name="agentId" value={agent.id} />
              <ConfirmButton
                variant="outline"
                confirmLabel="Make a new token"
                title="Replace this token?"
                message="The current token stops working immediately. Whatever uses it must be given the new one."
                pendingLabel="Working…"
                disabled={rotating}
              >
                <KeyRound className="size-3.5" aria-hidden="true" />
                New token
              </ConfirmButton>
            </form>
          </div>
        </div>
        {tested.error ? <FormMessage tone="error">{tested.error}</FormMessage> : null}
        {tested.results ? (
          <ul className="space-y-2" aria-label="Test results">
            {tested.results.map((r) => (
              <li
                key={r.label}
                className={cn(
                  'rounded-lg border p-3 text-sm',
                  r.ok
                    ? 'border-income/30 bg-income-muted/30'
                    : 'border-expense/30 bg-expense-muted/30',
                )}
              >
                <span className="font-medium">{r.label}: </span>
                {r.message}
              </li>
            ))}
          </ul>
        ) : null}
        {rotated.error ? <FormMessage tone="error">{rotated.error}</FormMessage> : null}
        {rotated.token ? (
          <div className="space-y-2">
            <FormMessage tone="notice">{rotated.notice ?? 'New token created.'}</FormMessage>
            <CopyField label="New token (shown once)" value={rotated.token} secret />
          </div>
        ) : null}
        <ConnectionDetails origin={origin} token={rotated.token ?? null} />
      </section>

      <section className="border-expense/30 bg-expense-muted/20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-6">
        <div>
          <h2 className="font-semibold">Revoke this agent</h2>
          <p className="text-muted-foreground text-sm">
            Its token stops working at once and its call history is removed. Transactions it booked
            stay in Firefly.
          </p>
        </div>
        <form action={deleteAgentAction}>
          <input type="hidden" name="agentId" value={agent.id} />
          <ConfirmButton
            confirmLabel="Revoke"
            title="Revoke this agent?"
            message="Its token stops working immediately and its call history is removed. Booked transactions stay in Firefly."
            pendingLabel="Revoking…"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            Revoke
          </ConfirmButton>
        </form>
      </section>
    </div>
  );
}
