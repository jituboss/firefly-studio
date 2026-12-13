'use client';

import * as React from 'react';
import { useActionState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormMessage } from '@/components/auth/form-shell';
import {
  addMappingAction,
  applyPresetAction,
  deleteMappingAction,
  exportProfileAction,
  importProfileAction,
  toggleMappingAction,
  type ActionState,
} from '@/server/ingest/actions';
import type { Mapping, MappingKind } from '@/lib/ingest/types';

/** Rows shown per section before "Show all". */
const PREVIEW = 6;

interface KindMeta {
  kind: MappingKind;
  title: string;
  blurb: string;
  patternLabel: string;
  patternHint: string;
}

const KINDS: KindMeta[] = [
  {
    kind: 'account_ref',
    title: 'Cards & accounts',
    blurb: 'Tell Capture which Firefly account a card or wallet in a message belongs to.',
    patternLabel: 'Last digits or a word',
    patternHint: '1234 or wallet',
  },
  {
    kind: 'payee_alias',
    title: 'Shop names',
    blurb:
      'Several spellings of a shop become the one name you want in Firefly, with its category.',
    patternLabel: 'How it appears in the text',
    patternHint: 'daraz|daraz bd',
  },
  {
    kind: 'category',
    title: 'Your categories',
    blurb:
      'The categories you actually keep. Tie one to a concept (food, groceries…) so merchants and keywords recognised by a pack land in it, and list other spellings it should answer to.',
    patternLabel: 'Category name',
    patternHint: 'Eating out',
  },
  {
    kind: 'keyword',
    title: 'Words in the description',
    blurb: 'When no payee settles the category, a word in the description can.',
    patternLabel: 'Description contains (pattern)',
    patternHint: 'car wash|tyre',
  },
  {
    kind: 'category_budget',
    title: 'Budgets',
    blurb:
      'Which budget a category’s spending counts against. Only budgets that exist in Firefly are used.',
    patternLabel: 'Category',
    patternHint: 'Groceries',
  },
  {
    kind: 'rule',
    title: 'When the message says…',
    blurb:
      'Change how a transaction is booked when the text matches — e.g. a transfer to your own savings.',
    patternLabel: 'Text contains (pattern)',
    patternHint: 'savings plan|standing order',
  },
  {
    kind: 'travel',
    title: 'Travel payees',
    blurb: 'Bookings with these payees get a tag with the payee’s name, so trips group together.',
    patternLabel: 'Payee',
    patternHint: 'Booking.com',
  },
  {
    kind: 'ignore',
    title: 'Ignore',
    blurb: 'Messages that match are not transactions and are never booked.',
    patternLabel: 'Text contains (pattern)',
    patternHint: 'your statement is ready',
  },
];

function describe(m: Mapping): string {
  const v = m.value as Record<string, unknown>;
  switch (m.kind) {
    case 'account_ref':
      return `→ ${String(v.account ?? '')}`;
    case 'payee_alias':
      return `→ ${String(v.name ?? '')}${v.category ? ` · ${String(v.category)}` : ''}${
        v.learned ? ' · learned from your edit' : ''
      }`;
    case 'category_budget':
      return `→ ${String(v.budget ?? '')}`;
    case 'category': {
      const aliases = Array.isArray(v.aliases) ? (v.aliases as string[]) : [];
      return [
        v.concept ? `stands for ${String(v.concept)}` : '',
        aliases.length ? `also “${aliases.join('”, “')}”` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    case 'keyword':
      return `→ ${String(v.category ?? '')}`;
    case 'rule': {
      const set = (v.set ?? {}) as Record<string, unknown>;
      return `→ ${Object.entries(set)
        .map(([k, x]) => `${k}: ${Array.isArray(x) ? x.join(', ') : String(x)}`)
        .join(' · ')}`;
    }
    case 'ignore':
      return v.note ? `— ${String(v.note)}` : '';
    default:
      return '';
  }
}

function ValueFields({
  kind,
  concepts,
}: {
  kind: MappingKind;
  concepts: { key: string; label: string }[];
}) {
  switch (kind) {
    case 'account_ref':
      return (
        <div className="space-y-1.5">
          <Label htmlFor="rm-account">Firefly account</Label>
          <Input id="rm-account" name="account" required maxLength={200} placeholder="Savings" />
        </div>
      );
    case 'payee_alias':
      return (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="rm-name">Name in Firefly</Label>
            <Input id="rm-name" name="name" required maxLength={200} placeholder="Daraz" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rm-category">Category (optional)</Label>
            <Input id="rm-category" name="category" maxLength={200} placeholder="Shopping" />
          </div>
        </>
      );
    case 'category':
      return (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="rm-concept">Stands for</Label>
            <Select id="rm-concept" name="concept" defaultValue="">
              <option value="">Nothing in particular</option>
              {concepts.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="rm-aliases">Also called (comma separated)</Label>
            <Input
              id="rm-aliases"
              name="aliases"
              maxLength={300}
              placeholder="dining, restaurants"
            />
          </div>
        </>
      );
    case 'keyword':
      return (
        <div className="space-y-1.5">
          <Label htmlFor="rm-kwcat">Category</Label>
          <Input id="rm-kwcat" name="category" required maxLength={200} />
        </div>
      );
    case 'category_budget':
      return (
        <div className="space-y-1.5">
          <Label htmlFor="rm-budget">Budget</Label>
          <Input
            id="rm-budget"
            name="budget"
            required
            maxLength={200}
            placeholder="Monthly essentials"
          />
        </div>
      );
    case 'rule':
      return (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="rm-type">Book as</Label>
            <Select id="rm-type" name="type" defaultValue="">
              <option value="">Leave as is</option>
              <option value="withdrawal">Withdrawal</option>
              <option value="deposit">Deposit</option>
              <option value="transfer">Transfer</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rm-dest">Destination account</Label>
            <Input id="rm-dest" name="destination" maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rm-source">Source account</Label>
            <Input id="rm-source" name="source" maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rm-cat">Category</Label>
            <Input id="rm-cat" name="category" maxLength={200} />
          </div>
        </>
      );
    case 'ignore':
      return (
        <div className="space-y-1.5">
          <Label htmlFor="rm-note">Note (optional)</Label>
          <Input id="rm-note" name="note" maxLength={200} />
        </div>
      );
    default:
      return null;
  }
}

function AddForm({
  meta,
  concepts,
}: {
  meta: KindMeta;
  concepts: { key: string; label: string }[];
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(addMappingAction, {});
  const ref = React.useRef<HTMLFormElement>(null);
  React.useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <form
      ref={ref}
      action={action}
      className="bg-muted/40 grid gap-3 rounded-xl p-4 sm:grid-cols-2"
    >
      <input type="hidden" name="kind" value={meta.kind} />
      <div className="space-y-1.5">
        <Label htmlFor={`pat-${meta.kind}`}>{meta.patternLabel}</Label>
        <Input
          id={`pat-${meta.kind}`}
          name="pattern"
          required
          maxLength={300}
          placeholder={meta.patternHint}
        />
      </div>
      <ValueFields kind={meta.kind} concepts={concepts} />
      {meta.kind === 'payee_alias' ? (
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="exact" className="size-4" /> Match the whole name only
        </label>
      ) : null}
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending}>
          <Plus className="size-4" aria-hidden="true" />
          {pending ? 'Adding…' : 'Add'}
        </Button>
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      </div>
    </form>
  );
}

function PresetRow({ preset }: { preset: { id: string; label: string; description: string } }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(applyPresetAction, {});
  return (
    <li className="flex flex-wrap items-start justify-between gap-3">
      <div className="max-w-prose">
        <p className="text-sm font-medium">{preset.label}</p>
        <p className="text-muted-foreground text-sm">{preset.description}</p>
        {state.notice ? <FormMessage tone="notice">{state.notice}</FormMessage> : null}
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      </div>
      <form action={action}>
        <input type="hidden" name="preset" value={preset.id} />
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          <Plus className="size-4" aria-hidden="true" />
          {pending ? 'Adding…' : 'Add these'}
        </Button>
      </form>
    </li>
  );
}

function Row({ m }: { m: Mapping }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p
          className={`truncate text-sm font-medium ${m.enabled ? '' : 'text-muted-foreground line-through'}`}
        >
          <code className="font-mono text-[13px]">{m.pattern}</code>
        </p>
        <p className="text-muted-foreground truncate text-xs">{describe(m)}</p>
      </div>
      <form action={toggleMappingAction}>
        <input type="hidden" name="id" value={m.id} />
        <input type="hidden" name="enabled" value={String(!m.enabled)} />
        <Button type="submit" variant="ghost" size="sm" className="min-h-10 sm:min-h-0">
          {m.enabled ? 'On' : 'Off'}
        </Button>
      </form>
      <form action={deleteMappingAction}>
        <input type="hidden" name="id" value={m.id} />
        <ConfirmButton
          message={`Delete the rule “${m.pattern}”? You can add it again, but it will not be remembered.`}
          title="Delete this rule?"
          variant="ghost"
          size="icon"
          className="size-10 sm:size-9"
          aria-label={`Delete ${m.pattern}`}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </ConfirmButton>
      </form>
    </li>
  );
}

export function RulesManager({
  mappings,
  presets,
  concepts,
}: {
  mappings: Mapping[];
  presets: { id: string; label: string; description: string }[];
  concepts: { key: string; label: string }[];
}) {
  const [adding, setAdding] = React.useState<MappingKind | null>(null);
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState<Set<MappingKind>>(new Set());
  const needle = query.trim().toLowerCase();
  const [imported, doImport, importing] = useActionState<ActionState, FormData>(
    importProfileAction,
    {},
  );

  async function download() {
    const json = await exportProfileAction();
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'capture-profile.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <p className="text-muted-foreground max-w-prose text-sm">
        Packs teach Capture how banks and shops word things; rules are how it learns <em>your</em>{' '}
        cards, your shops and your habits — and your rules always win. Nothing here is shared: it is
        yours alone, and you can export it all as one file.
      </p>

      {mappings.length > 12 ? (
        <div className="space-y-1.5">
          <Label htmlFor="rules-search" className="sr-only">
            Search your rules
          </Label>
          <Input
            id="rules-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${mappings.length} rules…`}
            className="h-11 sm:h-9"
          />
        </div>
      ) : null}

      {presets.length > 0 ? (
        <section className="bg-card space-y-3 rounded-2xl border p-5">
          <h2 className="font-semibold">Start from a preset</h2>
          <ul className="space-y-3">
            {presets.map((preset) => (
              <PresetRow key={preset.id} preset={preset} />
            ))}
          </ul>
        </section>
      ) : null}

      {KINDS.map((meta) => {
        const all = mappings.filter((m) => m.kind === meta.kind);
        const rows = needle
          ? all.filter((m) => `${m.pattern} ${describe(m)}`.toLowerCase().includes(needle))
          : all;
        // A full profile has hundreds of rows. Show a few, and everything on request or when searching.
        const expanded = needle !== '' || open.has(meta.kind) || rows.length <= PREVIEW;
        const shown = expanded ? rows : rows.slice(0, PREVIEW);
        if (needle && rows.length === 0 && adding !== meta.kind) return null;
        return (
          <section key={meta.kind} className="bg-card space-y-3 rounded-2xl border p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 font-semibold">
                  {meta.title}{' '}
                  <Badge variant="secondary">
                    {needle ? `${rows.length} of ${all.length}` : all.length}
                  </Badge>
                </h2>
                <p className="text-muted-foreground mt-0.5 max-w-prose text-sm">{meta.blurb}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-expanded={adding === meta.kind}
                onClick={() => setAdding(adding === meta.kind ? null : meta.kind)}
              >
                <Plus className="size-4" aria-hidden="true" />
                Add
              </Button>
            </div>
            {adding === meta.kind ? <AddForm meta={meta} concepts={concepts} /> : null}
            {shown.length > 0 ? (
              <ul className="divide-y">
                {shown.map((m) => (
                  <Row key={m.id} m={m} />
                ))}
              </ul>
            ) : null}
            {!expanded ? (
              <Button
                variant="ghost"
                size="sm"
                className="min-h-10 w-full"
                aria-expanded={false}
                onClick={() => setOpen(new Set([...open, meta.kind]))}
              >
                Show all {rows.length}
              </Button>
            ) : open.has(meta.kind) && !needle && rows.length > PREVIEW ? (
              <Button
                variant="ghost"
                size="sm"
                className="min-h-10 w-full"
                aria-expanded
                onClick={() => {
                  const next = new Set(open);
                  next.delete(meta.kind);
                  setOpen(next);
                }}
              >
                Show fewer
              </Button>
            ) : null}
          </section>
        );
      })}

      <section className="bg-card space-y-3 rounded-2xl border p-5">
        <h2 className="font-semibold">Move your rules</h2>
        <p className="text-muted-foreground text-sm">
          Export everything above to a file, or import a profile someone shared. Existing rules are
          never overwritten.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Button variant="outline" size="sm" onClick={download}>
            <Download className="size-4" aria-hidden="true" />
            Export
          </Button>
          <form action={doImport} className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="profile">Profile file</Label>
              <Input
                id="profile"
                name="profile"
                type="file"
                accept="application/json,.json"
                required
              />
            </div>
            <Button type="submit" variant="outline" size="sm" disabled={importing}>
              <Upload className="size-4" aria-hidden="true" />
              {importing ? 'Importing…' : 'Import'}
            </Button>
          </form>
        </div>
        {imported.error ? <FormMessage tone="error">{imported.error}</FormMessage> : null}
        {imported.notice ? <FormMessage tone="notice">{imported.notice}</FormMessage> : null}
      </section>
    </div>
  );
}
