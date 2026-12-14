'use client';

import * as React from 'react';

/**
 * Stops pinch zoom on touch screens in iOS Safari, which ignores the viewport
 * tag for it. A Mac trackpad raises the same event, so a fine pointer is left alone.
 */
export function AppFeel() {
  React.useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const block = (event: Event) => event.preventDefault();
    document.addEventListener('gesturestart', block, { passive: false });
    return () => document.removeEventListener('gesturestart', block);
  }, []);
  return null;
}
