/**
 * Turning "what this is about" into a category name that is the user's own.
 *
 * Two kinds of input arrive here, and they are not equally trustworthy:
 *
 *  - *trusted*: text the user typed — a rule's `category`, a payee alias's category. If nothing
 *    else matches it is kept exactly as written, because they meant it.
 *  - *untrusted*: a pack's concept key, or anything a template or model produced. It is only used
 *    if it maps to a category the user has declared or already keeps in Firefly. The engine never
 *    invents a category from this.
 */

import { conceptOf, namesFor, type Concept } from './concepts';
import type { CompiledMappings } from './mappings';
import type { Directory } from './types';

export interface CategoryChoice {
  name: string | null;
  /** One line for the trace. */
  why: string;
}

function fromConcept(
  concept: Concept,
  mappings: CompiledMappings,
  directory: Directory | null,
): CategoryChoice | null {
  const bound = mappings.categories.find((c) => c.concept === concept.key);
  if (bound)
    return { name: bound.name, why: `your category “${bound.name}” stands for ${concept.key}` };

  if (directory) {
    const wanted = new Set(namesFor(concept));
    for (const existing of directory.category) {
      if (wanted.has(existing.toLowerCase())) {
        return { name: existing, why: `“${existing}” already exists in Firefly` };
      }
    }
  }
  return null;
}

export function resolveCategory(
  raw: string | null | undefined,
  trusted: boolean,
  mappings: CompiledMappings,
  directory: Directory | null,
): CategoryChoice {
  const value = (raw ?? '').trim();
  if (!value) return { name: null, why: 'nothing suggested one' };
  const lower = value.toLowerCase();
  const concept = conceptOf(value);

  const declared = () => {
    const row = mappings.categories.find((c) => c.names.has(lower));
    return row ? { name: row.name, why: `matches your category “${row.name}”` } : null;
  };
  const existing = () => {
    if (!directory) return null;
    for (const name of directory.category) {
      if (name.toLowerCase() === lower) return { name, why: `“${name}” already exists in Firefly` };
    }
    return null;
  };
  const viaConcept = () => (concept ? fromConcept(concept, mappings, directory) : null);

  if (trusted) {
    return (
      declared() ??
      existing() ??
      viaConcept() ?? { name: value, why: 'kept as written in your rule' }
    );
  }
  const hit = viaConcept() ?? declared() ?? existing();
  if (hit) return hit;
  return {
    name: null,
    why: concept
      ? `no category of yours stands for “${concept.label}” — add a category rule, or the starter categories`
      : `“${value}” is not one of your categories`,
  };
}
