/**
 * The registry. Order matters: a pack earlier in the list is asked first, so regional packs sit
 * before the language-level one.
 */

import type { Extracted, PairTag } from '../types';
import { BD_PACK } from './bd';
import { GLOBAL_PACK } from './global';
import type { Pack, PackPair } from './types';

export const PACKS: readonly Pack[] = [BD_PACK, GLOBAL_PACK];

export const PACK_IDS: readonly string[] = PACKS.map((p) => p.id);

/**
 * The packs a source has switched on. A source that never chose (`undefined`) gets all of them —
 * that is what every source created before packs existed expects.
 */
export function activePacks(ids: readonly string[] | null | undefined): Pack[] {
  if (!ids) return [...PACKS];
  const wanted = new Set(ids);
  return PACKS.filter((p) => wanted.has(p.id));
}

export interface TemplateRead {
  id: string;
  label: string;
  pack: string;
  data: Extracted;
}

/** The first template, in any active pack, that reads this message. */
export function readWithTemplates(
  text: string,
  packs: readonly Pack[] = PACKS,
): TemplateRead | null {
  for (const pack of packs) {
    for (const template of pack.templates) {
      const data = template.read(text);
      if (data && data.amount) {
        return { id: template.id, label: template.label, pack: pack.id, data };
      }
    }
  }
  return null;
}

/** The pair definition a held message refers to, from whichever active pack declares it. */
export function findPair(packs: readonly Pack[], id: string): PackPair | null {
  for (const pack of packs) {
    const hit = pack.pairs?.find((pair) => pair.id === id);
    if (hit) return hit;
  }
  return null;
}

/** Which half of a pair this message is, asking each active pack in order. */
export function classifyPair(
  text: string,
  read: Extracted,
  packs: readonly Pack[] = PACKS,
): PairTag | null {
  for (const pack of packs) {
    for (const pair of pack.pairs ?? []) {
      const hit = pair.classify(text, read);
      if (hit && pair.roles.includes(hit.role)) return { id: pair.id, ...hit };
    }
  }
  return null;
}

export type { Pack, PackPair } from './types';

/** What the picker shows: no functions, safe to hand to a client component. */
export const PACK_INFO = PACKS.map(({ id, label, region, description, version }) => ({
  id,
  label,
  region,
  description,
  version,
}));
