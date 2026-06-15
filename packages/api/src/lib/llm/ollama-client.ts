/**
 * Ollama LLM client — speaks Ollama's native /api/chat protocol (NDJSON streaming).
 */
import { composeAbortSignals } from '../../modules/task/engine/tool/abort-signals';
import { fetchWithRetry } from './fetch-with-retry';
import { createKeyPool } from './key-pool';
import type {
  ChatParams,
  ChatResponse,
  LLMClient,
  LLMMessage,
  LLMStreamEvent,
  LLMTool,
} from './types';

// ----- Ollama wire-format types -----

interface OllamaToolCall {
  type: 'function';
  function: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  images?: string[];
  thinking?: string;
  tool_calls?: OllamaToolCall[];
  tool_name?: string;
}

interface OllamaRequestBody {
  model: string;
  messages: OllamaMessage[];
  tools?: LLMTool[];
  stream: boolean;
  think?: boolean;
  options?: { temperature?: number; num_predict?: number };
}

interface OllamaChunk {
  message?: {
    role?: string;
    content?: string;
    thinking?: string;
    tool_calls?: OllamaToolCall[];
  };
  done: boolean;
  done_reason?: string | null;
  prompt_eval_count?: number;
  eval_count?: number;
}

// ----- Helpers -----

function isPrivateIPv4(h: string): boolean {
  return (
    h === '0.0.0.0' ||
    /^0\./.test(h) ||
    /^127\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^10\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)
  );
}

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase();
  const ipv4Mapped = h.replace(/^::ffff:/i, '');
  if (ipv4Mapped !== h) return isPrivateIPv4(ipv4Mapped);
  return (
    h === 'localhost' ||
    /^::1$/.test(h) ||
    /^::$/.test(h) ||
    /^fe80:/i.test(h) ||
    /^fd[0-9a-f]{2}:/i.test(h) ||
    isPrivateIPv4(h)
  );
}

async function urlToBase64(url: string, signal?: AbortSignal): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid image URL: ${url}`);
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Image URL must be http/https: ${url}`);
  }

  if (isPrivateHost(parsed.hostname)) {
    throw new Error(`Private/internal image URLs are not allowed: ${url}`);
  }

  const fetchSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
    : AbortSignal.timeout(15_000);
  const res = await fetch(url, { signal: fetchSignal });
  if (!res.ok) throw new Error(`Failed to fetch image: ${res.status} ${url}`);
  const buffer = await res.arrayBuffer();
  return Buffer.from(buffer).toString('base64');
}

function buildToolIdMap(messages: LLMMessage[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of messages) {
    if (m.role === 'assistant' && m.tool_calls) {
      for (const tc of m.tool_calls) {
        map.set(tc.id, tc.function.name);
      }
    }
  }
  return map;
}

async function buildMessages(messages: LLMMessage[], signal?: AbortSignal): Promise<OllamaMessage[]> {
  const toolIdMap = buildToolIdMap(messages);
  const result: OllamaMessage[] = [];

  for (const m of messages) {
    if (m.role === 'system') {
      result.push({ role: 'system', content: m.content });
      continue;
    }

    if (m.role === 'user') {
      if (Array.isArray(m.content)) {
        const text = m.content
          .filter((b) => b.type === 'text')
          .map((b) => (b as { type: 'text'; text: string }).text)
          .join('');
        const imageUrls = m.content
          .filter((b) => b.type === 'image')
          .map((b) => (b as { type: 'image'; source: { url: string } }).source.url);
        const msg: OllamaMessage = { role: 'user', content: text };
        if (imageUrls.length > 0) {
          try {
            msg.images = await Promise.all(imageUrls.map((url) => urlToBase64(url, signal)));
          } catch (err) {
            console.warn('ollama.buildMessages.image_fetch_failed', err);
          }
        }
        result.push(msg);
      } else {
        result.push({ role: 'user', content: m.content });
      }
      continue;
    }

    if (m.role === 'tool') {
      const toolName = toolIdMap.get(m.tool_call_id);
      if (!toolName) continue;
      const content =
        m.content.length > 100_000
          ? `${m.content.slice(0, 100_000)}\n[TRUNCATED — result exceeded 100k chars]`
          : m.content;
      result.push({ role: 'tool', content, tool_name: toolName });
      continue;
    }

    if (m.role === 'assistant') {
      const msg: OllamaMessage = { role: 'assistant', content: m.content ?? '' };
      if (m.tool_calls && m.tool_calls.length > 0) {
        msg.tool_calls = m.tool_calls.map((tc) => {
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(tc.function.arguments) as Record<string, unknown>;
          } catch {
            console.warn('ollama.buildMessages.tool_args_parse_failed', tc.function.name);
          }
          return { type: 'function', function: { name: tc.function.name, arguments: parsedArgs } };
        });
      }
      result.push(msg);
    }
  }

  return result;
}

async function buildUrl(): Promise<string> {
  const { env } = await import('@ds471/env/server');
  const base = env.OLLAMA_BASE_URL.replace(/\/+$/, '');
  return `${base}/api/chat`;
}

async function buildBody(params: ChatParams, stream: boolean): Promise<OllamaRequestBody> {
  const messages: LLMMessage[] = params.system
    ? [{ role: 'system', content: params.system }, ...params.messages]
    : params.messages;

  const body: OllamaRequestBody = {
    model: params.model,
    messages: await buildMessages(messages, params.signal),
    stream,
    options: {
      temperature: params.temperature ?? 1,
      ...(params.limits?.output ? { num_predict: params.limits.output } : {}),
    },
  };

  if (params.tools && params.tools.length > 0) {
    body.tools = params.tools;
  }

  body.think = !!params.limits?.reasoning;

  return body;
}

// ----- Key pool -----

async function parseOllamaKeys(): Promise<string[]> {
  const { env } = await import('@ds471/env/server');
  if (env.OLLAMA_API_KEY) return [env.OLLAMA_API_KEY];
  return [''];
}

// Lazy-init key pool since parseOllamaKeys is async
let ollamaPool: ReturnType<typeof createKeyPool> | null = null;

async function getPool(): Promise<ReturnType<typeof createKeyPool>> {
  if (!ollamaPool) {
    const keys = await parseOllamaKeys();
    ollamaPool = createKeyPool(keys.length > 0 ? keys : [''], 10);
  }
  return ollamaPool;
}

function buildHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  return headers;
}

// ----- Client factory -----

const CHAT_TIMEOUT_MS = 120_000;
const IDLE_TIMEOUT_MS = 300_000;

export function createOllamaClient(): LLMClient {
  async function chat(params: ChatParams): Promise<ChatResponse> {
    const pool = await getPool();
    const { key, release } = await pool.acquireKey(params.signal);
    try {
      const chatSignal = composeAbortSignals(params.signal, AbortSignal.timeout(CHAT_TIMEOUT_MS));
      const res = await fetchWithRetry(
        await buildUrl(),
        {
          method: 'POST',
          headers: buildHeaders(key),
          body: JSON.stringify(await buildBody(params, false)),
          signal: chatSignal,
        },
        'ollama',
      );

      if (!res.ok) {
        const errText = await res.text();
        console.error('ollama.chat.failed', res.status, errText.slice(0, 200));
        throw new Error(`Ollama API error: ${res.status}`);
      }

      const data = (await res.json()) as OllamaChunk;

      const textContent = data.message?.content ?? '';
      const toolCalls: Array<{ id: string; name: string; args: unknown }> = [];

      for (const tc of data.message?.tool_calls ?? []) {
        toolCalls.push({
          id: crypto.randomUUID(),
          name: tc.function.name,
          args: tc.function.arguments,
        });
      }

      return {
        content: textContent,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        usage: {
          promptTokens: data.prompt_eval_count ?? 0,
          completionTokens: data.eval_count ?? 0,
          totalTokens: (data.prompt_eval_count ?? 0) + (data.eval_count ?? 0),
        },
      };
    } finally {
      release();
    }
  }

  async function* stream(params: ChatParams): AsyncIterable<LLMStreamEvent> {
    const pool = await getPool();
    const { key, release } = await pool.acquireKey(params.signal);
    try {
      const res = await fetchWithRetry(
        await buildUrl(),
        {
          method: 'POST',
          headers: buildHeaders(key),
          body: JSON.stringify(await buildBody(params, true)),
          signal: params.signal,
        },
        'ollama',
      );

      if (!res.ok || !res.body) {
        const errText = res.body ? await res.text().catch(() => '') : '';
        console.error('ollama.stream.failed', res.status, errText.slice(0, 200));
        const msg =
          res.status === 404 || res.status === 503
            ? 'Model server unavailable. Check Ollama is running.'
            : res.status === 400
              ? 'Your request was declined due to content policy. Please rephrase your message.'
              : `Model server error (${res.status}). Try again.`;
        yield { type: 'error', message: msg };
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      let idleTimedOut = false;
      let idleTimer: ReturnType<typeof setTimeout> | undefined;
      let abortIdle: (() => void) | undefined;
      const idleAborted = new Promise<void>((resolve) => {
        abortIdle = resolve;
      });

      const resetIdle = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          idleTimedOut = true;
          console.warn('ollama.stream.idle_timeout', params.model);
          reader.cancel().catch(() => {});
          abortIdle?.();
        }, IDLE_TIMEOUT_MS);
      };

      params.signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(idleTimer);
          reader.cancel().catch(() => {});
        },
        { once: true },
      );

      resetIdle();

      const idleRace = idleAborted.then(
        () => ({ done: true, value: undefined }) as ReadableStreamReadResult<Uint8Array>,
      );

      const usage = { promptTokens: 0, completionTokens: 0 };
      const accumulatedToolCalls: OllamaToolCall[] = [];
      let thinkingText = '';
      let hasText = false;

      try {
        while (true) {
          const readResult = await Promise.race([reader.read(), idleRace]);
          const { done, value } = readResult;
          if (done) break;
          if (params.signal?.aborted) break;

          resetIdle();
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;

            let chunk: OllamaChunk;
            try {
              chunk = JSON.parse(trimmed) as OllamaChunk;
            } catch (err) {
              console.warn('ollama.stream.parse_error', trimmed);
              continue;
            }

            if (chunk.message?.content) {
              hasText = true;
              yield { type: 'text_delta', delta: chunk.message.content };
            }

            if (chunk.message?.thinking) {
              yield { type: 'thinking_delta', delta: chunk.message.thinking };
              thinkingText += chunk.message.thinking;
            }

            if (chunk.message?.tool_calls?.length) {
              accumulatedToolCalls.push(...chunk.message.tool_calls);
            }

            if (chunk.done) {
              if (chunk.prompt_eval_count) usage.promptTokens = chunk.prompt_eval_count;
              if (chunk.eval_count) usage.completionTokens = chunk.eval_count;

              const stopReason =
                chunk.done_reason === 'length' ? 'max_tokens' : (chunk.done_reason ?? undefined);

              if (thinkingText) {
                yield { type: 'thinking_done', text: thinkingText, signature: '' };
              }

              if (hasText) {
                yield { type: 'text_done' };
              }

              for (let i = 0; i < accumulatedToolCalls.length; i++) {
                const tc = accumulatedToolCalls[i]!;
                yield {
                  type: 'tool_use',
                  id: crypto.randomUUID(),
                  name: tc.function.name,
                  args: tc.function.arguments,
                };
              }

              yield { type: 'done', usage, stopReason };
              return;
            }
          }
        }
      } finally {
        clearTimeout(idleTimer);
      }

      if (idleTimedOut && !hasText && accumulatedToolCalls.length === 0 && !thinkingText) {
        yield { type: 'error', message: 'Model took too long to respond. Try again.' };
        return;
      }
      yield { type: 'done', usage };
    } finally {
      release();
    }
  }

  return { chat, stream };
}
