'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';

const MONEY_LABELS = new Set(['Earned', 'Spent', 'Kept']);

const WIDTH = 1080;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

type Highlight = { label: string; value: string };

/** Shrink text until it fits `max` pixels wide. */
function fit(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  max: number,
) {
  let px = size;
  ctx.font = `${weight} ${px}px ${FONT}`;
  while (px > 20 && ctx.measureText(text).width > max) {
    px -= 2;
    ctx.font = `${weight} ${px}px ${FONT}`;
  }
}

/**
 * Draw the card straight onto a canvas.
 *
 * Not SVG: a downloaded SVG is useless on a phone (no gallery, no share sheet,
 * most messaging apps refuse it), and rasterising one through an <img> taints
 * the canvas in some browsers. Drawing directly gives a PNG everywhere.
 */
export function drawCard(
  year: number,
  rows: Highlight[],
  monthly: number[],
  canvas: HTMLCanvasElement,
) {
  const rowHeight = 132;
  const chart = monthly.some((value) => value > 0) ? 250 : 0;
  const height = 300 + rows.length * rowHeight + chart + 130;
  canvas.width = WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  const bg = ctx.createLinearGradient(0, 0, WIDTH, height);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.55, '#1e1b4b');
  bg.addColorStop(1, '#0b3b4a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, height);

  // Soft glow, top right.
  const glow = ctx.createRadialGradient(WIDTH - 120, 120, 0, WIDTH - 120, 120, 460);
  glow.addColorStop(0, 'rgba(99,102,241,0.45)');
  glow.addColorStop(1, 'rgba(99,102,241,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WIDTH, height);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#a5b4fc';
  ctx.font = `600 32px ${FONT}`;
  ctx.fillText('FIREFLY STUDIO', 80, 120);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 150px ${FONT}`;
  ctx.fillText(String(year), 80, 270);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `500 44px ${FONT}`;
  ctx.fillText('in review', 80, 330);

  let y = 400;
  rows.forEach((row) => {
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.roundRect(60, y - 36, WIDTH - 120, rowHeight - 20, 24);
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 28px ${FONT}`;
    ctx.fillText(row.label, 90, y + 8);
    ctx.fillStyle = '#f8fafc';
    fit(ctx, row.value, 700, 48, WIDTH - 180);
    ctx.fillText(row.value, 90, y + 66);
    y += rowHeight;
  });

  if (chart) {
    const top = y + 30;
    const base = top + 170;
    const peak = Math.max(...monthly);
    const slot = (WIDTH - 160) / 12;
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 26px ${FONT}`;
    ctx.fillText('Spending by month', 80, top);
    monthly.forEach((value, i) => {
      const h = peak > 0 ? Math.max(value > 0 ? 6 : 0, (value / peak) * 130) : 0;
      ctx.fillStyle = value === peak ? '#818cf8' : 'rgba(165,180,252,0.45)';
      ctx.beginPath();
      ctx.roundRect(80 + i * slot + 6, base - h, slot - 12, h, 8);
      ctx.fill();
      ctx.fillStyle = '#64748b';
      ctx.font = `500 22px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('JFMAMJJASOND'[i]!, 80 + i * slot + slot / 2, base + 34);
      ctx.textAlign = 'left';
    });
    y = base + 50;
  }

  ctx.fillStyle = '#64748b';
  ctx.font = `500 26px ${FONT}`;
  ctx.fillText('Made with Firefly Studio', 80, height - 60);
}

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not create the image.'))),
      'image/png',
    ),
  );

/** A picture to share, drawn in the browser. Amounts are left off unless asked for. */
export function ShareCard({
  year,
  highlights,
  monthly = [],
}: {
  year: number;
  highlights: Highlight[];
  /** Spending per calendar month, January first; 12 entries or none. */
  monthly?: number[];
}) {
  const [amounts, setAmounts] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const make = async () => {
    const rows = highlights.filter((item) => amounts || !MONEY_LABELS.has(item.label));
    const canvas = document.createElement('canvas');
    drawCard(year, rows, amounts ? monthly : [], canvas);
    return toBlob(canvas);
  };

  const filename = `year-in-review-${year}.png`;

  const run = async (mode: 'download' | 'share') => {
    setBusy(true);
    setError(null);
    try {
      const blob = await make();
      const file = new File([blob], filename, { type: 'image/png' });
      if (mode === 'share') {
        await navigator.share({ files: [file], title: `${year} in review` });
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      // Firefox ignores a click on an anchor that is not in the document, and
      // Safari cancels the download if the URL is revoked before it starts.
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') return;
      setError(caught instanceof Error ? caught.message : 'Could not make the card.');
    } finally {
      setBusy(false);
    }
  };

  const canShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [new File([''], 'a.png', { type: 'image/png' })] });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => run('download')}>
          {busy ? 'Making the card…' : 'Download a card'}
        </Button>
        {canShare ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => run('share')}>
            Share
          </Button>
        ) : null}
        <label className="text-muted-foreground flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={amounts}
            onChange={(event) => setAmounts(event.target.checked)}
          />
          Include amounts
        </label>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
