'use client';

import * as React from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Copy a value and say so. Falls back to a selection-based copy where the clipboard API is blocked (plain http on a LAN). */
export function CopyButton({
  value,
  label = 'Copy',
  className,
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [done, setDone] = React.useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement('textarea');
      area.value = value;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setDone(true);
    window.setTimeout(() => setDone(false), 1800);
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={cn(
        'text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-ring inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-2 sm:h-7',
        done && 'text-income',
        className,
      )}
      aria-label={done ? 'Copied' : label}
    >
      {done ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
      <span aria-live="polite">{done ? 'Copied' : label}</span>
    </button>
  );
}

/** A labelled value in a monospace well, with its copy button — the shape every setup field takes. */
export function CopyField({
  label,
  value,
  secret = false,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground text-xs font-medium">{label}</p>
      <div className="bg-muted/60 flex items-center gap-2 rounded-lg border py-1 pr-1 pl-3">
        <code className={cn('min-w-0 flex-1 truncate font-mono text-xs', secret && 'select-all')}>
          {value}
        </code>
        <CopyButton value={value} />
      </div>
    </div>
  );
}
