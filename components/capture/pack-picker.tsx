'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface PackInfo {
  id: string;
  label: string;
  region: string;
  description: string;
  version: string;
}

/**
 * Which packs a source reads with. Packs are shipped knowledge about banks and brands; ticking one
 * only lets the source use it. Controlled, so a profile loaded in the wizard can set it.
 */
export function PackPicker({
  packs,
  selected,
  onChange,
}: {
  packs: PackInfo[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">What should it know how to read?</legend>
      <input type="hidden" name="packsSet" value="1" />
      <div className="grid gap-3 sm:grid-cols-2">
        {packs.map((pack) => {
          const on = selected.includes(pack.id);
          return (
            <label
              key={pack.id}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors',
                on ? 'border-primary bg-primary/5' : 'hover:border-primary/40',
              )}
            >
              <input
                type="checkbox"
                name="pack"
                value={pack.id}
                checked={on}
                onChange={() => toggle(pack.id)}
                className="mt-1 size-4"
              />
              <span className="space-y-0.5">
                <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {pack.label}
                  <span className="text-muted-foreground text-xs font-normal">
                    {pack.region} · v{pack.version}
                  </span>
                </span>
                <span className="text-muted-foreground block text-sm">{pack.description}</span>
              </span>
            </label>
          );
        })}
      </div>
      <p className="text-muted-foreground text-xs">
        Packs are updated with the app. Your own rules always win over a pack.
      </p>
    </fieldset>
  );
}
