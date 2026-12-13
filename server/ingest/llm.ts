import 'server-only';
import { guardedFetch } from '@/server/firefly/guarded-fetch';
import { resolveAndCheck, normaliseBaseUrl } from '@/server/firefly/url-guard';
import {
  extractJson,
  readModelAnswer,
  redactForModel,
  systemPrompt,
  userPrompt,
} from '@/lib/ingest/extract';
import type { Extracted } from '@/lib/ingest/types';
import { logger } from '@/lib/logger';

/**
 * The language-model providers Capture can read with.
 *
 *   ollama     — a model you run yourself (`/api/chat`). Nothing leaves your network.
 *   openai     — anything that speaks the OpenAI chat-completions dialect: OpenAI itself,
 *                OpenRouter, Groq, LM Studio, vLLM, llama.cpp's server…
 *   anthropic  — Claude, through the Messages API.
 *
 * A provider is only ever called from the server, with the user's own key. The browser never
 * sees it, and a base URL a user typed goes through the same SSRF guard as a Firefly address.
 */

export const PROVIDERS = ['ollama', 'openai', 'anthropic'] as const;
export type Provider = (typeof PROVIDERS)[number];

export interface AiConfig {
  provider: Provider;
  baseUrl: string | null;
  model: string;
  apiKey: string | null;
  sendBalance: boolean;
}

export const PROVIDER_INFO: Record<
  Provider,
  {
    label: string;
    blurb: string;
    defaultModel: string;
    defaultBaseUrl: string | null;
    needsKey: boolean;
    local: boolean;
  }
> = {
  ollama: {
    label: 'Ollama',
    blurb: 'A model on your own machine or network. Messages never leave it.',
    defaultModel: 'qwen3:8b',
    defaultBaseUrl: 'http://localhost:11434',
    needsKey: false,
    local: true,
  },
  openai: {
    label: 'OpenAI-compatible',
    blurb: 'OpenAI, OpenRouter, Groq, LM Studio, vLLM — anything with a chat-completions endpoint.',
    defaultModel: 'gpt-4.1-mini',
    defaultBaseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    local: false,
  },
  anthropic: {
    label: 'Anthropic Claude',
    blurb: 'Claude through the Messages API. Small, fast models are plenty for reading an SMS.',
    defaultModel: 'claude-haiku-5-5',
    defaultBaseUrl: null,
    needsKey: true,
    local: false,
  },
};

const TIMEOUT_MS = 30_000;

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await guardedFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: 'manual',
      cache: 'no-store',
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      throw new ModelError(
        `The model server answered ${response.status}.`,
        response.status,
        detail,
      );
    }
    return await response.json();
  } catch (error) {
    if (error instanceof ModelError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ModelError(`No answer from the model within ${TIMEOUT_MS / 1000} seconds.`, 0);
    }
    throw new ModelError(
      'Could not reach the model server.',
      0,
      error instanceof Error ? error.message : '',
    );
  } finally {
    clearTimeout(timer);
  }
}

export class ModelError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detail = '',
  ) {
    super(message);
  }
  /** Worth trying again later: the server was busy, down or slow — not a wrong key or model name. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

async function guarded(base: string): Promise<string> {
  const normalised = normaliseBaseUrl(base);
  await resolveAndCheck(normalised);
  return normalised;
}

/** Ask the configured model for a raw text answer. */
async function complete(config: AiConfig, system: string, user: string): Promise<string> {
  switch (config.provider) {
    case 'ollama': {
      const base = await guarded(config.baseUrl ?? PROVIDER_INFO.ollama.defaultBaseUrl!);
      const data = (await post(
        `${base}/api/chat`,
        {},
        {
          model: config.model,
          stream: false,
          think: false,
          format: 'json',
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          options: { temperature: 0.1, num_predict: 512 },
        },
      )) as { message?: { content?: string } };
      return data.message?.content ?? '';
    }
    case 'openai': {
      const base = await guarded(config.baseUrl ?? PROVIDER_INFO.openai.defaultBaseUrl!);
      const headers: Record<string, string> = config.apiKey
        ? { authorization: `Bearer ${config.apiKey}` }
        : {};
      const body = {
        model: config.model,
        temperature: 0,
        max_tokens: 512,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      };
      let data: { choices?: { message?: { content?: string } }[] };
      try {
        data = (await post(`${base}/chat/completions`, headers, {
          ...body,
          response_format: { type: 'json_object' },
        })) as typeof data;
      } catch (error) {
        // Some compatible servers reject response_format; the prompt already insists on JSON.
        if (error instanceof ModelError && error.status === 400) {
          data = (await post(`${base}/chat/completions`, headers, body)) as typeof data;
        } else throw error;
      }
      return data.choices?.[0]?.message?.content ?? '';
    }
    case 'anthropic': {
      const data = (await post(
        `${config.baseUrl ? await guarded(config.baseUrl) : 'https://api.anthropic.com'}/v1/messages`,
        { 'x-api-key': config.apiKey ?? '', 'anthropic-version': '2023-06-01' },
        {
          model: config.model,
          max_tokens: 512,
          temperature: 0,
          system,
          messages: [{ role: 'user', content: user }],
        },
      )) as { content?: { type: string; text?: string }[] };
      return data.content?.find((block) => block.type === 'text')?.text ?? '';
    }
  }
}

/** Read one message with the model. Returns null when it found no transaction. */
export async function extractWithModel(
  config: AiConfig,
  sms: string,
  hints: readonly string[] = [],
): Promise<Extracted | null> {
  const safe = redactForModel(sms, { keepBalance: config.sendBalance });
  const reply = await complete(config, systemPrompt(hints), userPrompt(safe));
  const parsed = readModelAnswer(extractJson(reply));
  if (!parsed)
    logger.info({ provider: config.provider }, 'Capture: the model found no transaction');
  return parsed;
}

/** For the settings page: does this provider answer, and does it understand the task? */
export async function testModel(
  config: AiConfig,
): Promise<{ ok: true; ms: number; sample: Extracted | null } | { ok: false; error: string }> {
  const started = Date.now();
  try {
    const sample = await extractWithModel(
      config,
      'Your card ending 1234 spent USD 12.50 at CORNER CAFE on 12-Mar-2026 18:45. Balance: USD 480.00',
    );
    return { ok: true, ms: Date.now() - started, sample };
  } catch (error) {
    if (error instanceof ModelError) {
      const hint =
        error.status === 401 || error.status === 403
          ? ' Check the API key.'
          : error.status === 404
            ? ' Check the model name and address.'
            : '';
      return { ok: false, error: `${error.message}${hint}` };
    }
    return { ok: false, error: error instanceof Error ? error.message : 'Something went wrong.' };
  }
}
