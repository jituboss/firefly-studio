'use client';

import * as React from 'react';
import { useActionState } from 'react';
import { FlaskConical, KeyRound, Pause, Play, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm';
import { Input, Label } from '@/components/ui/input';
import { FormMessage } from '@/components/auth/form-shell';
import { CopyField } from '@/components/capture/copy-button';
import { SettingsFields } from '@/components/agents/settings-fields';
import { ConnectionDetails } from '@/components/agents/connection-details';
import {
  deleteAgentAction,
  rotateAgentTokenAction,
  setAgentStatusAction,
  testAgentAction,
  updateAgentAction,
  type AgentActionState,
  type TestState,
} from '@/server/agent/actions';
import type { AgentSettings } from '@/lib/agent/scopes';
import { cn } from '@/lib/utils';

export function AgentSettingsPanel({
  agent,
  accounts,
  origin,
}: {
  agent: {
    id: string;
    label: string;
    status: 'active' | 'paused';
    tokenHint: string;
    settings: AgentSettings;
  };
  accounts: string[];
  origin: string;
}) {
  const [saved, save, saving] = useActionState<AgentActionState, FormData>(updateAgentAction, {});
  const [rotated, rotate, rotating] = useActionState<AgentActionState, FormData>(
    rotateAgentTokenAction,
    {},
  );
  const [tested, test, testing] = useActionState<TestState, FormData>(testAgentAction, {});
  const paused = agent.status === 'paused';
  // The fields are uncontrolled. React resets a form after its action, and a <select> or a checkbox does not take the new
  // `defaultValue` that arrives with the refreshed page, so the old value showed until a reload. A new key remounts the form
  // with what was saved.
  const formKey = JSON.stringify([agent.label, agent.settings]);

  return (
    <div className="space-y-8">
      <section
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-5',
          paused ? 'border-warning/40 bg-warning-muted/30' : 'bg-card',
        )}
      >
        <div>
          <h2 className="font-semibold">{paused ? 'Paused' : 'Active'}</h2>
          <p className="text-muted-foreground text-sm">
            {paused
              ? 'Every call is refused until you resume it. Nothing is lost.'
              : 'Pause it to stop every call at once, without revoking the token.'}
          </p>
        </div>
        <form action={setAgentStatusAction}>
          <input type="hidden" name="agentId" value={agent.id} />
          <input type="hidden" name="status" value={paused ? 'active' : 'paused'} />
          <Button type="submit" variant={paused ? 'default' : 'outline'}>
            {paused ? (
              <Play className="size-4" aria-hidden="true" />
            ) : (
              <Pause className="size-4" aria-hidden="true" />
            )}
            {paused ? 'Resume' : 'Pause'}
          </Button>
        </form>
      </section>

      <form key={formKey} action={save} className="bg-card space-y-6 rounded-2xl border p-6">
        <input type="hidden" name="agentId" value={agent.id} />
        <input type="hidden" name="status" value={agent.status} />
        <h2 className="font-semibold">Settings</h2>
        <div className="space-y-1.5 sm:max-w-sm">
          <Label htmlFor="settings-label">Name</Label>
          <Input
            id="settings-label"
            name="label"
            defaultValue={agent.label}
            required
            maxLength={80}
          />
        </div>
        <SettingsFields settings={agent.settings} accounts={accounts} idPrefix="edit" />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
          {saved.error ? <FormMessage tone="error">{saved.error}</FormMessage> : null}
          {saved.notice ? <FormMessage tone="notice">{saved.notice}</FormMessage> : null}
        </div>
      </form>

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
