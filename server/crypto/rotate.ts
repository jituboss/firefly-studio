import { and, eq, isNotNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import * as schema from '@/server/db/schema';
import { isSealedWithCurrentKey, open, seal, type SealedValue } from '.';
import { sealContext } from './contexts';

/**
 * E23-05 — re-wrap every sealed column under the current APP_ENCRYPTION_KEY.
 *
 * Safe to run while the app is serving: each row is updated only if its
 * ciphertext is still the one that was read, so a concurrent write wins (and is
 * already under the current key). Running it again changes nothing.
 */

interface Target {
  name: string;
  table: PgTable;
  id: PgColumn;
  /** What the derivation context is built from. */
  owner: PgColumn;
  columns: [ciphertext: string, nonce: string, authTag: string];
  context: (owner: string) => string;
  /** The key-version column, when it is not `keyVersion`. */
  version?: string;
}

const {
  fireflyConnections: connections,
  mfaCredentials: mfa,
  managedFireflyUsers: managed,
  ingestMessages: messages,
  userAiSettings: ai,
  connectionWatermarks: hooks,
} = schema;

export const TARGETS: Target[] = [
  {
    name: 'Firefly tokens',
    table: connections,
    id: connections.id,
    owner: connections.id,
    columns: ['tokenCiphertext', 'tokenNonce', 'tokenAuthTag'],
    context: sealContext.connectionToken,
  },
  {
    name: 'two-factor secrets',
    table: mfa,
    id: mfa.id,
    owner: mfa.id,
    columns: ['secretCiphertext', 'secretNonce', 'secretAuthTag'],
    context: () => sealContext.mfaSecret,
  },
  {
    name: 'managed Firefly passwords',
    table: managed,
    id: managed.id,
    owner: managed.id,
    columns: ['passwordCiphertext', 'passwordNonce', 'passwordAuthTag'],
    context: sealContext.managedPassword,
  },
  {
    name: 'Capture messages',
    table: messages,
    id: messages.id,
    owner: messages.id,
    columns: ['rawCiphertext', 'rawNonce', 'rawAuthTag'],
    context: sealContext.ingestMessage,
  },
  {
    name: 'AI provider keys',
    table: ai,
    id: ai.userId,
    owner: ai.userId,
    columns: ['keyCiphertext', 'keyNonce', 'keyAuthTag'],
    context: sealContext.aiKey,
  },
  {
    name: 'Firefly webhook secrets',
    table: hooks,
    id: hooks.connectionId,
    owner: hooks.connectionId,
    columns: ['webhookSecretCiphertext', 'webhookSecretNonce', 'webhookSecretAuthTag'],
    version: 'webhookKeyVersion',
    context: sealContext.webhookSecret,
  },
];

export interface RotationResult {
  name: string;
  /** Already under the current key. */
  current: number;
  /** Under the previous key: re-wrapped, or waiting to be in a dry run. */
  old: number;
  /** Opens with neither key. Left untouched. */
  unreadable: number;
}

export async function rotateEncryptionKey(
  db: NodePgDatabase<typeof schema>,
  { dryRun = false } = {},
): Promise<RotationResult[]> {
  const results: RotationResult[] = [];

  for (const target of TARGETS) {
    const fields = target.table as unknown as Record<string, PgColumn>;
    const [ciphertext, nonce, authTag] = target.columns.map((key) => fields[key]!);
    const rows = await db
      .select({
        id: target.id,
        owner: target.owner,
        ciphertext: ciphertext!,
        nonce: nonce!,
        authTag: authTag!,
        keyVersion: fields[target.version ?? 'keyVersion']!,
      })
      .from(target.table)
      .where(isNotNull(ciphertext!));

    const result = { name: target.name, current: 0, old: 0, unreadable: 0 };
    for (const row of rows) {
      const sealed = row as unknown as SealedValue;
      // A half-written row (empty placeholder) holds nothing to rotate.
      if (!sealed.ciphertext && !sealed.authTag) continue;

      const context = target.context(String(row.owner));
      if (isSealedWithCurrentKey(sealed, context)) {
        result.current += 1;
        continue;
      }

      let plaintext: string;
      try {
        plaintext = open(sealed, context);
      } catch {
        result.unreadable += 1;
        continue;
      }
      result.old += 1;
      if (dryRun) continue;

      const next = seal(plaintext, context);
      await db
        .update(target.table)
        .set({
          [target.columns[0]]: next.ciphertext,
          [target.columns[1]]: next.nonce,
          [target.columns[2]]: next.authTag,
          [target.version ?? 'keyVersion']: next.keyVersion,
        })
        .where(and(eq(target.id, row.id), eq(ciphertext!, sealed.ciphertext)));
    }
    results.push(result);
  }

  return results;
}
