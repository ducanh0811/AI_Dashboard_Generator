import type { LLMMessage, ToolCallDescriptor, UserContentBlock } from '../../../../lib/llm/types';
import { decodeThinking } from './thinking-codec';
import { wrapUserInput } from './user-message';

interface DbMessage {
  id: string;
  role: string;
  content: string | null;
  parentId: string | null;
  thinking?: string | null;
  attachments?: string | null;
}

/**
 * Convert DB message history to LLM Message[].
 * System-reminder messages are filtered out: they are re-injected fresh on every API call.
 * Incomplete tool pairs are dropped to prevent API 400 errors.
 */
export function buildHistory(history: DbMessage[]): LLMMessage[] {
  const currentMsgId = history.length > 0 ? history[history.length - 1]!.id : null;

  // Pass 1: collect all tool_call_ids that have a valid persisted tool result.
  const validToolCallIds = new Set<string>();
  for (const m of history) {
    if (m.role !== 'tool') continue;
    try {
      const parsed = JSON.parse(m.content ?? '') as { tool_call_id?: string };
      if (parsed.tool_call_id) validToolCallIds.add(parsed.tool_call_id);
    } catch {
      /* skip malformed rows */
    }
  }

  // Pass 2: build message list — filter out assistant tool_calls messages with dangling tool_use.
  const messages: LLMMessage[] = [];
  const droppedToolCallIds = new Set<string>();

  for (const m of history) {
    const content = m.content ?? '';

    if (m.role === 'user') {
      const trimmed = content.trimEnd();
      if (trimmed.startsWith('<system-reminder>') && trimmed.endsWith('</system-reminder>')) {
        continue;
      }

      if (m.attachments) {
        try {
          const files = JSON.parse(m.attachments) as unknown[];
          if (Array.isArray(files)) {
            const urls: string[] = [];
            for (const f of files) {
              if (!f || typeof f !== 'object') continue;
              const { url, mimeType } = f as Record<string, unknown>;
              if (typeof url !== 'string' || typeof mimeType !== 'string') continue;
              if (!mimeType.startsWith('image/')) continue;
              urls.push(url);
            }
            if (urls.length > 0) {
              const urlList = urls.map((u) => `[image: ${u}]`).join(' ');
              if (m.id === currentMsgId) {
                const blocks: UserContentBlock[] = [
                  { type: 'text', text: `${wrapUserInput(content)}\n${urlList}` },
                  ...urls.map((url) => ({
                    type: 'image' as const,
                    source: { type: 'url' as const, url },
                  })),
                ];
                messages.push({ role: 'user', content: blocks });
              } else {
                messages.push({
                  role: 'user',
                  content: `${wrapUserInput(content)}\n${urlList}`,
                });
              }
              continue;
            }
          }
        } catch {
          // Malformed attachments JSON — fall through to plain string content
        }
      }

      messages.push({ role: 'user', content: wrapUserInput(content) });
      continue;
    }

    if (m.role === 'tool') {
      try {
        const parsed = JSON.parse(content) as { tool_call_id?: string; result?: string };
        if (parsed.tool_call_id) {
          if (droppedToolCallIds.has(parsed.tool_call_id)) continue;
          const rawResult = parsed.result ?? content;
          const result =
            rawResult.length > 100_000
              ? `${rawResult.slice(0, 100_000)}\n[TRUNCATED — result exceeded 100k chars]`
              : rawResult;
          messages.push({ role: 'tool', tool_call_id: parsed.tool_call_id, content: result });
          continue;
        }
      } catch {
        // fall through
      }
      continue;
    }

    if (m.role === 'assistant') {
      if (content.startsWith('{')) {
        try {
          const parsed = JSON.parse(content) as {
            type?: string;
            tool_calls?: unknown[];
            text?: string;
          };
          if (parsed.type === 'tool_calls' && Array.isArray(parsed.tool_calls)) {
            const toolCalls = parsed.tool_calls as ToolCallDescriptor[];
            if (!toolCalls.every((tc) => validToolCallIds.has(tc.id))) {
              for (const tc of toolCalls) droppedToolCallIds.add(tc.id);
              messages.push({
                role: 'assistant',
                content:
                  '[Previous tool call was interrupted before completing. Resuming from where I left off — no apology, no recap.]',
              });
              continue;
            }
            const { text: thinking, signature: thinkingSignature, redactedThinkingBlocks } = decodeThinking(
              m.thinking,
            );
            messages.push({
              role: 'assistant',
              content: parsed.text ?? null,
              tool_calls: toolCalls,
              thinking,
              thinkingSignature,
              redactedThinkingBlocks,
            });
            continue;
          }
        } catch {
          // fall through
        }
      }
      const { text: thinking, signature: thinkingSignature, redactedThinkingBlocks } = decodeThinking(m.thinking);
      messages.push({
        role: 'assistant',
        content: content || null,
        thinking,
        thinkingSignature,
        redactedThinkingBlocks,
      });
    }
  }

  return messages;
}