import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileMappings, EMPTY_MAPPINGS } from '@/lib/ingest/mappings';
import { activePacks, PACKS, PACK_IDS } from '@/lib/ingest/packs';
import { parseProfile, buildProfile } from '@/lib/ingest/profile';
import { PRESETS, presetById } from '@/lib/ingest/presets';
import { CONCEPT_KEYS, CONCEPTS } from '@/lib/ingest/concepts';
import { runPipeline, type PipelineContext } from '@/lib/ingest/pipeline';
import { validateMapping } from '@/lib/ingest/mappings';
import { DEFAULT_POLICY, type Directory, type Mapping } from '@/lib/ingest/types';

/**
 * The promise Capture makes: the engine is generic, packs hold facts about the world, and
 * everything personal is a rule the user owns. These tests keep that true.
 */

const directory: Directory = {
  asset: new Set(['Main']),
  expense: new Set(),
  revenue: new Set(),
  liability: new Set(),
  budget: new Set(),
  category: new Set(),
  card: new Set(),
};

const bare: PipelineContext = {
  mappings: EMPTY_MAPPINGS,
  packs: [],
  policy: { ...DEFAULT_POLICY, defaultAccount: 'Main' },
  directory,
  today: { y: 2026, m: 8, d: 4 },
  primaryCurrency: 'USD',
};

const BD_SMS =
  'Payment of Tk 1,083.00 to FOODPANDA BANGLADESH LIMITED is successful. Balance Tk 4,172.12. TrxID DGU7W1012L at 30/07/2026 22:38';

describe('the engine on its own', () => {
  it('reads nothing without a pack, and does not guess', async () => {
    const outcome = await runPipeline(BD_SMS, bare);
    expect(outcome.kind).toBe('needs_input');
  });

  it('never invents a category, a budget or an account from a model’s answer', async () => {
    const outcome = await runPipeline('Spent USD 12.50 at Corner Cafe', {
      ...bare,
      extract: async () => ({
        kind: 'purchase',
        type: 'withdrawal',
        amount: '12.50',
        currency: 'USD',
        counterparty: 'Corner Cafe',
        category: 'Eating Out',
        accountHint: 'Some Bank Gold',
      }),
    });
    expect(outcome.kind).toBe('candidate');
    if (outcome.kind !== 'candidate') return;
    expect(outcome.candidate.category).toBeNull();
    expect(outcome.candidate.budget).toBeNull();
    expect(outcome.candidate.source).toBe('Main');
    expect(outcome.candidate.destination).toBe('Fallback');
  });
});

describe('packs', () => {
  it('a source that never chose packs reads with all of them; one that chose reads with its own', () => {
    expect(activePacks(undefined).map((p) => p.id)).toEqual(PACK_IDS);
    expect(activePacks(['global']).map((p) => p.id)).toEqual(['global']);
    expect(activePacks([])).toEqual([]);
  });

  it('switching the Bangladesh pack on makes the same message readable', async () => {
    const outcome = await runPipeline(BD_SMS, { ...bare, packs: PACKS });
    expect(outcome.kind === 'candidate' || outcome.kind === 'needs_input').toBe(true);
    if (outcome.kind === 'needs_input') {
      expect(outcome.parser).toMatch(/^template:/);
    }
  });

  it('every pack concept is one the engine knows', () => {
    for (const pack of PACKS) {
      for (const k of pack.keywords ?? []) expect(CONCEPT_KEYS).toContain(k.concept);
      for (const concept of Object.values(pack.payees?.concept ?? {})) {
        expect(CONCEPT_KEYS).toContain(concept);
      }
      if (pack.walletTopup) expect(CONCEPT_KEYS).toContain(pack.walletTopup.concept);
    }
  });

  it('every pack example is read by that pack', async () => {
    for (const pack of PACKS) {
      for (const example of pack.examples ?? []) {
        const outcome = await runPipeline(example.text, { ...bare, packs: [pack] });
        expect(outcome.kind, `${pack.id}: ${example.label}`).not.toBe('skip');
        if (outcome.kind === 'needs_input') expect(outcome.parser).toMatch(/^template:/);
      }
    }
  });
});

describe('profiles and presets', () => {
  it('every shipped preset validates row by row', () => {
    expect(PRESETS.length).toBeGreaterThan(0);
    for (const preset of PRESETS) {
      for (const row of preset.profile.mappings) {
        const check = validateMapping(row.kind, row.pattern, row.value);
        expect(check.ok, `${preset.id}: ${row.pattern}`).toBe(true);
      }
    }
  });

  it('starter categories bind every concept to a name', () => {
    const starter = presetById('starter-categories')!;
    const compiled = compileMappings(
      starter.profile.mappings.map((m, i) => ({ id: String(i), enabled: true, ...m }) as Mapping),
    );
    expect(compiled.rejected).toEqual([]);
    for (const concept of CONCEPTS) {
      expect(compiled.categories.some((c) => c.concept === concept.key)).toBe(true);
    }
  });

  it('a profile survives export and import', () => {
    const exported = buildProfile({
      packs: ['global'],
      policy: { sourceTag: 'x', unknownPayee: 'create' },
      mappings: [
        { kind: 'account_ref', pattern: '1234', value: { account: 'Main' }, enabled: true },
        { kind: 'keyword', pattern: 'tyre', value: { category: 'Vehicle' }, enabled: false },
      ],
    });
    const read = parseProfile(JSON.parse(JSON.stringify(exported)));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.profile.packs).toEqual(['global']);
    expect(read.profile.policy?.unknownPayee).toBe('create');
    expect(read.profile.mappings).toHaveLength(2);
    expect(read.profile.mappings[1]?.enabled).toBe(false);
  });

  it('rejects what is not a profile, and counts rows it cannot read instead of failing', () => {
    expect(parseProfile({ nope: true }).ok).toBe(false);
    expect(parseProfile('text').ok).toBe(false);
    const read = parseProfile({
      version: 1,
      mappings: [
        { kind: 'account_ref', pattern: '1', value: { account: 'A' } },
        { kind: 'bogus' },
        7,
      ],
    });
    expect(read.ok && read.invalid).toBe(2);
  });
});

/*
 * A guard, not a style rule: names of banks, brands and countries belong in a pack, and
 * categories and accounts belong to the user. If one of these words shows up in engine code the
 * product has quietly become single-region again.
 */
describe('no region or person baked into the engine', () => {
  const BANNED = /\b(bkash|nagad|bangladesh\w*|dhaka|ebl|mtb|lankabangla|eastern bank|taka|dps)\b/i;
  const ROOTS = ['lib/ingest', 'server/ingest', 'components/capture', 'app/(app)/capture'];
  /** Folders and files whose job is to hold regional facts. */
  const ALLOWED = [
    /lib\/ingest\/packs\//,
    // currency words and symbols are the world's, not one region's
    /lib\/ingest\/amount\.ts$/,
    /lib\/ingest\/filters\.ts$/,
    // corporate-suffix noise words ("limited", "ltd", place names) — a no-op outside the region
    /lib\/ingest\/canon\.ts$/,
  ];

  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
    });
  }

  it('finds none', () => {
    const hits: string[] = [];
    for (const root of ROOTS) {
      for (const file of files(join(process.cwd(), root))) {
        const rel = file.slice(process.cwd().length + 1);
        if (ALLOWED.some((rx) => rx.test(rel))) continue;
        readFileSync(file, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            if (BANNED.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`);
          });
      }
    }
    expect(hits).toEqual([]);
  });
});

describe('regex safety', () => {
  it('rejects nested quantifiers that backtrack catastrophically', async () => {
    const { isCatastrophic, safeRegex } = await import('@/lib/ingest/filters');
    for (const bad of ['(a+)+', '(a*)*b', '(.+)+$', '(\\d+)*x', '(a|b+)+', '(x+){2,}']) {
      expect(isCatastrophic(bad), bad).toBe(true);
      expect(safeRegex(bad), bad).toBeNull();
    }
  });

  it('accepts the ordinary shapes rules are made of', async () => {
    const { isCatastrophic, safeRegex } = await import('@/lib/ingest/filters');
    for (const ok of ['(?:\\.\\d+)?', 'shop\\s+\\d+', '(?:uber|lyft)', 'a+b*', '\\bcafe\\b']) {
      expect(isCatastrophic(ok), ok).toBe(false);
      expect(safeRegex(ok), ok).not.toBeNull();
    }
    expect(safeRegex('x'.repeat(401))).toBeNull();
  });
});

describe('demo', () => {
  it('refuses capture so no phone or model can be wired to the shared account', async () => {
    const { isDemoAllowed, DEMO_REFUSAL } = await import('@/lib/demo');
    expect(DEMO_REFUSAL.capture).toMatch(/demo/i);
    expect(isDemoAllowed('capture')).toBe(false);
  });
});
