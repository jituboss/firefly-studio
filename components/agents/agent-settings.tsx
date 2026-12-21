'use client';

import * as React from 'react';
import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { FormMessage } from '@/components/auth/form-shell';
import {
  AlertFields,
  BookingFields,
  CardFields,
  CorrectionFields,
  PermissionFields,
  ReportFields,
} from '@/components/agents/settings-fields';
import { updateAgentAction, type AgentActionState } from '@/server/agent/actions';
import type { AgentSettings } from '@/lib/agent/scopes';
import type { LiabilityAccount } from '@/server/agent/liability-accounts';

const SECTIONS = [
  ['permissions', 'Permissions'],
  ['booking', 'Booking'],
  ['cards', 'Cards & loans'],
  ['alerts', 'Alerts'],
  ['reports', 'Reports'],
  ['corrections', 'Balance corrections'],
] as const;

interface Props {
  agent: { id: string; label: string; status: 'active' | 'paused'; settings: AgentSettings };
  accounts: string[];
  liabilities: LiabilityAccount[];
}

export function AgentSettingsForm({ agent, accounts, liabilities }: Props) {
  const [saved, save, saving] = useActionState<AgentActionState, FormData>(updateAgentAction, {});
  const [discards, setDiscards] = React.useState(0);
  // The fields are uncontrolled. A new key remounts them with what was saved (or, after
  // "Discard", with what is stored).
  const formKey = JSON.stringify([agent.label, agent.settings, discards]);

  return (
    <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-8">
      <nav aria-label="Settings sections" className="hidden lg:block">
        <ul className="sticky top-20 space-y-1 text-sm">
          {SECTIONS.map(([id, label]) => (
            <li key={id}>
              <a
                href={`#${id}`}
                className="text-muted-foreground hover:text-foreground hover:bg-accent/50 focus-visible:outline-ring flex min-h-9 items-center rounded-md px-3 focus-visible:outline-2"
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <Fields
        key={formKey}
        agent={agent}
        accounts={accounts}
        liabilities={liabilities}
        save={save}
        saving={saving}
        saved={saved}
        onDiscard={() => setDiscards((n) => n + 1)}
      />
    </div>
  );
}

/** Has anything in the form changed since it was mounted? */
function useDirty(form: React.RefObject<HTMLFormElement | null>): boolean {
  const [dirty, setDirty] = React.useState(false);
  React.useEffect(() => {
    const node = form.current;
    if (!node) return;
    const read = () =>
      JSON.stringify([...new FormData(node).entries()].map(([k, v]) => [k, String(v)]));
    const initial = read();
    const check = () => setDirty(read() !== initial);
    // Typing fires events; the chip and row editors change hidden inputs, which fire none.
    node.addEventListener('input', check);
    node.addEventListener('change', check);
    const observer = new MutationObserver(check);
    observer.observe(node, { subtree: true, attributes: true, attributeFilter: ['value'] });
    return () => {
      node.removeEventListener('input', check);
      node.removeEventListener('change', check);
      observer.disconnect();
    };
  }, [form]);
  return dirty;
}

function Fields({
  agent,
  accounts,
  liabilities,
  save,
  saving,
  saved,
  onDiscard,
}: Props & {
  save: (data: FormData) => void;
  saving: boolean;
  saved: AgentActionState;
  onDiscard: () => void;
}) {
  const form = React.useRef<HTMLFormElement>(null);
  const dirty = useDirty(form);
  const id = (name: string) => `edit-${name}`;
  const props = { settings: agent.settings, id };

  return (
    <form
      ref={form}
      // Submitted by hand: a form `action` resets the fields afterwards, which would throw away
      // the edits when the server refuses one of them.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        React.startTransition(() => save(data));
      }}
      className="min-w-0 space-y-5"
    >
      <input type="hidden" name="agentId" value={agent.id} />
      <input type="hidden" name="status" value={agent.status} />
      <Section id="permissions" title="Permissions">
        <div className="space-y-1.5 sm:max-w-sm">
          <Label htmlFor={id('label')}>Name</Label>
          <Input id={id('label')} name="label" defaultValue={agent.label} required maxLength={80} />
        </div>
        <PermissionFields {...props} />
      </Section>
      <Section id="booking" title="Booking">
        <BookingFields {...props} accounts={accounts} />
      </Section>
      <Section id="cards" title="Cards & loans">
        <CardFields {...props} liabilities={liabilities} />
      </Section>
      <Section id="alerts" title="Alerts">
        <AlertFields {...props} />
      </Section>
      <Section id="reports" title="Reports">
        <ReportFields {...props} />
      </Section>
      <Section id="corrections" title="Balance corrections">
        <CorrectionFields {...props} />
      </Section>

      <div aria-live="polite">
        {!dirty && saved.notice ? <FormMessage tone="notice">{saved.notice}</FormMessage> : null}
      </div>
      {dirty || saved.error ? (
        <div className="bg-card/95 rail:bottom-4 sticky bottom-20 z-20 flex flex-wrap items-center gap-3 rounded-2xl border p-3 shadow-lg backdrop-blur md:bottom-4">
          <p className="text-muted-foreground mr-auto text-sm">Unsaved changes</p>
          {saved.error ? <FormMessage tone="error">{saved.error}</FormMessage> : null}
          <Button type="button" variant="outline" onClick={onDiscard} disabled={saving}>
            Discard
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="bg-card scroll-mt-20 space-y-4 rounded-2xl border p-5"
    >
      <h3 id={`${id}-title`} className="font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}
