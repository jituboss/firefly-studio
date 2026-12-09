import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SCOPES, SCOPE_INFO, type AgentSettings } from '@/lib/agent/scopes';

/** The fields both the "new agent" and the "agent settings" forms share. Plain inputs: usable from either. */
export function SettingsFields({
  settings,
  accounts,
  idPrefix = 'agent',
}: {
  settings: AgentSettings;
  accounts: string[];
  idPrefix?: string;
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">What may it do?</legend>
        <p className="text-muted-foreground text-xs">
          Give it only what it needs. A token that can only record cannot read your figures.
        </p>
        <div className="grid gap-2">
          {SCOPES.map((scope) => (
            <label
              key={scope}
              className="has-[:checked]:border-primary/50 has-[:checked]:bg-primary/5 flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm"
            >
              <input
                type="checkbox"
                name="scope"
                value={scope}
                defaultChecked={settings.scopes.includes(scope)}
                className="mt-1 size-4"
              />
              <span>
                <span className="font-medium">{SCOPE_INFO[scope].label}</span>
                <span className="text-muted-foreground block text-xs">
                  {SCOPE_INFO[scope].description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={id('account')}>Main account</Label>
          <Select
            id={id('account')}
            name="defaultAccount"
            defaultValue={settings.defaultAccount ?? ''}
            aria-describedby={id('account-hint')}
          >
            <option value="">None — the agent must say which account</option>
            {accounts.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </Select>
          <p id={id('account-hint')} className="text-muted-foreground text-xs">
            Used when an entry does not name one. Your Capture account mappings apply as well.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id('ceiling')}>Ask before booking more than</Label>
          <Input
            id={id('ceiling')}
            name="amountCeiling"
            inputMode="decimal"
            placeholder="No limit"
            defaultValue={settings.amountCeiling ?? ''}
            aria-describedby={id('ceiling-hint')}
          />
          <p id={id('ceiling-hint')} className="text-muted-foreground text-xs">
            A bigger entry waits for a second, confirming call from the agent.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id('window')}>It may change its own entries for (days)</Label>
          <Input
            id={id('window')}
            name="windowDays"
            type="number"
            inputMode="numeric"
            min={0}
            max={90}
            defaultValue={settings.windowDays}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id('tag')}>Tag on everything it books</Label>
          <Input id={id('tag')} name="sourceTag" maxLength={40} defaultValue={settings.sourceTag} />
        </div>
      </div>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="plainNotes"
          defaultChecked={settings.plainNotes}
          className="mt-0.5 size-4"
        />
        <span>
          Accept plain notes
          <span className="text-muted-foreground block text-xs">
            Lets it send casual text like “lunch 500 at Kimbap”. Off, text must look like a bank
            message; structured entries always work.
          </span>
        </span>
      </label>

      <details className="text-sm">
        <summary className="text-muted-foreground min-h-10 cursor-pointer py-2">Advanced</summary>
        <div className="space-y-1.5 pt-2 sm:max-w-xs">
          <Label htmlFor={id('rate')}>Requests per minute</Label>
          <Input
            id={id('rate')}
            name="perMinute"
            type="number"
            inputMode="numeric"
            min={1}
            max={600}
            defaultValue={settings.perMinute}
          />
        </div>
      </details>
    </div>
  );
}
