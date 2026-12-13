'use client';

import * as React from 'react';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ComboField } from '@/components/agents/combo-field';
import { LiabilityEditor } from '@/components/agents/liability-editor';
import { NameList } from '@/components/agents/name-list';
import { SCOPES, SCOPE_INFO, type AgentSettings } from '@/lib/agent/scopes';
import type { LiabilityAccount } from '@/server/agent/liability-accounts';

/**
 * The settings, one section per component, shared by the "new agent" and the "agent settings"
 * forms. Every section must stay mounted: a save reads all of them.
 */
export interface SectionProps {
  settings: AgentSettings;
  id: (name: string) => string;
}

export function PermissionFields({ settings }: SectionProps) {
  return (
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
  );
}

export function BookingFields({ settings, id, accounts }: SectionProps & { accounts: string[] }) {
  return (
    <div className="space-y-5">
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

      <div className="space-y-1.5 sm:max-w-xs">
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
    </div>
  );
}

export function CardFields({
  settings,
  id,
  liabilities,
}: SectionProps & { liabilities: LiabilityAccount[] }) {
  return (
    <div className="space-y-3">
      <p className="text-muted-foreground text-xs">
        What each account is, its credit limit and the day its payment is due. Payments to a card
        are not counted as spending, and a card with a due day can raise an alert. “Auto” is
        Studio’s guess from Firefly’s type and the account’s name.
      </p>
      <LiabilityEditor
        accounts={liabilities}
        profiles={settings.liabilities}
        idPrefix={id('cards')}
      />
    </div>
  );
}

export function AlertFields({ settings, id }: SectionProps) {
  return (
    <div className="space-y-4">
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
      <NameList
        name="unusualExcludePayees"
        id={id('unusualExcludePayees')}
        label="Never report as unusual spending"
        hint="For catch-all accounts that hold unrelated spending."
        endpoint="accounts"
        types="Expense account"
        defaultValue={settings.unusualExcludePayees}
      />
    </div>
  );
}

export function ReportFields({ settings, id }: SectionProps) {
  return (
    <div className="space-y-5">
      <NameList
        name="paymentCategories"
        id={id('paymentCategories')}
        label="Categories that are not spending"
        hint="Withdrawals filed under these are left out of spending reports, as card payments are."
        endpoint="categories"
        defaultValue={settings.paymentCategories}
      />
      <NameList
        name="ignoredPayees"
        id={id('ignoredPayees')}
        label="Never report as a recurring charge"
        hint="Payees the subscriptions report skips."
        endpoint="accounts"
        types="Expense account"
        defaultValue={settings.ignoredPayees}
      />
    </div>
  );
}

export function CorrectionFields({ settings, id }: SectionProps) {
  const [mode, setMode] = React.useState(settings.adjustMode);
  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-xs">
        How <span className="font-medium">adjust</span> books the gap when a statement and Firefly
        disagree. Always two steps: the agent drafts, then confirms. Studio never creates accounts.
      </p>
      <div className="space-y-1.5 sm:max-w-xs">
        <Label htmlFor={id('adjustMode')}>Book corrections as</Label>
        <Select
          id={id('adjustMode')}
          name="adjustMode"
          value={mode}
          onChange={(e) => setMode(e.target.value as AgentSettings['adjustMode'])}
        >
          <option value="reconcile">Firefly reconciliation (asset accounts)</option>
          <option value="plug">Deposit / withdrawal against my own accounts</option>
        </Select>
      </div>
      <div className={mode === 'plug' ? 'grid gap-4 sm:grid-cols-2' : 'hidden'}>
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
      <p className={mode === 'plug' ? 'text-muted-foreground text-xs' : 'hidden'}>
        Both accounts must already exist in Firefly. Corrections never get a budget. For a card or
        loan, the agent states what is owed and Studio picks the direction.
      </p>
    </div>
  );
}
