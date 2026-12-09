/**
 * Presets: profiles the app ships so a new setup is one click instead of a blank page.
 *
 * They are ordinary rules — once added they are rows the user can edit or delete, and nothing
 * about them is hidden in code. A pack can offer presets of its own; the registry lists both.
 */

import { CONCEPTS } from './concepts';
import type { CaptureProfile } from './profile';

export interface Preset {
  id: string;
  label: string;
  description: string;
  profile: CaptureProfile;
}

/** One category per concept, named in plain English. Rename any of them afterwards. */
export const STARTER_CATEGORIES: Preset = {
  id: 'starter-categories',
  label: 'Starter categories',
  description:
    'A sensible set of everyday categories (Food & Dining, Groceries, Utilities…). Recognised merchants and keywords are filed under them. Rename or delete any afterwards.',
  profile: {
    version: 1,
    name: 'Starter categories',
    mappings: CONCEPTS.map((concept) => ({
      kind: 'category' as const,
      pattern: concept.label,
      value: { concept: concept.key },
      enabled: true,
    })),
  },
};

export const PRESETS: readonly Preset[] = [STARTER_CATEGORIES];

export const presetById = (id: string): Preset | null => PRESETS.find((p) => p.id === id) ?? null;
