'use client';

import * as React from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';

/** A list of Firefly names as chips. Submits them one per line under `name`. */
export function NameList({
  name,
  id,
  label,
  hint,
  endpoint,
  types,
  defaultValue,
}: {
  name: string;
  id: string;
  label: string;
  hint: string;
  endpoint: 'accounts' | 'categories';
  types?: string;
  defaultValue: readonly string[];
}) {
  const [items, setItems] = React.useState<string[]>([...defaultValue]);
  const [draft, setDraft] = React.useState('');
  const extraQuery = React.useMemo(() => (types ? { types } : undefined), [types]);

  const add = (value: string) => {
    const next = value.trim();
    if (next && !items.some((i) => i.toLowerCase() === next.toLowerCase())) {
      setItems([...items, next]);
    }
    setDraft('');
  };

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input type="hidden" name={name} value={items.join('\n')} />
      {items.length ? (
        <ul className="flex flex-wrap gap-2">
          {items.map((item) => (
            <li
              key={item}
              className="bg-muted flex items-center gap-1 rounded-full py-0.5 pr-1 pl-3 text-sm"
            >
              <span className="break-all">{item}</span>
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => setItems(items.filter((i) => i !== item))}
                className="hover:bg-background focus-visible:outline-ring inline-flex size-7 items-center justify-center rounded-full focus-visible:outline-2"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {/* Enter adds the name; it must not submit the whole settings form. */}
      <div
        className="flex gap-2 sm:max-w-md"
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          add(draft);
        }}
      >
        <div className="min-w-0 flex-1">
          <Combobox
            id={id}
            endpoint={endpoint}
            value={draft}
            onChange={(next, option) => (option ? add(option.name) : setDraft(next))}
            placeholder="Search or type a name"
            extraQuery={extraQuery}
            label={label}
          />
        </div>
        <Button type="button" variant="outline" onClick={() => add(draft)} disabled={!draft.trim()}>
          <Plus className="size-4" aria-hidden="true" />
          Add
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">{hint}</p>
    </div>
  );
}
