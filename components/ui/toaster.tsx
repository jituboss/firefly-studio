'use client';

import { useTheme } from 'next-themes';
import { Toaster as Sonner } from 'sonner';

/** E1-11 — one global toast surface, themed off the same tokens as the app. */
export function Toaster() {
  const { theme = 'system' } = useTheme();

  return (
    <Sonner
      theme={theme as 'light' | 'dark' | 'system'}
      className="toaster group"
      position="bottom-right"
      // Above the phone bottom bar rather than on top of it, and beside a
      // system strip rather than under it.
      offset={{ right: 'calc(24px + var(--strip-right))' }}
      mobileOffset={{
        bottom: 'var(--toast-bottom)',
        left: 'calc(16px + var(--strip-left))',
        right: 'calc(16px + var(--strip-right))',
      }}
      closeButton
      richColors={false}
      toastOptions={{
        classNames: {
          toast:
            'group toast group-[.toaster]:bg-popover group-[.toaster]:text-popover-foreground group-[.toaster]:border group-[.toaster]:shadow-lg',
          description: 'group-[.toast]:text-muted-foreground',
          actionButton: 'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
          cancelButton: 'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
        },
      }}
    />
  );
}

export { toast } from 'sonner';
