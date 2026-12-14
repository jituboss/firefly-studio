'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';

const MONEY_LABELS = new Set(['Earned', 'Spent', 'Kept']);

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A picture to share, drawn in the browser. Amounts are left off unless asked for. */
export function ShareCard({
  year,
  highlights,
}: {
  year: number;
  highlights: Array<{ label: string; value: string }>;
}) {
  const [amounts, setAmounts] = React.useState(false);

  const download = () => {
    const rows = highlights.filter((item) => amounts || !MONEY_LABELS.has(item.label));
    const lines = rows
      .map(
        (item, i) =>
          `<text x="40" y="${130 + i * 62}" font-size="16" fill="#94a3b8">${escape(item.label)}</text>` +
          `<text x="40" y="${158 + i * 62}" font-size="26" fill="#f8fafc">${escape(item.value)}</text>`,
      )
      .join('');
    const height = 130 + rows.length * 62;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="${height}" font-family="system-ui, sans-serif"><rect width="100%" height="100%" fill="#0f172a"/><text x="40" y="70" font-size="34" font-weight="700" fill="#f8fafc">${year} in review</text>${lines}</svg>`;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `year-in-review-${year}.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" size="sm" onClick={download}>
        Download a card
      </Button>
      <label className="text-muted-foreground flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={amounts}
          onChange={(event) => setAmounts(event.target.checked)}
        />
        Include amounts
      </label>
    </div>
  );
}
