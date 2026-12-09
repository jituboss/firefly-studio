import 'server-only';
import { appVersion } from '@/server/version';
import { SCOPE_INFO } from '@/lib/agent/scopes';
import { ok } from '@/lib/agent/envelope';
import type { AgentContext } from '../context';
import { done } from './shared';

/** Needs no scope and shows only this token's own source: the cheapest honest "is it working". */
export async function me(ctx: AgentContext) {
  const connection = await ctx.connection().catch(() => null);
  const s = ctx.settings;
  const can = s.scopes.map((scope) => SCOPE_INFO[scope].label);
  return done(
    ok(
      `Connected as “${ctx.label}”. This token can: ${can.length ? can.join(', ') : 'nothing yet'}.${
        connection ? '' : ' Studio has no working connection to Firefly right now.'
      }`,
      {
        agent: ctx.label,
        scopes: s.scopes,
        window_days: s.windowDays,
        amount_ceiling: s.amountCeiling,
        plain_notes: s.plainNotes,
        rate_limit_per_minute: s.perMinute,
        default_account: s.defaultAccount,
        adjust_mode: s.adjustMode,
        firefly: connection
          ? { connection: connection.label, primary_currency: connection.primaryCurrency }
          : null,
        studio_version: appVersion(),
        api_version: 'v1',
      },
    ),
  );
}
