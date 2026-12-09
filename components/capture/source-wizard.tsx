'use client';

import * as React from 'react';
import Link from 'next/link';
import { useActionState } from 'react';
import {
  ArrowRight,
  Check,
  FileJson,
  KeyRound,
  Layers,
  ShieldCheck,
  Send,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormMessage } from '@/components/auth/form-shell';
import { SetupGuide } from '@/components/capture/setup-guide';
import { LiveStatus } from '@/components/capture/live-status';
import { PackPicker, type PackInfo } from '@/components/capture/pack-picker';
import { parseProfile } from '@/lib/ingest/profile';
import {
  createSourceAction,
  testSourceAction,
  type ActionState,
  type CreateSourceState,
} from '@/server/ingest/actions';
import { cn } from '@/lib/utils';

function Stepper({ step }: { step: 1 | 2 }) {
  const items = ['Name it', 'Connect your phone'];
  return (
    <ol className="flex items-center gap-3" aria-label="Progress">
      {items.map((label, i) => {
        const n = i + 1;
        const done = step > n;
        const current = step === n;
        return (
          <li
            key={label}
            className="flex items-center gap-3"
            aria-current={current ? 'step' : undefined}
          >
            <span
              className={cn(
                'flex size-7 items-center justify-center rounded-full text-xs font-semibold',
                done || current
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {done ? <Check className="size-4" aria-hidden="true" /> : n}
            </span>
            <span className={cn('text-sm', current ? 'font-medium' : 'text-muted-foreground')}>
              {label}
            </span>
            {i < items.length - 1 ? (
              <span className="bg-border h-px w-8" aria-hidden="true" />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

type StartFrom = 'fresh' | 'file' | string;

export function SourceWizard({
  connections,
  accounts,
  origin,
  packs,
  presets,
}: {
  connections: { id: string; label: string; isDefault: boolean }[];
  accounts: string[];
  origin: string;
  packs: PackInfo[];
  presets: { id: string; label: string; description: string }[];
}) {
  const [state, action, pending] = useActionState<CreateSourceState, FormData>(
    createSourceAction,
    {},
  );
  const [test, runTest, testing] = useActionState<ActionState, FormData>(testSourceAction, {});
  const created = state.created;
  const [startFrom, setStartFrom] = React.useState<StartFrom>('fresh');
  const [defaultAccount, setDefaultAccount] = React.useState('');
  const [tag, setTag] = React.useState('sms');
  const [unknownPayee, setUnknownPayee] = React.useState<'review' | 'create'>('review');
  const [selectedPacks, setSelectedPacks] = React.useState<string[]>(['global']);
  const [loaded, setLoaded] = React.useState<{ tone: 'error' | 'notice'; text: string } | null>(
    null,
  );
  const [haveToken, setHaveToken] = React.useState(false);

  /** Read the file in the browser and prefill the form, so nothing it sets is a surprise. */
  async function onProfileFile(file: File | undefined) {
    if (!file) return setLoaded(null);
    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      return setLoaded({ tone: 'error', text: 'That file is not valid JSON.' });
    }
    const read = parseProfile(json);
    if (!read.ok) return setLoaded({ tone: 'error', text: read.error });
    const { profile } = read;
    const notes: string[] = [`${profile.mappings.length} rules`];
    if (profile.packs) {
      setSelectedPacks(profile.packs.filter((id) => packs.some((p) => p.id === id)));
      notes.push(`${profile.packs.length} pack${profile.packs.length === 1 ? '' : 's'}`);
    }
    if (profile.policy?.sourceTag !== undefined) setTag(profile.policy.sourceTag ?? '');
    if (profile.policy?.unknownPayee) setUnknownPayee(profile.policy.unknownPayee);
    const wanted = profile.policy?.defaultAccount;
    if (wanted) {
      if (accounts.includes(wanted)) setDefaultAccount(wanted);
      else
        notes.push(
          `main account “${wanted}” is not in this Firefly yet — create it, then pick it here`,
        );
    }
    setLoaded({
      tone: 'notice',
      text: `Loaded ${notes.join(', ')}${read.invalid ? ` (${read.invalid} unreadable rows ignored)` : ''}.`,
    });
  }

  const endpoint = `${origin.replace(/\/$/, '')}/api/capture/sms`;

  if (created) {
    return (
      <div className="space-y-6">
        <Stepper step={2} />
        <section className="bg-card space-y-5 rounded-2xl border p-6">
          <div className="flex items-start gap-3">
            <span className="bg-income-muted text-income flex size-9 shrink-0 items-center justify-center rounded-full">
              <KeyRound className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-semibold">“{created.label}” is ready</h2>
              <p className="text-muted-foreground text-sm">
                Copy the token now — for your security it is shown only once and stored only as a
                hash.
              </p>
            </div>
          </div>
          {state.notice ? <FormMessage tone="notice">{state.notice}</FormMessage> : null}
          <SetupGuide endpoint={endpoint} token={created.token} />
        </section>

        <section className="space-y-3">
          <LiveStatus sourceId={created.id} initialLastReceivedAt={null} />
          <form action={runTest} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="token" value={created.token} />
            <Button type="submit" variant="outline" size="sm" disabled={testing}>
              <Send className="size-3.5" aria-hidden="true" />
              {testing ? 'Sending…' : 'Send a test'}
            </Button>
            <span className="text-muted-foreground text-xs">
              Goes through the real address with your token. Reads the message fully, books nothing.
            </span>
          </form>
          {test.error ? <FormMessage tone="error">{test.error}</FormMessage> : null}
          {test.notice ? <FormMessage tone="notice">{test.notice}</FormMessage> : null}
        </section>

        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/capture">
              Go to the inbox
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/capture/sources/${created.id}`}>Source settings</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Stepper step={1} />
      <form action={action} className="bg-card space-y-6 rounded-2xl border p-6">
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Start from</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              {
                id: 'fresh',
                icon: Layers,
                title: 'A blank slate',
                body: 'Teach it as you go. Anything unfamiliar waits in your inbox.',
              },
              ...presets.map((p) => ({
                id: p.id,
                icon: Sparkles,
                title: p.label,
                body: p.description,
              })),
              {
                id: 'file',
                icon: FileJson,
                title: 'My own profile',
                body: 'Import a profile you exported before — rules, packs and settings in one file.',
              },
            ].map((option) => {
              const Icon = option.icon;
              const on = startFrom === option.id;
              return (
                <label
                  key={option.id}
                  className={cn(
                    'flex cursor-pointer flex-col gap-1.5 rounded-xl border p-4 transition-colors',
                    on ? 'border-primary bg-primary/5' : 'hover:border-primary/40',
                  )}
                >
                  <input
                    type="radio"
                    name="startFrom"
                    value={option.id}
                    checked={on}
                    onChange={() => setStartFrom(option.id)}
                    className="sr-only"
                  />
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <Icon className="text-primary size-4" aria-hidden="true" />
                    {option.title}
                    {on ? (
                      <Check className="text-primary ml-auto size-4" aria-hidden="true" />
                    ) : null}
                  </span>
                  <span className="text-muted-foreground text-xs">{option.body}</span>
                </label>
              );
            })}
          </div>
          {startFrom !== 'fresh' && startFrom !== 'file' ? (
            <input type="hidden" name="preset" value={startFrom} />
          ) : null}
          {startFrom === 'file' ? (
            <div className="space-y-1.5">
              <Label htmlFor="profile">Profile file (.json)</Label>
              <Input
                id="profile"
                name="profile"
                type="file"
                accept="application/json,.json"
                onChange={(e) => void onProfileFile(e.target.files?.[0])}
              />
              {loaded ? <FormMessage tone={loaded.tone}>{loaded.text}</FormMessage> : null}
            </div>
          ) : null}
        </fieldset>

        <PackPicker packs={packs} selected={selectedPacks} onChange={setSelectedPacks} />

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="label">What is this source?</Label>
            <Input id="label" name="label" defaultValue="My iPhone" maxLength={80} required />
            <p className="text-muted-foreground text-xs">
              A name you will recognise — a phone, a person, a bank.
            </p>
          </div>
          {connections.length > 1 ? (
            <div className="space-y-1.5">
              <Label htmlFor="connectionId">Book into</Label>
              <Select
                id="connectionId"
                name="connectionId"
                defaultValue={connections.find((c) => c.isDefault)?.id}
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <input type="hidden" name="connectionId" value={connections[0]?.id ?? ''} />
          )}
          <div className="space-y-1.5">
            <Label htmlFor="defaultAccount">Main account</Label>
            <Select
              id="defaultAccount"
              name="defaultAccount"
              value={defaultAccount}
              onChange={(e) => setDefaultAccount(e.target.value)}
            >
              <option value="">None — ask me when it is unclear</option>
              {accounts.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
            <p className="text-muted-foreground text-xs">
              Used when a message does not say which of your accounts it is about. Those are flagged
              for review.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sourceTag">Tag every transaction with</Label>
            <Input
              id="sourceTag"
              name="sourceTag"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              maxLength={40}
            />
            <p className="text-muted-foreground text-xs">
              Makes captured transactions easy to find. Leave empty for none.
            </p>
          </div>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">
            When a message names a shop you have never paid before
          </legend>
          <label className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors">
            <input
              type="radio"
              name="unknownPayee"
              value="review"
              checked={unknownPayee === 'review'}
              onChange={() => setUnknownPayee('review')}
              className="mt-1"
            />
            <span className="space-y-0.5">
              <span className="flex items-center gap-2 text-sm font-medium">
                Send it to review
                <span className="bg-income-muted text-income rounded-full px-2 py-0.5 text-[11px] font-semibold">
                  Recommended
                </span>
              </span>
              <span className="text-muted-foreground block text-sm">
                Booked to a “Fallback” payee and tagged{' '}
                <code className="font-mono text-xs">needs-review</code>, with the shop’s name kept
                in the description. You turn it into a proper payee in one click. Nothing is ever
                created from message text.
              </span>
            </span>
          </label>
          <label className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors">
            <input
              type="radio"
              name="unknownPayee"
              value="create"
              checked={unknownPayee === 'create'}
              onChange={() => setUnknownPayee('create')}
              className="mt-1"
            />
            <span className="space-y-0.5">
              <span className="text-sm font-medium">Create the payee</span>
              <span className="text-muted-foreground block text-sm">
                Firefly makes a new payee named exactly as the shop wrote it. Quicker, messier
                ledger.
              </span>
            </span>
          </label>
        </fieldset>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={haveToken}
              onChange={(e) => setHaveToken(e.target.checked)}
              className="size-4"
            />
            My phone already sends to a webhook and I want to keep its token
          </label>
          {haveToken ? (
            <div className="space-y-1.5">
              <Label htmlFor="existingToken">Existing token</Label>
              <Input
                id="existingToken"
                name="existingToken"
                type="password"
                autoComplete="off"
                maxLength={200}
                placeholder="The bearer token already in your phone’s Shortcut"
              />
              <p className="text-muted-foreground text-xs">
                Stored only as a hash. If the address is unchanged your phone needs no changes;
                otherwise point its Shortcut at the new address and leave the token alone.
              </p>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Messages are stored encrypted and the raw text is deleted after 90 days.
          </p>
          <Button type="submit" disabled={pending || connections.length === 0}>
            {pending ? 'Creating…' : 'Create and continue'}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      </form>
    </div>
  );
}
