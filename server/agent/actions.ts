'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { eq, and } from 'drizzle-orm';
import { requireSession } from '@/server/auth/session';
import { demoRefusal } from '@/server/auth/demo';
import { recordAudit } from '@/server/audit';
import { getDefaultConnection } from '@/server/connections';
import { db } from '@/server/db';
import { agentSources } from '@/server/db/schema';
import {
  agentSettingsOf,
  isScope,
  MAX_PER_MINUTE,
  MAX_WINDOW_DAYS,
  parseLiabilities,
  type AgentSettings,
} from '@/lib/agent/scopes';
import { buildContext, ownerOf } from './context';
import { handlers } from './handlers';
import {
  MIN_ADOPTED_TOKEN,
  TokenInUseError,
  createAgentSource,
  deleteAgentSource,
  getAgentSource,
  rotateAgentToken,
  updateAgentSource,
  type AgentStatus,
} from './sources';

/**
 * The Agents page's write side. Like Capture's, every action re-checks the session and scopes by
 * user id, and the demo account is refused. A token crosses this boundary once — when it is made
 * or replaced — and never again.
 */

export interface AgentActionState {
  error?: string;
  notice?: string;
  ok?: boolean;
  created?: { id: string; token: string; label: string };
  token?: string;
}

const fail = (error: string): AgentActionState => ({ error });
const text = (formData: FormData, key: string) => String(formData.get(key) ?? '').trim();

/** The settings fields of either form. Everything is clamped by `agentSettingsOf`. */
function settingsFrom(formData: FormData): { settings: AgentSettings } | { error: string } {
  const scopes = formData.getAll('scope').map(String).filter(isScope);
  const ceiling = text(formData, 'amountCeiling').replace(/,/g, '');
  if (ceiling && !/^\d{1,12}(\.\d{1,4})?$/.test(ceiling)) {
    return { error: 'The amount limit should be a plain number like 5000, or empty for none.' };
  }
  const windowDays = Number.parseInt(text(formData, 'windowDays') || '7', 10);
  if (!Number.isFinite(windowDays) || windowDays < 0 || windowDays > MAX_WINDOW_DAYS) {
    return { error: `The change window is 0 to ${MAX_WINDOW_DAYS} days.` };
  }
  const perMinute = Number.parseInt(text(formData, 'perMinute') || '60', 10);
  if (!Number.isFinite(perMinute) || perMinute < 1 || perMinute > MAX_PER_MINUTE) {
    return { error: `Requests per minute is 1 to ${MAX_PER_MINUTE}.` };
  }
  const parsedLiabilities = parseLiabilities(String(formData.get('liabilities') ?? ''));
  if (!parsedLiabilities.ok) {
    return {
      error: `Cards and loans: “${parsedLiabilities.line}” is not like “Gold Card: card, limit 500000, due 15”.`,
    };
  }
  const number = (key: string) => {
    const raw = text(formData, key);
    return raw === '' ? undefined : Number.parseInt(raw, 10);
  };
  return {
    settings: agentSettingsOf({
      billsDays: number('billsDays'),
      cardDays: number('cardDays'),
      budgetSpentPercent: number('budgetSpentPercent'),
      budgetAheadPoints: number('budgetAheadPoints'),
      unusualMultiple: number('unusualMultiple'),
      unusualFloor: text(formData, 'unusualFloor').replace(/,/g, '') || undefined,
      bigAmount: text(formData, 'bigAmount').replace(/,/g, '') || undefined,
      liabilities: parsedLiabilities.profiles,
      paymentCategories: String(formData.get('paymentCategories') ?? ''),
      ignoredPayees: String(formData.get('ignoredPayees') ?? ''),
      unusualExcludePayees: String(formData.get('unusualExcludePayees') ?? ''),
      scopes,
      windowDays,
      amountCeiling: ceiling || null,
      plainNotes: formData.get('plainNotes') === 'on',
      perMinute,
      defaultAccount: text(formData, 'defaultAccount') || null,
      sourceTag: text(formData, 'sourceTag') || undefined,
      adjustMode: text(formData, 'adjustMode') === 'plug' ? 'plug' : 'reconcile',
      adjustUpSource: text(formData, 'adjustUpSource') || null,
      adjustDownDestination: text(formData, 'adjustDownDestination') || null,
      adjustCategory: text(formData, 'adjustCategory') || undefined,
    }),
  };
}

export async function createAgentAction(
  _prev: AgentActionState,
  formData: FormData,
): Promise<AgentActionState> {
  const refusal = await demoRefusal('agents');
  if (refusal) return fail(refusal);
  const session = await requireSession();

  const label = text(formData, 'label') || 'My agent';
  let connectionId = text(formData, 'connectionId');
  if (!connectionId) connectionId = (await getDefaultConnection(session.user.id))?.id ?? '';
  if (!connectionId) return fail('Connect a Firefly instance first.');

  const parsed = settingsFrom(formData);
  if ('error' in parsed) return fail(parsed.error);
  if (parsed.settings.scopes.length === 0) return fail('Pick at least one thing the agent may do.');

  const keep = text(formData, 'existingToken');
  if (keep && (keep.length < MIN_ADOPTED_TOKEN || !/^\S{1,200}$/.test(keep))) {
    return fail(`That token should be ${MIN_ADOPTED_TOKEN}–200 characters with no spaces.`);
  }

  try {
    const created = await createAgentSource({
      userId: session.user.id,
      connectionId,
      label,
      settings: parsed.settings,
      ...(keep ? { token: keep } : {}),
    });
    await recordAudit({
      userId: session.user.id,
      action: 'agent.created',
      entity: 'agent_source',
      entityId: created.id,
      metadata: { scopes: parsed.settings.scopes, adopted: !!keep },
    });
    revalidatePath('/capture/agents');
    return { ok: true, created: { id: created.id, token: created.token, label } };
  } catch (error) {
    if (error instanceof TokenInUseError) return fail(error.message);
    return fail(error instanceof Error ? error.message : 'Could not create the agent.');
  }
}

export async function updateAgentAction(
  _prev: AgentActionState,
  formData: FormData,
): Promise<AgentActionState> {
  const refusal = await demoRefusal('agents');
  if (refusal) return fail(refusal);
  const session = await requireSession();
  const id = text(formData, 'agentId');
  const source = await getAgentSource(session.user.id, id);
  if (!source) return fail('That agent no longer exists.');

  const parsed = settingsFrom(formData);
  if ('error' in parsed) return fail(parsed.error);
  if (parsed.settings.scopes.length === 0 && text(formData, 'status') !== 'paused') {
    return fail('Pick at least one thing the agent may do, or pause it.');
  }
  const status: AgentStatus = text(formData, 'status') === 'paused' ? 'paused' : 'active';
  await updateAgentSource(session.user.id, id, {
    label: text(formData, 'label') || source.label,
    status,
    settings: parsed.settings,
  });
  await recordAudit({
    userId: session.user.id,
    action: 'agent.updated',
    entity: 'agent_source',
    entityId: id,
    metadata: { status, scopes: parsed.settings.scopes },
  });
  revalidatePath('/capture/agents');
  revalidatePath(`/capture/agents/${id}`);
  return { ok: true, notice: status === 'paused' ? 'Saved. This agent is paused.' : 'Saved.' };
}

/** The kill switch as one tap, without opening the settings form. */
export async function setAgentStatusAction(formData: FormData): Promise<void> {
  if (await demoRefusal('agents')) return;
  const session = await requireSession();
  const id = text(formData, 'agentId');
  const status: AgentStatus = text(formData, 'status') === 'paused' ? 'paused' : 'active';
  if (await updateAgentSource(session.user.id, id, { status })) {
    await recordAudit({
      userId: session.user.id,
      action: status === 'paused' ? 'agent.paused' : 'agent.resumed',
      entity: 'agent_source',
      entityId: id,
    });
  }
  revalidatePath('/capture/agents');
  revalidatePath(`/capture/agents/${id}`);
}

export async function rotateAgentTokenAction(
  _prev: AgentActionState,
  formData: FormData,
): Promise<AgentActionState> {
  const refusal = await demoRefusal('agents');
  if (refusal) return fail(refusal);
  const session = await requireSession();
  const id = text(formData, 'agentId');
  const token = await rotateAgentToken(session.user.id, id);
  if (!token) return fail('That agent no longer exists.');
  await recordAudit({
    userId: session.user.id,
    action: 'agent.token_rotated',
    entity: 'agent_source',
    entityId: id,
  });
  revalidatePath(`/capture/agents/${id}`);
  return { ok: true, token, notice: 'New token created. The old one stopped working.' };
}

/** Revoke: the token stops working at once. */
export async function deleteAgentAction(formData: FormData): Promise<void> {
  if (await demoRefusal('agents')) return;
  const session = await requireSession();
  const id = text(formData, 'agentId');
  await deleteAgentSource(session.user.id, id);
  await recordAudit({
    userId: session.user.id,
    action: 'agent.revoked',
    entity: 'agent_source',
    entityId: id,
  });
  revalidatePath('/capture/agents');
  redirect('/capture/agents');
}

export interface TestState {
  error?: string;
  results?: { label: string; ok: boolean; message: string }[];
}

/**
 * "Send a test": what an agent's first two calls would be — `me`, then a dry-run `record` — run as
 * this agent, with no token (the owner is signed in) and nothing booked.
 */
export async function testAgentAction(_prev: TestState, formData: FormData): Promise<TestState> {
  const refusal = await demoRefusal('agents');
  if (refusal) return { error: refusal };
  const session = await requireSession();
  const id = text(formData, 'agentId');
  const [row] = await db
    .select()
    .from(agentSources)
    .where(and(eq(agentSources.id, id), eq(agentSources.userId, session.user.id)))
    .limit(1);
  if (!row) return { error: 'That agent no longer exists.' };
  const owner = await ownerOf(row.userId);
  const ctx = buildContext(row, owner?.timezone ?? 'UTC', 'test', '');

  const results: NonNullable<TestState['results']> = [];
  try {
    const me = await handlers.me(ctx, {});
    results.push({ label: 'Connection', ok: true, message: me.body.message });
    if (ctx.settings.scopes.includes('capture')) {
      const record = await handlers.record(ctx, {
        entry: { amount: '1', description: 'Connection test' },
        dry_run: true,
      } as never);
      results.push({
        label: 'Dry-run record',
        ok: record.body.status === 'ok',
        message: record.body.message,
      });
    }
  } catch {
    results.push({
      label: 'Connection',
      ok: false,
      message: 'Studio could not reach Firefly for this agent.',
    });
  }
  return { results };
}
