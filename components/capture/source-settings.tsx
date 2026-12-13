'use client';

import * as React from 'react';
import { useActionState } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormMessage } from '@/components/auth/form-shell';
import { SetupGuide } from '@/components/capture/setup-guide';
import { PackPicker, type PackInfo } from '@/components/capture/pack-picker';
import {
  deleteSourceAction,
  rotateTokenAction,
  updateSourceAction,
  type ActionState,
  type RotateState,
} from '@/server/ingest/actions';
import type { Policy } from '@/lib/ingest/types';

export function SourceSettings({
  source,
  policy,
  accounts,
  endpoint,
  packs,
  selectedPacks,
}: {
  source: { id: string; label: string; status: string; tokenHint: string };
  policy: Policy;
  accounts: string[];
  endpoint: string;
  packs: PackInfo[];
  selectedPacks: string[];
}) {
  const [chosenPacks, setChosenPacks] = React.useState(selectedPacks);
  const [saved, save, saving] = useActionState<ActionState, FormData>(updateSourceAction, {});
  const [rotated, rotate, rotating] = useActionState<RotateState, FormData>(rotateTokenAction, {});
  const [, remove] = useActionState<ActionState, FormData>(deleteSourceAction, {});

  return (
    <div className="space-y-8">
      <form action={save} className="bg-card space-y-5 rounded-2xl border p-6">
        <input type="hidden" name="sourceId" value={source.id} />
        <h2 className="font-semibold">Settings</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="label">Name</Label>
            <Input id="label" name="label" defaultValue={source.label} required maxLength={80} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="status">State</Label>
            <Select id="status" name="status" defaultValue={source.status}>
              <option value="active">Active — read and book</option>
              <option value="dry_run">Dry run — read, never book</option>
              <option value="paused">Paused — store only</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="defaultAccount">Main account</Label>
            <Select
              id="defaultAccount"
              name="defaultAccount"
              defaultValue={policy.defaultAccount ?? ''}
            >
              <option value="">None — ask me when it is unclear</option>
              {accounts.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bridgeAccount">Exchange account</Label>
            <Select
              id="bridgeAccount"
              name="bridgeAccount"
              defaultValue={policy.bridgeAccount ?? ''}
              aria-describedby="bridgeAccount-hint"
            >
              <option value="">None — one payment with a foreign amount</option>
              {accounts.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
            <p id="bridgeAccount-hint" className="text-muted-foreground text-xs">
              Paying a card bill in another currency can pass through an account you keep for
              exchanged money.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sourceTag">Tag</Label>
            <Input
              id="sourceTag"
              name="sourceTag"
              defaultValue={policy.sourceTag ?? ''}
              maxLength={40}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fallbackPayee">Payee for unknown shops</Label>
            <Input
              id="fallbackPayee"
              name="fallbackPayee"
              defaultValue={policy.fallbackPayee}
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="unknownRevenue">Source for unknown income</Label>
            <Input
              id="unknownRevenue"
              name="unknownRevenue"
              defaultValue={policy.unknownRevenue}
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="unknownPayee">Unknown shops</Label>
            <Select id="unknownPayee" name="unknownPayee" defaultValue={policy.unknownPayee}>
              <option value="review">Send to review (recommended)</option>
              <option value="create">Create the payee as written</option>
            </Select>
          </div>
          <label className="flex items-start gap-3 pt-6 text-sm">
            <input
              type="checkbox"
              name="applyRules"
              defaultChecked={policy.applyRules}
              className="mt-0.5"
            />
            <span>
              Let Firefly’s own rules run
              <span className="text-muted-foreground block text-xs">
                They can change the category and budget this app chose — keep their names
                consistent.
              </span>
            </span>
          </label>
        </div>
        <fieldset className="space-y-4 rounded-xl border p-4">
          <legend className="px-1 text-sm font-medium">Card statements</legend>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              name="cardInterest"
              defaultChecked={policy.cardInterest}
              className="mt-0.5"
            />
            <span>
              Book card interest from statements
              <span className="text-muted-foreground block text-xs">
                When a statement says more is due than Firefly has on the card, the difference is
                booked and flagged for review. A purchase Firefly never got looks the same, so check
                it. Cards are matched by their number under Rules.
              </span>
            </span>
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="cardInterestPayee">Interest payee</Label>
              <Input
                id="cardInterestPayee"
                name="cardInterestPayee"
                defaultValue={policy.cardInterestPayee}
                maxLength={80}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cardInterestCategory">Interest category</Label>
              <Input
                id="cardInterestCategory"
                name="cardInterestCategory"
                defaultValue={policy.cardInterestCategory ?? ''}
                maxLength={120}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cardInterestBudget">Interest budget</Label>
              <Input
                id="cardInterestBudget"
                name="cardInterestBudget"
                defaultValue={policy.cardInterestBudget ?? ''}
                maxLength={120}
              />
            </div>
          </div>
        </fieldset>
        <PackPicker packs={packs} selected={chosenPacks} onChange={setChosenPacks} />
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
            <h2 className="font-semibold">Connect a phone</h2>
            <p className="text-muted-foreground text-sm">
              Token <code className="font-mono text-xs">{source.tokenHint}</code>
            </p>
          </div>
          <form action={rotate}>
            <input type="hidden" name="sourceId" value={source.id} />
            <ConfirmButton
              variant="outline"
              confirmLabel="Make a new token"
              title="Replace this token?"
              message="The current token stops working immediately. Every phone using it must be updated with the new one."
              pendingLabel="Working…"
              disabled={rotating}
            >
              <KeyRound className="size-3.5" aria-hidden="true" />
              New token
            </ConfirmButton>
          </form>
        </div>
        {rotated.error ? <FormMessage tone="error">{rotated.error}</FormMessage> : null}
        {rotated.notice ? <FormMessage tone="notice">{rotated.notice}</FormMessage> : null}
        <SetupGuide endpoint={endpoint} token={rotated.token ?? null} />
      </section>

      <section className="border-expense/30 bg-expense-muted/20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-6">
        <div>
          <h2 className="font-semibold">Delete this source</h2>
          <p className="text-muted-foreground text-sm">
            Its address stops working and its stored messages are removed. Transactions already
            booked stay in Firefly.
          </p>
        </div>
        <form action={remove}>
          <input type="hidden" name="sourceId" value={source.id} />
          <ConfirmButton
            confirmLabel="Delete source"
            title="Delete this source?"
            message="Its stored messages are removed and its address stops working. Booked transactions stay in Firefly."
            pendingLabel="Deleting…"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            Delete
          </ConfirmButton>
        </form>
      </section>
    </div>
  );
}
