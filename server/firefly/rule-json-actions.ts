'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireSession } from '@/server/auth/session';
import { fireflyWrite, FireflyRequestError } from './api';
import { getRule, getRules } from './queries';
import { freeTitle, parseRuleJson, ruleToJson, type RuleDocument } from '@/lib/rule-json';
import type { Rule } from './types';

/**
 * A copy or an import always arrives switched off: a rule nobody has read yet
 * must not start changing transactions.
 */
async function create(rule: RuleDocument, groupId: string): Promise<string> {
  const existing = await getRules();
  const taken = new Set(existing.data.map((entry) => entry.attributes.title.toLowerCase()));
  const created = await fireflyWrite<{ data: Rule }>('/v1/rules', 'POST', {
    ...rule,
    title: freeTitle(rule.title, taken),
    description: rule.description ?? null,
    triggers: rule.triggers.map((row) => ({ ...row, value: row.value ?? '' })),
    actions: rule.actions.map((row) => ({ ...row, value: row.value ?? '' })),
    rule_group_id: groupId,
    active: false,
  });
  revalidatePath('/rules');
  return created.data.id;
}

export async function duplicateRuleAction(formData: FormData): Promise<void> {
  await requireSession();
  const id = String(formData.get('id') ?? '');
  if (!/^\d+$/.test(id)) return;
  const { attributes } = (await getRule(id)).data;
  const rule = parseRuleJson(ruleToJson(attributes));
  // A keyword this app does not know would be lost in the copy, so none is made.
  if (!rule) return;
  const copy = { ...rule, title: `${rule.title} (copy)`.slice(0, 100) };
  redirect(`/rules/${await create(copy, attributes.rule_group_id)}?tab=edit`);
}

export async function importRuleAction(
  _prev: { error?: string },
  formData: FormData,
): Promise<{ error?: string }> {
  await requireSession();
  const rule = parseRuleJson(String(formData.get('json') ?? '').slice(0, 100_000));
  const groupId = String(formData.get('rule_group_id') ?? '');
  if (!rule) return { error: 'That is not a rule exported from Firefly Studio.' };
  if (!/^\d+$/.test(groupId)) return { error: 'Pick a group for this rule.' };

  let id: string;
  try {
    id = await create(rule, groupId);
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }
  redirect(`/rules/${id}?tab=edit`);
}
