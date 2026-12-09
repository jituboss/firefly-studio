'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bot, Cpu, FlaskConical, Inbox, ListChecks, Smartphone } from 'lucide-react';
import { cn } from '@/lib/utils';

const TABS = [
  { href: '/capture', label: 'Inbox', icon: Inbox, exact: true },
  { href: '/capture/sources', label: 'Sources', icon: Smartphone },
  { href: '/capture/rules', label: 'Rules', icon: ListChecks },
  { href: '/capture/model', label: 'Model', icon: Cpu },
  { href: '/capture/playground', label: 'Playground', icon: FlaskConical },
  { href: '/capture/agents', label: 'Agents', icon: Bot },
] as const;

/** The section's tab bar. Scrolls on a phone instead of wrapping into a second row. */
export function CaptureTabs({ needsYou }: { needsYou: number }) {
  const pathname = usePathname();
  const bar = React.useRef<HTMLElement>(null);
  // On a phone the last tabs are off-screen; bring the current one into view.
  React.useEffect(() => {
    bar.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [pathname]);
  return (
    <nav ref={bar} aria-label="Capture" className="-mx-4 mb-6 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <div className="flex min-w-max gap-1 border-b">
        {TABS.map((tab) => {
          const active =
            'exact' in tab && tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm transition-colors',
                active
                  ? 'border-primary text-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground border-transparent',
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {tab.label}
              {tab.href === '/capture' && needsYou > 0 ? (
                <span className="bg-warning-muted text-warning rounded-full px-1.5 text-[11px] leading-5 font-semibold tabular-nums">
                  {needsYou}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
