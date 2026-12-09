import Link from 'next/link';
import { FlaskConical, Lock } from 'lucide-react';
import { DEMO_REFUSAL } from '@/lib/demo';

/**
 * Shown in the shared demo, where connecting a phone or a model is switched off. The server
 * refuses regardless (`demoRefusal('capture')`); this is the explanation, so nothing looks broken.
 */
export function DemoNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div role="note" className="bg-muted/60 flex items-start gap-3 rounded-xl border p-4 text-sm">
      <Lock className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="space-y-1.5">
        <p>{DEMO_REFUSAL.capture}</p>
        {compact ? null : (
          <Link
            href="/capture/playground"
            className="text-primary inline-flex min-h-10 items-center gap-1.5 font-medium"
          >
            <FlaskConical className="size-4" aria-hidden="true" />
            Try the Playground
          </Link>
        )}
      </div>
    </div>
  );
}
