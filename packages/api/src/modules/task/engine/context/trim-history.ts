import type { LLMMessage } from '../../../../lib/llm/types';

// Rough heuristic: 1 token ≈ 4 chars.
// Safety budget: 150k tokens = ~600k chars.
const HISTORY_CHAR_BUDGET = 600_000;
const MIN_KEEP_RECENT = 20;

/**
 * Estimate character size of a single LLM message.
 */
function estimateMsgSize(msg: LLMMessage): number {
  if (msg.role === 'system') return msg.content.length;
  if (msg.role === 'tool') return msg.content.length + 30;
  if (msg.role === 'user') {
    if (typeof msg.content === 'string') return msg.content.length;
    return msg.content.reduce((sum, block) => {
      if (block.type === 'text') return sum + block.text.length;
      if (block.type === 'image') return sum + 50;
      return sum + 20;
    }, 0);
  }
  // assistant
  const textLen = typeof msg.content === 'string' ? (msg.content?.length ?? 0) : 0;
  const thinkingLen = (msg.thinking?.length ?? 0) + (msg.thinkingSignature?.length ?? 0);
  const redactedLen = msg.redactedThinkingBlocks?.reduce((s, b) => s + b.data.length, 0) ?? 0;
  const toolLen = msg.tool_calls
    ? msg.tool_calls.reduce((s, tc) => s + tc.function.arguments.length + 40, 0)
    : 0;
  return textLen + thinkingLen + redactedLen + toolLen;
}

/**
 * Post-trim validation: restore tool-pair consistency after the budget walk.
 */
function revalidateToolPairs(messages: LLMMessage[]): LLMMessage[] {
  const presentResultIds = new Set<string>();
  for (const msg of messages) {
    if (msg.role === 'tool') presentResultIds.add(msg.tool_call_id);
  }

  const validCallerIds = new Set<string>();
  for (const msg of messages) {
    if (msg.role === 'assistant' && msg.tool_calls?.length) {
      if (msg.tool_calls.every((tc) => presentResultIds.has(tc.id))) {
        for (const tc of msg.tool_calls) validCallerIds.add(tc.id);
      }
    }
  }

  return messages.flatMap((msg): LLMMessage[] => {
    if (msg.role === 'tool') {
      return validCallerIds.has(msg.tool_call_id) ? [msg] : [];
    }
    if (msg.role === 'assistant' && msg.tool_calls?.length) {
      if (!msg.tool_calls.every((tc) => presentResultIds.has(tc.id))) {
        return [
          {
            role: 'assistant',
            content:
              '[Previous tool call was interrupted before completing. Resuming from where I left off — no apology, no recap.]',
          },
        ];
      }
    }
    return [msg];
  });
}

/**
 * Trim message history to stay within character budget.
 */
export function trimHistoryToBudget(messages: LLMMessage[]): LLMMessage[] {
  const totalSize = messages.reduce((sum, m) => sum + estimateMsgSize(m), 0);
  if (totalSize <= HISTORY_CHAR_BUDGET) return messages;

  const [contextMsg, ...history] = messages;
  if (!contextMsg) return messages;

  const mustKeep = history.slice(-MIN_KEEP_RECENT);
  const trimmable = history.slice(0, history.length - MIN_KEEP_RECENT);

  const reservedSize =
    estimateMsgSize(contextMsg) + mustKeep.reduce((s, m) => s + estimateMsgSize(m), 0);
  let remaining = HISTORY_CHAR_BUDGET - reservedSize;

  const kept: LLMMessage[] = [];
  for (let i = trimmable.length - 1; i >= 0; i--) {
    const size = estimateMsgSize(trimmable[i]!);
    if (remaining >= size) {
      kept.unshift(trimmable[i]!);
      remaining -= size;
    }
  }

  const droppedCount = trimmable.length - kept.length;
  if (droppedCount > 0) {
    const marker: LLMMessage = {
      role: 'user',
      content: `[${droppedCount} earlier messages omitted — conversation history trimmed to fit context window]`,
    };
    return revalidateToolPairs([contextMsg, marker, ...kept, ...mustKeep]);
  }

  return revalidateToolPairs([contextMsg, ...kept, ...mustKeep]);
}
