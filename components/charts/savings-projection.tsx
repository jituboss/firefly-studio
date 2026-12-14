'use client';

import * as React from 'react';
import { Input, Label } from '@/components/ui/input';
import { projectSavings } from '@/lib/projection';

const PLAIN = /^\d{1,12}(\.\d{1,8})?$/;

/** E9-06 — when the target is reached at a chosen monthly pace. */
export function SavingsProjection({
  current,
  target,
  suggested,
  startMonth,
}: {
  current: string;
  target: string;
  suggested: string;
  /** `YYYY-MM` of the current month. */
  startMonth: string;
}) {
  const [pace, setPace] = React.useState(suggested);
  const projection = projectSavings(current, target, PLAIN.test(pace) ? pace : '0');
  const goal = Number.parseFloat(target) || 1;
  const steps = Math.max(1, projection.points.length - 1);
  const line = projection.points
    .map((value, i) => `${(i / steps) * 100},${38 - (value / goal) * 36}`)
    .join(' ');

  let reached = 'At this pace the target is never reached.';
  if (projection.months === 0) reached = 'The target is already reached.';
  else if (projection.months !== null && projection.months <= 600) {
    const [year, month] = startMonth.split('-').map((part) => Number.parseInt(part, 10));
    const due = new Intl.DateTimeFormat('en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(Date.UTC(year!, month! - 1 + projection.months, 1));
    reached = `Reached in ${projection.months} month${projection.months === 1 ? '' : 's'}, around ${due}.`;
  }

  return (
    <div className="space-y-3">
      <div className="max-w-48 space-y-1.5">
        <Label htmlFor="pace">Save each month</Label>
        <Input
          id="pace"
          inputMode="decimal"
          value={pace}
          onChange={(event) => setPace(event.target.value.trim())}
        />
      </div>
      {projection.points.length > 1 ? (
        <svg
          viewBox="0 0 100 40"
          preserveAspectRatio="none"
          className="text-primary h-20 w-full"
          role="img"
          aria-label="Projected savings towards the target"
        >
          <line
            x1="0"
            y1="2"
            x2="100"
            y2="2"
            className="text-muted-foreground"
            stroke="currentColor"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : null}
      <p className="text-sm" aria-live="polite">
        {reached}
      </p>
    </div>
  );
}
