import type { LLMMessage } from '../../../../lib/llm/types';

/**
 * recovery-messages.ts — Shared max_tokens / thinking-only recovery helper.
 *
 * When the LLM hits its output budget mid-response (no tool calls), the standard
 * recovery is to append the partial assistant turn + a "continue" user prompt and
 * retry. This pattern is identical in main-run.ts and agent-run.ts.
 */

export interface PartialTurn {
  text: string;
  thinking?: string;
  thinkingSignature?: string;
  redactedThinkingBlocks?: Array<{ data: string }>;
}

/**
 * Append a partial assistant message + "continue" recovery prompt to messages.
 * Mutates the array in-place.
 */
export function appendRecoveryMessages(messages: LLMMessage[], turn: PartialTurn): void {
  messages.push(
    {
      role: 'assistant',
      content: turn.text || null,
      thinking: turn.thinking || undefined,
      thinkingSignature: turn.thinkingSignature || undefined,
      redactedThinkingBlocks:
        turn.redactedThinkingBlocks && turn.redactedThinkingBlocks.length > 0
          ? turn.redactedThinkingBlocks
          : undefined,
    },
    { role: 'user', content: 'continue' },
  );
}