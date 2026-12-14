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
    <Button type="submit" disabled={pending}>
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
          <CardContent className="p-5">
            <fieldset className="space-y-1">
              <legend className="mb-2 text-sm font-medium">{group.label}</legend>
              <ul className="divide-border divide-y">
                {group.rows.map((row) => {
                  const param = PARAMS[row.kind];
                  return (
                    <li key={row.kind} className="flex flex-wrap items-center gap-3 py-2.5">
                      <input type="hidden" name={`present:${row.kind}`} value="1" />
                      <div className="min-w-[14rem] flex-1">
                        <p className="text-sm">{row.label}</p>
                        {param ? (
                          <label className="text-muted-foreground mt-1 flex items-center gap-2 text-xs">
                            {param.label}
                            <Input
                              name={param.name}
                              inputMode="decimal"
                              className="h-8 w-28"
                              defaultValue={String(row.params[param.key] ?? param.fallback)}
                            />
                          </label>
                        ) : null}
                      </div>
                      {channels.map(([channel, label]) => (
                        <label key={channel} className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            name={`${channel}:${row.kind}`}
                            defaultChecked={row[channel]}
                            disabled={row.locked && channel === 'inApp'}
                            className="accent-primary size-4"
                            aria-label={`${row.label}: ${label}`}
                          />
                          {label}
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

      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      {state.notice ? <FormMessage tone="notice">{state.notice}</FormMessage> : null}
      <Save />
    </form>
  );
}
