'use client';

import * as React from 'react';
import { SCREEN_EVENT } from '@/lib/screen';

/**
 * How much of each side of the screen a system strip covers, in pixels, for
 * code that positions things by measuring. CSS should use `--strip-left` and
 * `--strip-right` instead. Zero everywhere but a folded iPhone Duo.
 */
export function stripInsets(): { left: number; right: number } {
  if (typeof document === 'undefined') return { left: 0, right: 0 };
  const root = document.documentElement;
  const width = Number.parseFloat(root.style.getPropertyValue('--rail-width')) || 0;
  return {
    left: root.dataset.rail === 'left' ? width : 0,
    right: root.dataset.rail === 'right' ? width : 0,
  };
}

function subscribe(onChange: () => void) {
  window.addEventListener(SCREEN_EVENT, onChange);
  return () => window.removeEventListener(SCREEN_EVENT, onChange);
}

/** `stripInsets`, kept current while the phone is folded and unfolded. */
export function useStripInsets(): { left: number; right: number } {
  const left = React.useSyncExternalStore(
    subscribe,
    () => stripInsets().left,
    () => 0,
  );
  const right = React.useSyncExternalStore(
    subscribe,
    () => stripInsets().right,
    () => 0,
  );
  return { left, right };
}
