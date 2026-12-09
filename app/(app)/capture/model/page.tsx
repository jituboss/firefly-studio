import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { getAiSettings, instanceAi, modelCallsToday } from '@/server/ingest/ai';
import { PROVIDER_INFO, PROVIDERS } from '@/server/ingest/llm';
import { ModelForm } from '@/components/capture/model-form';

export const metadata: Metadata = { title: 'Capture model' };
export const dynamic = 'force-dynamic';

export default async function ModelPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  // The shared demo neither stores a key nor lets this server call a host of the visitor's choosing
  // (the layout's notice explains why).
  if (await isDemoSession()) redirect('/capture');
  const [saved, callsToday] = await Promise.all([
    getAiSettings(session.user.id),
    modelCallsToday(session.user.id),
  ]);
  const instance = instanceAi();
  return (
    <ModelForm
      providers={PROVIDERS.map((id) => ({ id, ...PROVIDER_INFO[id] }))}
      saved={saved}
      instance={instance ? { provider: instance.provider, model: instance.model } : null}
      callsToday={callsToday}
    />
  );
}
