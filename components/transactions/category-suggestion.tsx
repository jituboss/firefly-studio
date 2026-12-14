'use client';

import * as React from 'react';
import { suggestCategoryAction } from '@/server/firefly/suggest-actions';

/** Offered, never applied: the person has to press it. */
export function CategorySuggestion({
  payee,
  onPick,
}: {
  payee: string;
  onPick: (category: string) => void;
}) {
  const [found, setFound] = React.useState<{ payee: string; category: string | null }>();

  React.useEffect(() => {
    if (!payee.trim()) return;
    let current = true;
    const timer = setTimeout(async () => {
      const category = await suggestCategoryAction(payee).catch(() => null);
      if (current) setFound({ payee, category });
    }, 500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [payee]);

  if (found?.payee !== payee || !found.category) return null;
  const { category } = found;
  return (
    <button
      type="button"
      onClick={() => onPick(category)}
      className="text-muted-foreground hover:text-foreground min-w-0 truncate text-xs underline"
    >
      Usually {category} — use it
    </button>
  );
}
