import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { sourceStats } from '@/server/ingest/sources';
import { DemoNotice } from '@/components/capture/demo-notice';
import { CaptureTabs } from '@/components/capture/capture-tabs';

/** Capture: transactions that arrive on their own — SMS today, email and statements next. */
export default async function CaptureLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const [stats, demo] = await Promise.all([sourceStats(session.user.id), isDemoSession()]);
  return (
    <div className="mx-auto w-full max-w-5xl min-w-0">
      <header className="mb-5 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Capture</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          Bank texts, wallet receipts and — soon — email alerts and statements, turned into Firefly
          transactions the moment they arrive. AI agents can record through the same rules.
        </p>
      </header>
      {demo ? (
        <div className="mb-5">
          <DemoNotice />
        </div>
      ) : null}
      <CaptureTabs needsYou={stats.needsInput + stats.failed} />
      {children}
    </div>
  );
}
