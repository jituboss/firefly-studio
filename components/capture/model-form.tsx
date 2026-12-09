'use client';

import * as React from 'react';
import { useActionState } from 'react';
import { Check, Cpu, FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { FormMessage } from '@/components/auth/form-shell';
import {
  removeAiAction,
  saveAiAction,
  testAiAction,
  type ActionState,
  type TestAiState,
} from '@/server/ingest/actions';
import { cn } from '@/lib/utils';

type Provider = 'ollama' | 'openai' | 'anthropic';

export interface ProviderCard {
  id: Provider;
  label: string;
  blurb: string;
  defaultModel: string;
  defaultBaseUrl: string | null;
  needsKey: boolean;
  local: boolean;
}

export interface ModelFormProps {
  providers: ProviderCard[];
  saved: {
    provider: Provider;
    model: string;
    baseUrl: string | null;
    keyHint: string | null;
    sendBalance: boolean;
    enabled: boolean;
    dailyLimit: number;
  } | null;
  instance: { provider: Provider; model: string } | null;
  callsToday: number;
}

export function ModelForm({ providers, saved, instance, callsToday }: ModelFormProps) {
  const [provider, setProvider] = React.useState<Provider | null>(saved?.provider ?? null);
  const card = providers.find((p) => p.id === provider) ?? null;
  const [model, setModel] = React.useState(saved?.model ?? '');
  const [baseUrl, setBaseUrl] = React.useState(saved?.baseUrl ?? '');
  const [state, save, saving] = useActionState<ActionState, FormData>(saveAiAction, {});
  const [tested, test, testing] = useActionState<TestAiState, FormData>(testAiAction, {});
  const [removed, remove, removing] = useActionState<ActionState, FormData>(removeAiAction, {});
  const formRef = React.useRef<HTMLFormElement>(null);

  function choose(id: Provider) {
    const c = providers.find((p) => p.id === id)!;
    setProvider(id);
    if (!saved || saved.provider !== id) {
      setModel(c.defaultModel);
      setBaseUrl(c.defaultBaseUrl ?? '');
    } else {
      setModel(saved.model);
      setBaseUrl(saved.baseUrl ?? '');
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-card space-y-2 rounded-2xl border p-5">
        <h2 className="font-semibold">Templates first, a model only when needed</h2>
        <p className="text-muted-foreground max-w-prose text-sm">
          Most bank texts are read by built-in templates — fast, free and private. A model is only
          asked when no template fits, and it is entirely optional. Without one, those messages wait
          in your inbox for you.
        </p>
        {instance ? (
          <p className="text-sm">
            <span className="text-income font-medium">This server provides a model</span> (
            {instance.provider} · {instance.model}). It is used unless you set your own below.
          </p>
        ) : null}
        <p className="text-muted-foreground text-xs">
          Messages read by a model in the last 24 hours: {callsToday}
        </p>
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-medium">Provider</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {providers.map((p) => {
            const active = provider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={active}
                onClick={() => choose(p.id)}
                className={cn(
                  'bg-card focus-visible:outline-ring space-y-1.5 rounded-2xl border p-4 text-left transition-colors focus-visible:outline-2',
                  active ? 'border-primary ring-primary/30 ring-2' : 'hover:border-primary/40',
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <Cpu className="text-primary size-4" aria-hidden="true" />
                  {p.label}
                  {active ? (
                    <Check className="text-primary ml-auto size-4" aria-hidden="true" />
                  ) : null}
                </span>
                <span className="text-muted-foreground block text-xs">{p.blurb}</span>
                <span className="text-muted-foreground block text-[11px]">
                  {p.local ? 'Stays on your network' : 'Sends the message text to the provider'}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {card ? (
        <form ref={formRef} action={save} className="bg-card space-y-5 rounded-2xl border p-6">
          <input type="hidden" name="provider" value={card.id} />
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ai-model">Model</Label>
              <Input
                id="ai-model"
                name="model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                required
                maxLength={120}
              />
            </div>
            {card.id !== 'anthropic' ? (
              <div className="space-y-1.5">
                <Label htmlFor="ai-base">Server address</Label>
                <Input
                  id="ai-base"
                  name="baseUrl"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  inputMode="url"
                  maxLength={300}
                />
              </div>
            ) : null}
            {card.needsKey ? (
              <div className="space-y-1.5">
                <Label htmlFor="ai-key">API key</Label>
                <Input
                  id="ai-key"
                  name="apiKey"
                  type="password"
                  autoComplete="off"
                  placeholder={
                    saved?.keyHint && saved.provider === card.id
                      ? `Saved (${saved.keyHint}) — leave blank to keep`
                      : ''
                  }
                />
                <p className="text-muted-foreground text-xs">
                  Encrypted at rest; never shown again.
                </p>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="ai-limit">Daily limit</Label>
              <Input
                id="ai-limit"
                name="dailyLimit"
                type="number"
                min={1}
                max={5000}
                defaultValue={saved?.dailyLimit ?? 200}
              />
              <p className="text-muted-foreground text-xs">Messages a model may read per day.</p>
            </div>
          </div>
          <div className="space-y-2 text-sm">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                name="enabled"
                defaultChecked={saved?.enabled ?? true}
                className="mt-0.5 size-4"
              />
              <span>Use this model when no template fits</span>
            </label>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                name="sendBalance"
                defaultChecked={saved?.sendBalance ?? false}
                className="mt-0.5 size-4"
              />
              <span>
                Include balances in what the model sees
                <span className="text-muted-foreground block text-xs">
                  Off by default. Long digit runs (card and account numbers) are always cut to their
                  last four.
                </span>
              </span>
            </label>
            {card.needsKey && saved?.keyHint && saved.provider === card.id ? (
              <label className="flex items-start gap-2">
                <input type="checkbox" name="clearKey" className="mt-0.5 size-4" />
                <span>Remove the stored key</span>
              </label>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
            <Button type="submit" variant="outline" formAction={test} disabled={testing}>
              <FlaskConical className="size-4" aria-hidden="true" />
              {testing ? 'Testing…' : 'Test connection'}
            </Button>
          </div>
          {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
          {state.notice ? <FormMessage tone="notice">{state.notice}</FormMessage> : null}
          {tested.error ? <FormMessage tone="error">{tested.error}</FormMessage> : null}
          {tested.ok ? (
            <FormMessage tone="notice">
              {`${tested.notice ?? ''} ${tested.sample ?? ''}`.trim()}
            </FormMessage>
          ) : null}
        </form>
      ) : (
        <p className="text-muted-foreground text-sm">
          Choose a provider to set one up — or leave this empty to use templates only.
        </p>
      )}

      {saved ? (
        <form action={remove}>
          <Button type="submit" variant="ghost" size="sm" disabled={removing}>
            Stop using a model and forget its settings
          </Button>
          {removed.notice ? <FormMessage tone="notice">{removed.notice}</FormMessage> : null}
        </form>
      ) : null}
    </div>
  );
}
