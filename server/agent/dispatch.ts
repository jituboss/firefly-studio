import 'server-only';
import type { ZodError } from 'zod';
import { consumeRateLimit } from '@/server/auth/rate-limit';
import { recordAudit } from '@/server/audit';
import { FireflyRequestError } from '@/server/firefly/client';
import { logger } from '@/lib/logger';
import {
  httpStatusFor,
  refused,
  TRANSIENT,
  type Envelope,
  type EnvelopeBody,
} from '@/lib/agent/envelope';
import { hasScope } from '@/lib/agent/scopes';
import { schemas, toolDef, type ToolName } from '@/lib/agent/tools';
import type { TraceStep } from '@/lib/ingest/types';
import { beginCall, finishCall, forgetCall, requestHash } from './calls';
import { buildContext, ConnectionGone, ownerOf, type AgentContext } from './context';
import { findAgentByToken, touchAgent } from './sources';
import { handlers } from './handlers';

/**
 * The one door. REST and MCP both end up here, so authentication, scopes, rate limits,
 * idempotency, auditing and error mapping are written once and cannot differ between them.
 */

export interface HandlerOut {
  body: EnvelopeBody;
  /** How Studio read it, kept with the call for the owner to see. */
  trace?: TraceStep[];
}

export interface DispatchInput {
  authorization: string | null;
  tool: string;
  raw: unknown;
  idempotencyKey: string | null;
  origin: string;
  via: 'rest' | 'mcp';
}

export interface DispatchResult {
  status: number;
  envelope: Envelope;
  headers: Record<string, string>;
}

const KEY = /^[A-Za-z0-9_.:\-]{1,120}$/;

const bare = (
  status: number,
  body: EnvelopeBody,
  headers: Record<string, string> = {},
): DispatchResult => ({
  status,
  envelope: { trace_id: 'none', ...body } as Envelope,
  headers,
});

export async function dispatch(input: DispatchInput): Promise<DispatchResult> {
  const started = Date.now();
  const token = /^Bearer\s+(.+)$/i.exec(input.authorization ?? '')?.[1]?.trim();
  const source = token ? await findAgentByToken(token) : null;
  if (!source) {
    return bare(
      401,
      refused('unauthorized', 'This token is not valid. It may have been revoked.'),
      {
        'www-authenticate': 'Bearer realm="firefly-studio-agent"',
      },
    );
  }

  const owner = await ownerOf(source.userId);
  if (!owner) {
    return bare(403, refused('unauthorized', 'The account behind this token is not active.'));
  }
  if (owner.isDemo) {
    return bare(403, refused('demo_account', 'Agents are switched off for the demo account.'));
  }
  if (source.status === 'paused') {
    return bare(
      403,
      refused('source_paused', 'This agent has been paused by its owner. Nothing was done.'),
    );
  }

  const def = toolDef(input.tool);
  if (!def) {
    return bare(
      404,
      refused('unknown_tool', `There is no tool called “${input.tool.slice(0, 40)}”.`),
    );
  }
  const name = def.name as ToolName;

  const ctxProbe = buildContext(source, owner.timezone, 'pending', input.origin);
  if (!hasScope(ctxProbe.settings, def.scope)) {
    return bare(
      403,
      refused(
        'forbidden_scope',
        `This token is not allowed to use “${name}”. The owner can grant the “${def.scope}” scope on the Agents page.`,
      ),
    );
  }

  const limit = await consumeRateLimit(`agent:${source.id}`, ctxProbe.settings.perMinute, 60_000);
  if (!limit.allowed) {
    return bare(
      429,
      refused(
        'rate_limited',
        `Too many requests. Try again in ${limit.retryAfterSeconds} seconds.`,
      ),
      { 'retry-after': String(limit.retryAfterSeconds) },
    );
  }

  const key = input.idempotencyKey?.trim() || null;
  if (key && !KEY.test(key)) {
    return bare(
      422,
      refused('invalid_input', 'Idempotency-Key must be 1–120 letters, digits or _ . : -'),
    );
  }

  const parsed = schemas[name].safeParse(input.raw ?? {});
  if (!parsed.success) {
    const reasons = (parsed.error as ZodError).issues
      .slice(0, 6)
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`);
    return bare(422, refused('invalid_input', 'The input was not valid. See reasons.', reasons));
  }

  const hash = requestHash(name, parsed.data);
  const call = await beginCall({
    userId: source.userId,
    sourceId: source.id,
    tool: name,
    key: def.mutates ? key : null,
    hash,
    via: input.via,
  });

  if (call.existing) {
    const earlier = call.existing;
    if (earlier.requestHash !== hash) {
      return bare(
        409,
        refused(
          'idempotency_conflict',
          'That Idempotency-Key was already used with different input.',
        ),
      );
    }
    if (earlier.status === 'running') {
      return bare(409, refused('in_progress', 'The first call with this key is still running.'));
    }
    if (earlier.envelope) {
      const envelope = { ...(earlier.envelope as unknown as Envelope), replayed: true };
      return { status: earlier.httpStatus ?? 200, envelope, headers: {} };
    }
  }
  const callId = call.id!;

  await touchAgent(source.id);
  const ctx: AgentContext = buildContext(source, owner.timezone, callId, input.origin);

  let out: HandlerOut;
  try {
    const run = handlers[name] as (ctx: AgentContext, input: unknown) => Promise<HandlerOut>;
    out = await run(ctx, parsed.data);
  } catch (error) {
    out = { body: failure(error, callId) };
  }

  const envelope: Envelope = { trace_id: callId, ...out.body } as Envelope;
  const status = httpStatusFor(envelope);
  const transient = !!envelope.error && TRANSIENT.has(envelope.error.code);

  if (transient && key) await forgetCall(callId);
  else
    await finishCall(callId, {
      envelope,
      httpStatus: status,
      durationMs: Date.now() - started,
      trace: out.trace as unknown as Record<string, unknown>[] | undefined,
    });

  if (def.mutates) {
    void recordAudit({
      userId: source.userId,
      action: `agent.${name}`,
      entity: 'agent_source',
      entityId: source.id,
      metadata: {
        callId,
        status: envelope.status,
        code: envelope.error?.code ?? null,
        via: input.via,
      },
    });
  }
  return { status, envelope, headers: {} };
}

/** Anything a handler throws becomes an answer; internals never leak. */
function failure(error: unknown, callId: string): EnvelopeBody {
  if (error instanceof ConnectionGone) {
    return refused(
      'firefly_unreachable',
      'Studio has no working connection to Firefly for this agent.',
    );
  }
  if (error instanceof FireflyRequestError) {
    const down = ['unreachable', 'timeout', 'server_error'].includes(error.code);
    return down
      ? refused(
          'firefly_unreachable',
          'Firefly did not answer. Nothing was changed; try again shortly.',
        )
      : refused('invalid_input', `Firefly refused that: ${error.message}`);
  }
  logger.error({ err: error, callId }, 'Agent call crashed');
  return refused('internal', 'Something went wrong inside Studio. Nothing was reported as done.');
}
