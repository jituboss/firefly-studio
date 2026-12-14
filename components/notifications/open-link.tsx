'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

/**
 * The way from a notification to what it is about. A plain anchor, so a new tab
 * and no-script still work; an ordinary click moves within the app instead of
 * reloading it, and records the read without waiting for it.
 */
export function OpenLink({
  id,
  direct,
  onOpen,
  children,
  ...props
}: Omit<React.ComponentProps<'a'>, 'href' | 'id' | 'onClick'> & {
  id: string;
  direct?: string;
  onOpen?: () => void;
}) {
  const router = useRouter();
  return (
    <a
      {...props}
      href={`/notifications/${id}/open`}
      onClick={(event) => {
        const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (!direct || modified || event.button !== 0) return;
        event.preventDefault();
        onOpen?.();
        router.push(direct);
      }}
    >
      {children}
    </a>
  );
}
