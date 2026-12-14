'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

const THRESHOLD = 72;
const EDGE = 24;

/**
 * Swipe shortcuts on touch screens. Every swipe has a button that does the same,
 * so this adds nothing a keyboard or screen reader needs.
 */
export function SwipeRow({
  start,
  end,
  onStart,
  onEnd,
  className,
  children,
}: {
  /** Shown behind the row when swiped towards the end (right). */
  start: React.ReactNode;
  /** Shown behind the row when swiped towards the start (left). */
  end: React.ReactNode;
  onStart: () => void;
  onEnd: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const [offset, setOffset] = React.useState(0);
  const origin = React.useRef<{ x: number; y: number; axis?: 'x' | 'y' } | null>(null);

  const reset = () => {
    origin.current = null;
    setOffset(0);
  };

  return (
    <li className="relative overflow-hidden">
      {offset !== 0 ? (
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-0 flex items-center px-6',
            offset > 0 ? 'bg-primary/20 justify-start' : 'bg-muted justify-end',
            Math.abs(offset) >= THRESHOLD ? 'opacity-100' : 'opacity-60',
          )}
        >
          {offset > 0 ? start : end}
        </div>
      ) : null}
      <div
        className={cn(
          'bg-card relative touch-pan-y',
          offset === 0 && 'transition-transform duration-150 motion-reduce:transition-none',
          className,
        )}
        style={offset ? { transform: `translateX(${offset}px)` } : undefined}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          // The screen edge belongs to the browser's back gesture.
          if (!touch || event.touches.length > 1) return;
          if (touch.clientX < EDGE || touch.clientX > window.innerWidth - EDGE) return;
          origin.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchMove={(event) => {
          const from = origin.current;
          const touch = event.touches[0];
          if (!from || !touch) return;
          const dx = touch.clientX - from.x;
          const dy = touch.clientY - from.y;
          if (!from.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
            from.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
          }
          if (from.axis === 'x') setOffset(Math.max(-120, Math.min(120, dx)));
        }}
        onTouchEnd={() => {
          if (offset >= THRESHOLD) onStart();
          else if (offset <= -THRESHOLD) onEnd();
          reset();
        }}
        onTouchCancel={reset}
      >
        {children}
      </div>
    </li>
  );
}
