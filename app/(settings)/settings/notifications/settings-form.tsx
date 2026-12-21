'use client';

import * as React from 'react';
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import {
  saveNotificationPreferencesAction,
  type NotificationFormState,
} from '@/server/notifications/actions';
import type { NotificationSettings } from '@/lib/notifications/settings';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormMessage } from '@/components/auth/form-shell';

interface Row {
  kind: string;
  label: string;
  locked: boolean;
  inApp: boolean;
  push: boolean;
  email: boolean;
  params: Record<string, unknown>;
}

const PARAMS: Record<string, { name: string; key: string; label: string; fallback: string }> = {
  'budget.threshold': {
    name: 'thresholdPct',
    key: 'thresholdPct',
    label: 'Warn at %',
    fallback: '80',
  },
  'bill.upcoming': { name: 'daysBefore', key: 'daysBefore', label: 'Days before', fallback: '3' },
  'transaction.large': {
    name: 'largeAmount',
    key: 'minAmount',
    label: 'From amount (empty: off)',
    fallback: '',
  },
  'transaction.income': {
    name: 'incomeAmount',
    key: 'minAmount',
    label: 'From amount (empty: any)',
    fallback: '',
  },
};

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function Save() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="w-full sm:w-auto">
      Save
    </Button>
  );
}

export function NotificationSettingsForm({
  groups,
  settings,
  pushAvailable,
}: {
  groups: Array<{ label: string; rows: Row[] }>;
  settings: NotificationSettings;
  pushAvailable: boolean;
}) {
  const [state, action] = useActionState<NotificationFormState, FormData>(
    saveNotificationPreferencesAction,
    {},
  );
  const channels = [
    ['inApp', 'In app'],
    ...(pushAvailable ? [['push', 'Push']] : []),
    ['email', 'Email'],
  ] as Array<['inApp' | 'push' | 'email', string]>;

  const hourSelect = (name: string, label: string, value: number | null, optional: boolean) => (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Select id={name} name={name} defaultValue={value === null ? '' : String(value)}>
        {optional ? <option value="">Off</option> : null}
        {HOURS.map((hour) => (
          <option key={hour} value={hour}>
            {String(hour).padStart(2, '0')}:00
          </option>
        ))}
      </Select>
    </div>
  );

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="channels" value={channels.map(([id]) => id).join(',')} />
      {groups.map((group) => (
        <Card key={group.label}>
          <CardContent className="p-4 sm:p-5">
            <fieldset>
              <legend className="sr-only">{group.label}</legend>
              {/* Channels are columns, so every box lines up on any width. */}
              <div aria-hidden="true" className="flex items-end border-b pb-2">
                <span className="flex-1 text-sm font-medium">{group.label}</span>
                {channels.map(([channel, label]) => (
                  <span key={channel} className="text-muted-foreground w-14 text-center text-xs">
                    {label}
                  </span>
                ))}
              </div>
              <ul className="divide-border divide-y">
                {group.rows.map((row) => {
                  const param = PARAMS[row.kind];
                  return (
                    <li key={row.kind} className="flex items-center py-1">
                      <input type="hidden" name={`present:${row.kind}`} value="1" />
                      <div className="min-w-0 flex-1 py-1.5 pr-2">
                        <p className="text-sm">{row.label}</p>
                        {param ? (
                          <label className="text-muted-foreground mt-1 flex flex-wrap items-center gap-2 text-xs">
                            {param.label}
                            <Input
                              name={param.name}
                              inputMode="decimal"
                              className="h-9 w-24"
                              defaultValue={String(row.params[param.key] ?? param.fallback)}
                            />
                          </label>
                        ) : null}
                      </div>
                      {channels.map(([channel, label]) => (
                        <label
                          key={channel}
                          className="flex h-11 w-14 shrink-0 cursor-pointer items-center justify-center"
                        >
                          <input
                            type="checkbox"
                            name={`${channel}:${row.kind}`}
                            defaultChecked={row[channel]}
                            disabled={row.locked && channel === 'inApp'}
                            className="accent-primary size-5"
                            aria-label={`${row.label}: ${label}`}
                          />
                        </label>
                      ))}
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardContent className="space-y-4 p-5">
          <h2 className="text-sm font-medium">Timing</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {hourSelect('quietStart', 'Quiet from', settings.quietStart, true)}
            {hourSelect('quietEnd', 'Quiet until', settings.quietEnd, true)}
            <div className="space-y-1.5">
              <Label htmlFor="digestDay">Weekly summary day</Label>
              <Select id="digestDay" name="digestDay" defaultValue={String(settings.digestDay)}>
                {DAYS.map((day, index) => (
                  <option key={day} value={index + 1}>
                    {day}
                  </option>
                ))}
              </Select>
            </div>
            {hourSelect('digestHour', 'Summaries are sent from', settings.digestHour, false)}
          </div>
          {pushAvailable ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="pushShowAmounts"
                defaultChecked={settings.pushShowAmounts}
                className="accent-primary size-4"
              />
              Show amounts in push notifications (visible on your lock screen)
            </label>
          ) : null}
        </CardContent>
      </Card>

      {/* Within reach at the end of a long form, clear of the phone's tab bar. */}
      <div className="bg-background rail:bottom-[var(--mobile-nav-offset)] sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 space-y-2 border-t py-3 sm:bottom-0">
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
        {state.notice ? <FormMessage tone="notice">{state.notice}</FormMessage> : null}
        <Save />
      </div>
    </form>
  );
}
