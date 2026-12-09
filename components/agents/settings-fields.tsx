import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ComboField } from '@/components/agents/combo-field';
import { SCOPES, SCOPE_INFO, formatLiabilities, type AgentSettings } from '@/lib/agent/scopes';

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
        <summary className="text-muted-foreground min-h-10 cursor-pointer py-2">
          Daily money check (alerts)
        </summary>
        <div className="space-y-4 pt-2">
          <p className="text-muted-foreground text-xs">
            What the agent’s <span className="font-medium">alerts</span> call reports. The agent
            schedules and delivers it; Studio decides what needs attention, using these numbers.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ['billsDays', 'Bills due within (days)', settings.billsDays, 0, 60],
                ['cardDays', 'Card payments due within (days)', settings.cardDays, 0, 60],
                [
                  'budgetSpentPercent',
                  'Budget at risk from (% spent)',
                  settings.budgetSpentPercent,
                  1,
                  100,
                ],
                [
                  'budgetAheadPoints',
                  '…and ahead of the month by (points)',
                  settings.budgetAheadPoints,
                  0,
                  100,
                ],
                [
                  'unusualMultiple',
                  'Unusual spend from (× the payee’s usual)',
                  settings.unusualMultiple,
                  1,
                  100,
                ],
              ] as const
            ).map(([name, label, value, min, max]) => (
              <div key={name} className="space-y-1.5">
                <Label htmlFor={id(name)}>{label}</Label>
                <Input
                  id={id(name)}
                  name={name}
                  type="number"
                  inputMode="numeric"
                  min={min}
                  max={max}
                  defaultValue={value}
                />
              </div>
            ))}
            <div className="space-y-1.5">
              <Label htmlFor={id('unusualFloor')}>…and at least</Label>
              <Input
                id={id('unusualFloor')}
                name="unusualFloor"
                inputMode="decimal"
                defaultValue={settings.unusualFloor}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={id('bigAmount')}>Any single spend of</Label>
              <Input
                id={id('bigAmount')}
                name="bigAmount"
                inputMode="decimal"
                defaultValue={settings.bigAmount}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={id('liabilities')}>Cards and loans</Label>
            <textarea
              id={id('liabilities')}
              name="liabilities"
              rows={4}
              defaultValue={formatLiabilities(settings.liabilities)}
              placeholder={'Gold Card: card, limit 500000, due 15\nHome: mortgage'}
              aria-describedby={id('liabilities-hint')}
              className="border-input bg-background focus-visible:ring-ring w-full rounded-xl border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none"
            />
            <p id={id('liabilities-hint')} className="text-muted-foreground text-xs">
              One account per line, as it is named in Firefly: what it is (card, loan, mortgage or
              other), a credit limit and the day of the month its payment is due. Without this,
              Studio guesses from Firefly’s type and the word “card” in the name. Payments to a card
              are not counted as spending.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={id('paymentCategories')}>Categories that are not spending</Label>
            <textarea
              id={id('paymentCategories')}
              name="paymentCategories"
              rows={2}
              defaultValue={settings.paymentCategories.join('\n')}
              placeholder={'Credit Card Payment'}
              aria-describedby={id('paymentCategories-hint')}
              className="border-input bg-background focus-visible:ring-ring w-full rounded-xl border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none"
            />
            <p id={id('paymentCategories-hint')} className="text-muted-foreground text-xs">
              One category per line. Withdrawals filed under it are left out of spending reports, as
              payments to a card already are.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={id('ignoredPayees')}>Never report as a recurring charge</Label>
            <textarea
              id={id('ignoredPayees')}
              name="ignoredPayees"
              rows={2}
              defaultValue={settings.ignoredPayees.join('\n')}
              placeholder={'Contractor Name'}
              aria-describedby={id('ignoredPayees-hint')}
              className="border-input bg-background focus-visible:ring-ring w-full rounded-xl border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none"
            />
            <p id={id('ignoredPayees-hint')} className="text-muted-foreground text-xs">
              One payee per line.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={id('unusualExcludePayees')}>Never report as unusual spending</Label>
            <textarea
              id={id('unusualExcludePayees')}
              name="unusualExcludePayees"
              rows={2}
              defaultValue={settings.unusualExcludePayees.join('\n')}
              placeholder={'Fallback'}
              aria-describedby={id('unusualExcludePayees-hint')}
              className="border-input bg-background focus-visible:ring-ring w-full rounded-xl border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none"
            />
            <p id={id('unusualExcludePayees-hint')} className="text-muted-foreground text-xs">
              One payee per line, for catch-all accounts that hold unrelated spending.
            </p>
          </div>
        </div>
      </details>

      <details className="text-sm">
        <summary className="text-muted-foreground min-h-10 cursor-pointer py-2">
          Balance corrections
        </summary>
        <div className="space-y-4 pt-2">
          <p className="text-muted-foreground text-xs">
            How <span className="font-medium">adjust</span> books the gap when a statement and
            Firefly disagree. Always two steps: the agent drafts, then confirms. Studio never
            creates accounts.
          </p>
          <div className="space-y-1.5 sm:max-w-xs">
            <Label htmlFor={id('adjustMode')}>Book corrections as</Label>
            <select
              id={id('adjustMode')}
              name="adjustMode"
              defaultValue={settings.adjustMode}
              className="border-input bg-background focus-visible:ring-ring h-10 w-full rounded-xl border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            >
              <option value="reconcile">Firefly reconciliation (asset accounts)</option>
              <option value="plug">Deposit / withdrawal against my own accounts</option>
            </select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={id('adjustUpSource')}>Balance goes up: deposit from</Label>
              <ComboField
                id={id('adjustUpSource')}
                name="adjustUpSource"
                endpoint="accounts"
                types="Revenue account"
                placeholder="A revenue account"
                label="Balance goes up: deposit from"
                defaultValue={settings.adjustUpSource ?? ''}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={id('adjustDownDestination')}>Balance goes down: withdraw to</Label>
              <ComboField
                id={id('adjustDownDestination')}
                name="adjustDownDestination"
                endpoint="accounts"
                types="Expense account"
                placeholder="An expense account"
                label="Balance goes down: withdraw to"
                defaultValue={settings.adjustDownDestination ?? ''}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={id('adjustCategory')}>Category</Label>
              <ComboField
                id={id('adjustCategory')}
                name="adjustCategory"
                endpoint="categories"
                placeholder="Category"
                label="Category"
                defaultValue={settings.adjustCategory}
              />
            </div>
          </div>
          <p className="text-muted-foreground text-xs">
            Both accounts must already exist in Firefly. Corrections never get a budget. For a card
            or loan, the agent states what is owed and Studio picks the direction.
          </p>
        </div>
      </details>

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
