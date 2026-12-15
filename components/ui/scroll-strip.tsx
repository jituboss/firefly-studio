'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * A row that scrolls sideways on a phone, and says so.
 *
 * Three things a bare `overflow-x-auto` does not do:
 *
 * - **Show the current item.** Landing on the seventh of ten tabs showed the
 *   first four and no sign of where you are. The element marked
 *   `aria-current` is brought to the middle whenever `activeKey` changes, by
 *   scrolling THIS row only — `scrollIntoView` would also scroll the page.
 * - **Hint that there is more.** A faded edge appears on whichever side has
 *   content hidden behind it, and goes when there is nothing left to reveal, so
 *   a strip that fits (every desktop width) shows no fade at all.
 * - **Stay out of the way.** The scrollbar is hidden, a sideways swipe does not
 *   chain into a page navigation gesture, and the row never grows a vertical
 *   scroll of its own.
 *
 * `activeKey` is deliberately a prop and not something inferred from the DOM:
 * re-centring on every render would fight a person who is scrolling by hand.
 */
export function ScrollStrip({
  activeKey,
  className,
  children,
}: {
  /** Changes when the current item changes — a pathname, a tab id. */
  activeKey?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState({ start: false, end: false });

  React.useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const active = row.querySelector<HTMLElement>('[aria-current]');
    if (!active) return;
    const rowBox = row.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    if (box.left >= rowBox.left + 24 && box.right <= rowBox.right - 24) return;
    const target = row.scrollLeft + (box.left - rowBox.left) - (rowBox.width - box.width) / 2;
    row.scrollTo({ left: Math.max(0, target), behavior: 'auto' });
  }, [activeKey]);

  React.useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const measure = () => {
      const start = row.scrollLeft > 4;
      const end = row.scrollLeft + row.clientWidth < row.scrollWidth - 4;
      setEdges((current) =>
        current.start === start && current.end === end ? current : { start, end },
      );
    };
    measure();
    row.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    for (const child of Array.from(row.children)) observer.observe(child);
    return () => {
      row.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, []);

  const mask =
    edges.start || edges.end
      ? `linear-gradient(to right, ${edges.start ? 'transparent 0, #000 28px' : '#000 0'}, ${
          edges.end ? '#000 calc(100% - 28px), transparent 100%' : '#000 100%'
        })`
      : undefined;

  return (
    <div
      ref={ref}
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      className={cn(
        '[scrollbar-width:none] overflow-x-auto overflow-y-hidden overscroll-x-contain [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {children}
    </div>
  );
}
