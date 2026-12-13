'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireSession } from '@/server/auth/session';
import { recordAudit } from '@/server/audit';
import { demoRefusal } from '@/server/auth/demo';
import { getDefaultConnection } from '@/server/connections';
import { MAPPING_KINDS } from '@/lib/ingest/mappings';
import { PACK_IDS } from '@/lib/ingest/packs';
import { parseProfile, type CaptureProfile } from '@/lib/ingest/profile';
import { presetById } from '@/lib/ingest/presets';
import { normaliseAmount } from '@/lib/ingest/amount';
import { refTail } from '@/lib/ingest/pipeline';
import type { Candidate, MappingKind, PipelineOutcome } from '@/lib/ingest/types';
import { removeAiSettings, resolveAi, saveAiSettings } from './ai';
import { PROVIDERS, testModel, type AiConfig, type Provider } from './llm';
import {
  addMapping,
  deleteMapping,
  exportProfile,
  importProfile,
  listMappings,
  updateMapping,
} from './mappings';
import { getMessage } from './messages';
import { bookManual, playground, processMessage } from './process';
import { receive } from './receive';
import {
  createSource,
  deleteSource,
  getSource,
  listSources,
  packsOf,
  policyOf,
  rotateSourceToken,
  updateSource,
  type SourceStatus,
} from './sources';
import { ingestMessages } from '@/server/db/schema';
import { db } from '@/server/db';
import { and, eq } from 'drizzle-orm';

/**
 * Capture's write side. Every action re-checks the session and scopes by user id: an id in a form
 * is a claim, not an authorisation. Secrets cross this boundary once — a source token is returned
 * to the browser when it is created or rotated and never again.
 */

export interface ActionState {
  error?: string;
  notice?: string;
  ok?: boolean;
}

const fail = (error: string): ActionState => ({ error });

const text = (formData: FormData, key: string): string => String(formData.get(key) ?? '').trim();

/** The pack checkboxes of a form. `packsSet` tells "none ticked" apart from "field not on the form". */
function packsFrom(formData: FormData): string[] | undefined {
  if (formData.get('packsSet') !== '1') return undefined;
  return formData
    .getAll('pack')
    .map(String)
    .filter((id) => PACK_IDS.includes(id));
}

/** A profile file from a form: null when none was chosen. */
async function profileFrom(
  formData: FormData,
  key = 'profile',
): Promise<
  { ok: true; profile: CaptureProfile; invalid: number } | { ok: false; error: string } | null
> {
  const file = formData.get(key);
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > 2_000_000) return { ok: false, error: 'That file is too large.' };
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    return { ok: false, error: 'That is not a valid profile (JSON).' };
  }
  return parseProfile(json);
}

// ---------------------------------------------------------------- sources ----

export interface CreateSourceState extends ActionState {
  created?: { id: string; token: string; label: string };
}

export async function createSourceAction(
  _prev: CreateSourceState,
  formData: FormData,
): Promise<CreateSourceState> {
  const refusal = await demoRefusal('capture');
  if (refusal) return fail(refusal);
  const session = await requireSession();
  const label = text(formData, 'label') || 'My phone';
  let connectionId = text(formData, 'connectionId');
  if (!connectionId) connectionId = (await getDefaultConnection(session.user.id))?.id ?? '';
  if (!connectionId) return fail('Connect a Firefly instance first.');

  const defaultAccount = text(formData, 'defaultAccount');
  const sourceTag = text(formData, 'sourceTag');

  // What to start from: a file of the user's own, a shipped preset, or nothing.
  const fromFile = await profileFrom(formData);
  if (fromFile && !fromFile.ok) return fail(fromFile.error);
  const preset = presetById(text(formData, 'preset'));
  const profile = fromFile?.profile ?? preset?.profile ?? null;

  // Keeping the phone's existing Shortcut: the old bearer token continues to work.
  const keepToken = text(formData, 'existingToken');
  if (keepToken && !/^\S{16,200}$/.test(keepToken)) {
    return fail('That token should be 16–200 characters with no spaces.');
  }

  try {
    const created = await createSource({
      userId: session.user.id,
      connectionId,
      label,
      ...(keepToken ? { token: keepToken } : {}),
      settings: {
        ...(defaultAccount ? { defaultAccount } : {}),
        ...(sourceTag ? { sourceTag } : {}),
        unknownPayee: text(formData, 'unknownPayee') === 'create' ? 'create' : 'review',
        ...(profile?.policy?.fallbackPayee ? { fallbackPayee: profile.policy.fallbackPayee } : {}),
        ...(profile?.policy?.unknownRevenue
          ? { unknownRevenue: profile.policy.unknownRevenue }
          : {}),
        ...(profile?.policy?.needsReviewTag
          ? { needsReviewTag: profile.policy.needsReviewTag }
          : {}),
        ...(profile?.policy?.bridgeAccount ? { bridgeAccount: profile.policy.bridgeAccount } : {}),
        packs: packsFrom(formData) ?? profile?.packs ?? PACK_IDS.filter((id) => id === 'global'),
      },
    });
    const imported = profile
      ? await importProfile(session.user.id, profile, fromFile?.ok ? fromFile.invalid : 0)
      : null;
    await recordAudit({
      userId: session.user.id,
      action: 'capture.source.created',
      entity: 'ingest_source',
      entityId: created.id,
    });
    revalidatePath('/capture/sources');
    revalidatePath('/capture/rules');
    return {
      ok: true,
      created: { id: created.id, token: created.token, label },
      ...(imported
        ? {
            notice: `Added ${imported.added} rule${imported.added === 1 ? '' : 's'} from your profile.`,
          }
        : {}),
    };
  } catch (error) {
    if (
      error instanceof Error &&
      /ingest_sources_token_hash_idx|duplicate key/i.test(error.message)
    ) {
      return fail('That token is already used by another source.');
    }
    return fail(error instanceof Error ? error.message : 'Could not create the source.');
  }
}

export interface RotateState extends ActionState {
  token?: string;
}

export async function rotateTokenAction(
  _prev: RotateState,
  formData: FormData,
): Promise<RotateState> {
  const refusal = await demoRefusal('capture');
  if (refusal) return fail(refusal);
  const session = await requireSession();
  const token = await rotateSourceToken(session.user.id, text(formData, 'sourceId'));
  if (!token) return fail('That source no longer exists.');
  await recordAudit({
    userId: session.user.id,
    action: 'capture.source.token_rotated',
    entity: 'ingest_source',
    entityId: text(formData, 'sourceId'),
  });
  revalidatePath('/capture/sources');
  return { ok: true, token, notice: 'New token created. The old one stopped working.' };
}

export async function updateSourceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const refusal = await demoRefusal('capture');
  if (refusal) return fail(refusal);
  const session = await requireSession();
  const id = text(formData, 'sourceId');
  const source = await getSource(session.user.id, id);
  if (!source) return fail('That source no longer exists.');

  const status = text(formData, 'status') as SourceStatus;
  const settings = {
    ...source.settings,
    defaultAccount: text(formData, 'defaultAccount') || null,
    sourceTag: text(formData, 'sourceTag') || null,
    fallbackPayee: text(formData, 'fallbackPayee') || undefined,
    unknownRevenue: text(formData, 'unknownRevenue') || undefined,
    unknownPayee: text(formData, 'unknownPayee') === 'create' ? 'create' : 'review',
    bridgeAccount: text(formData, 'bridgeAccount') || null,
    applyRules: formData.get('applyRules') === 'on',
    cardInterest: formData.get('cardInterest') === 'on',
    cardInterestPayee: text(formData, 'cardInterestPayee') || undefined,
    cardInterestCategory: text(formData, 'cardInterestCategory') || null,
    cardInterestBudget: text(formData, 'cardInterestBudget') || null,
    packs: packsFrom(formData) ?? packsOf(source.settings),
  };
  await updateSource(session.user.id, id, {
    label: text(formData, 'label') || source.label,
    ...(['active', 'paused', 'dry_run'].includes(status) ? { status } : {}),
    settings,
  });
  revalidatePath('/capture/sources');
  revalidatePath(`/capture/sources/${id}`);
  return { ok: true, notice: 'Saved.' };
}

export async function deleteSourceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const refusal = await demoRefusal('capture');
  if (refusal) return fail(refusal);
  const session = await requireSession();
  await deleteSource(session.user.id, text(formData, 'sourceId'));
  await recordAudit({
    userId: session.user.id,
    action: 'capture.source.deleted',
    entity: 'ingest_source',
    entityId: text(formData, 'sourceId'),
  });
  revalidatePath('/capture/sources');
  redirect('/capture/sources');
}

const SAMPLE =
  'Your card ending 1234 spent USD 12.50 at CORNER CAFE on {date}. Balance: USD 480.00 - TEST MESSAGE';

/** The wizard's "send a test": goes through the real front door with the real token, books nothing. */
export async function testSourceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const refusal = await demoRefusal('capture');
  if (refusal) return fail(refusal);
  await requireSession();
  const token = text(formData, 'token');
  if (!token) return fail('Create or rotate the token first — it is only shown once.');
  const day = new Date().toISOString().slice(0, 10).split('-').reverse().join('-');
  const result = await receive({
    authorization: `Bearer ${token}`,
    contentType: 'application/json',
    rawBody: JSON.stringify({ sms: SAMPLE.replace('{date}', day) }),
    dryRun: true,
  });
  revalidatePath('/capture/sources');
  return result.body.success
    ? { ok: true, notice: 'Connected — the test message arrived and nothing was booked.' }
    : fail(result.httpStatus === 401 ? 'That token was not accepted.' : result.body.message);
}

// --------------------------------------------------------------- mappings ----

const kindSchema = z.enum(MAPPING_KINDS as [MappingKind, ...MappingKind[]]);

function valueFromForm(kind: MappingKind, formData: FormData): unknown {
  switch (kind) {
    case 'account_ref':
      return { account: text(formData, 'account') };
    case 'payee_alias':
      return {
        name: text(formData, 'name'),
        ...(text(formData, 'category') ? { category: text(formData, 'category') } : {}),
        exact: formData.get('exact') === 'on',
      };
    case 'category_budget':
      return { budget: text(formData, 'budget') };
    case 'ignore':
      return text(formData, 'note') ? { note: text(formData, 'note') } : {};
    case 'travel':
      return {};
    case 'keyword':
      return { category: text(formData, 'category') };
    case 'category': {
      const aliases = text(formData, 'aliases')
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      return {
        ...(text(formData, 'concept') ? { concept: text(formData, 'concept') } : {}),
        ...(aliases.length ? { aliases } : {}),
      };
    }
    case 'rule': {
      const set: Record<string, unknown> = {};
      for (const key of ['type', 'source', 'destination', 'category', 'description']) {
        if (text(formData, key)) set[key] = text(formData, key);
      }
      return { set };
    }
  }
}

export async function addMappingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireSession();
  const kind = kindSchema.safeParse(text(formData, 'kind'));
  if (!kind.success) return fail('Unknown kind of rule.');
  const result = await addMapping(
    session.user.id,
    kind.data,
    text(formData, 'pattern'),
    valueFromForm(kind.data, formData),
  );
  if (!result.ok) return fail(result.error);
  revalidatePath('/capture/rules');
  return { ok: true, notice: 'Added.' };
}

export async function toggleMappingAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  await updateMapping(session.user.id, text(formData, 'id'), {
    enabled: formData.get('enabled') === 'true',
  });
  revalidatePath('/capture/rules');
}

export async function deleteMappingAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  await deleteMapping(session.user.id, text(formData, 'id'));
  revalidatePath('/capture/rules');
}

export async function importProfileAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireSession();
  const read = await profileFrom(formData);
  if (!read) return fail('Choose a profile file.');
  if (!read.ok) return fail(read.error);
  const result = await importProfile(session.user.id, read.profile, read.invalid);
  revalidatePath('/capture/rules');
  return {
    ok: true,
    notice: `Added ${result.added}, skipped ${result.skipped} that already existed${result.invalid ? `, ignored ${result.invalid} invalid` : ''}.`,
  };
}

/** One-click preset (starter categories, or a pack's own). Existing rules are never overwritten. */
export async function applyPresetAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireSession();
  const preset = presetById(text(formData, 'preset'));
  if (!preset) return fail('That preset no longer exists.');
  const result = await importProfile(session.user.id, preset.profile);
  revalidatePath('/capture/rules');
  return {
    ok: true,
    notice: `Added ${result.added} rule${result.added === 1 ? '' : 's'}${result.skipped ? `; ${result.skipped} were already there` : ''}.`,
  };
}

/** The whole setup as JSON: packs and policy of the user's main source, plus every rule. No secrets. */
export async function exportProfileAction(): Promise<string> {
  const session = await requireSession();
  const [mappings, sources] = await Promise.all([
    listMappings(session.user.id),
    listSources(session.user.id),
  ]);
  const main = sources[sources.length - 1];
  const policy = main ? policyOf(main.settings) : undefined;
  return JSON.stringify(
    exportProfile(mappings, {
      ...(main ? { packs: packsOf(main.settings) } : {}),
      ...(policy
        ? {
            policy: {
              unknownPayee: policy.unknownPayee,
              fallbackPayee: policy.fallbackPayee,
              unknownRevenue: policy.unknownRevenue,
              needsReviewTag: policy.needsReviewTag,
              sourceTag: policy.sourceTag,
              defaultAccount: policy.defaultAccount,
              bridgeAccount: policy.bridgeAccount,
              applyRules: policy.applyRules,
              cardInterest: policy.cardInterest,
              cardInterestPayee: policy.cardInterestPayee,
              cardInterestCategory: policy.cardInterestCategory,
              cardInterestBudget: policy.cardInterestBudget,
            },
          }
        : {}),
    }),
    null,
    2,
  );
}

// ------------------------------------------------------------------- model ----

const aiSchema = z.object({
  provider: z.enum(PROVIDERS),
  model: z.string().trim().min(1, 'Choose a model.').max(120),
  baseUrl: z.string().trim().max(300).optional(),
  dailyLimit: z.coerce.number().int().min(1).max(5000),
});

export async function saveAiAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const refusal = await demoRefusal('capture');
  if (refusal) return fail(refusal);
  const session = await requireSession();
  const parsed = aiSchema.safeParse({
    provider: text(formData, 'provider'),
    model: text(formData, 'model'),
    baseUrl: text(formData, 'baseUrl'),
    dailyLimit: text(formData, 'dailyLimit') || '200',
  });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Check the fields.');
  const key = String(formData.get('apiKey') ?? '');
  await saveAiSettings(session.user.id, {
    provider: parsed.data.provider,
    model: parsed.data.model,
    baseUrl: parsed.data.baseUrl || null,
    apiKey: formData.get('clearKey') === 'on' ? '' : key.trim() ? key.trim() : undefined,
    sendBalance: formData.get('sendBalance') === 'on',
    enabled: formData.get('enabled') === 'on',
    dailyLimit: parsed.data.dailyLimit,
  });
  await recordAudit({
    userId: session.user.id,
    action: 'capture.ai.saved',
    metadata: { provider: parsed.data.provider },
  });
  revalidatePath('/capture/model');
  return { ok: true, notice: 'Saved.' };
}

export async function removeAiAction(_prev: ActionState): Promise<ActionState> {
  const refusal = await demoRefusal('capture');
  if (refusal) return fail(refusal);
  const session = await requireSession();
  await removeAiSettings(session.user.id);
  revalidatePath('/capture/model');
  return { ok: true, notice: 'Removed.' };
}

export interface TestAiState extends ActionState {
  ms?: number;
  sample?: string;
}

/** Try the settings in the form without saving them; a blank key falls back to the stored one. */
export async function testAiAction(_prev: TestAiState, formData: FormData): Promise<TestAiState> {
  const refusal = await demoRefusal('capture');
  if (refusal) return fail(refusal);
  const session = await requireSession();
  const parsed = aiSchema.safeParse({
    provider: text(formData, 'provider'),
    model: text(formData, 'model'),
    baseUrl: text(formData, 'baseUrl'),
    dailyLimit: '1',
  });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Check the fields.');
  const typedKey = String(formData.get('apiKey') ?? '').trim();
  const stored = await resolveAi(session.user.id);
  const config: AiConfig = {
    provider: parsed.data.provider as Provider,
    model: parsed.data.model,
    baseUrl: parsed.data.baseUrl || null,
    apiKey:
      typedKey || (stored?.config.provider === parsed.data.provider ? stored.config.apiKey : null),
    sendBalance: false,
  };
  const result = await testModel(config);
  if (!result.ok) return fail(result.error);
  const s = result.sample;
  return {
    ok: true,
    ms: result.ms,
    sample: s
      ? `Read: ${s.type ?? '?'} · ${s.currency ?? ''} ${s.amount ?? ''} · ${s.counterparty ?? 'no counterparty'}`
      : 'The model answered, but found no transaction in the sample.',
    notice: `Answered in ${(result.ms / 1000).toFixed(1)} s.`,
  };
}

// ----------------------------------------------------------------- playground ----

export interface PlaygroundState extends ActionState {
  outcome?: PipelineOutcome;
  usedModel?: boolean;
  modelConfigured?: boolean;
  modelNote?: string | null;
}

export async function playgroundAction(
  _prev: PlaygroundState,
  formData: FormData,
): Promise<PlaygroundState> {
  const session = await requireSession();
  const body = String(formData.get('text') ?? '').trim();
  // Reading a pasted message is harmless and is the demo's best door into Capture. Asking a model is
  // not: it is an outbound call that spends someone else's credits.
  if (formData.get('useModel') === 'on') {
    const refusal = await demoRefusal('capture');
    if (refusal) return fail(refusal);
  }
  if (!body) return fail('Paste a message first.');
  if (body.length > 4000) return fail('That message is too long.');
  const sourceId = text(formData, 'sourceId');
  const result = await playground(session.user.id, sourceId, body, {
    useModel: formData.get('useModel') === 'on',
  });
  if (!result) return fail('That source no longer exists.');
  return { ok: true, ...result };
}

// ----------------------------------------------------------------- the inbox ----

export async function retryMessageAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const id = text(formData, 'id');
  const message = await getMessage(session.user.id, id);
  if (!message) return;
  // A message waiting for its other half is booked by itself: that is what "now" asks for.
  await processMessage(id, { force: true, noPair: message.status === 'held' });
  revalidatePath('/capture');
}

export async function dismissMessageAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  await db
    .update(ingestMessages)
    .set({
      status: 'skipped',
      skipCode: 'dismissed',
      reason: 'Dismissed by you',
      updatedAt: new Date(),
      processedAt: new Date(),
    })
    .where(
      and(eq(ingestMessages.id, text(formData, 'id')), eq(ingestMessages.userId, session.user.id)),
    );
  revalidatePath('/capture');
}

/** "Card …1167 is my travel card": remember the mapping, then read the message again. */
export async function mapAccountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireSession();
  const messageId = text(formData, 'messageId');
  const message = await getMessage(session.user.id, messageId);
  if (!message) return fail('That message no longer exists.');
  const account = text(formData, 'account');
  const ref = text(formData, 'ref');
  const tail = refTail(ref) || ref;
  if (!account || !tail) return fail('Pick the account and confirm the reference.');
  const added = await addMapping(session.user.id, 'account_ref', tail, { account });
  // Already remembered is fine here: the point is to read the message again.
  if (!added.ok && !added.duplicate) return fail(added.error);
  const result = await processMessage(messageId, { force: true });
  revalidatePath('/capture');
  revalidatePath('/capture/rules');
  return { ok: true, notice: `Remembered. ${result.message}` };
}

const manualSchema = z.object({
  type: z.enum(['withdrawal', 'deposit', 'transfer']),
  amount: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-03-12.'),
  description: z.string().trim().min(1, 'Add a description.').max(250),
  source: z.string().trim().min(1, 'Where did the money come from?').max(200),
  destination: z.string().trim().min(1, 'Where did it go?').max(200),
  category: z.string().trim().max(100).optional(),
  currency: z.string().trim().length(3, 'Use a three-letter currency code, like USD.'),
});

export async function bookManualAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireSession();
  const messageId = text(formData, 'messageId');
  const parsed = manualSchema.safeParse({
    type: text(formData, 'type'),
    amount: text(formData, 'amount'),
    date: text(formData, 'date'),
    description: text(formData, 'description'),
    source: text(formData, 'source'),
    destination: text(formData, 'destination'),
    category: text(formData, 'category'),
    currency: text(formData, 'currency'),
  });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Check the fields.');
  const amount = normaliseAmount(parsed.data.amount);
  if (!amount) return fail('That amount does not look right.');
  const candidate: Candidate = {
    type: parsed.data.type,
    amount,
    currency: parsed.data.currency.toUpperCase(),
    date: parsed.data.date,
    description: parsed.data.description,
    source: parsed.data.source,
    destination: parsed.data.destination,
    category: parsed.data.category || null,
    budget: null,
    tags: ['capture'],
    accountRef: null,
    balanceAfter: null,
    externalRef: null,
  };
  const result = await bookManual(session.user.id, messageId, candidate);
  revalidatePath('/capture');
  return result.status === 'booked' ? { ok: true, notice: result.message } : fail(result.message);
}
