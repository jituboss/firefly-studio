import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { getEnv } from '@/lib/env';
import { rotateEncryptionKey } from '@/server/crypto/rotate';
import * as schema from '@/server/db/schema';

/**
 * E23-05 — `node dist/rotate-key.cjs [--check]`. See docs/KEY_ROTATION.md.
 *
 * `--check` only counts. The exit code is 1 while anything still needs the
 * previous key or opens with neither, so it can gate removing the old key.
 * Uses its own pool: `server/db` would pull the logger's worker into the bundle.
 */
async function main() {
  const dryRun = process.argv.includes('--check');
  const pool = new Pool({ connectionString: getEnv().DATABASE_URL, max: 1 });

  try {
    const results = await rotateEncryptionKey(drizzle(pool, { schema }), { dryRun });
    for (const { name, current, old, unreadable } of results) {
      console.log(
        `${name.padEnd(26)} current ${current}  ${dryRun ? 'old' : 're-wrapped'} ${old}  unreadable ${unreadable}`,
      );
    }
    const unreadable = results.reduce((sum, r) => sum + r.unreadable, 0);
    const pending = dryRun ? results.reduce((sum, r) => sum + r.old, 0) : 0;
    if (unreadable + pending > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
