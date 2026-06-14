import type { LLMMessage } from '../../../../lib/llm/types';

/**
 * Wrap user input in a lightweight container to separate it from system prompts.
 * Mirrors claude-src's wrapUserInput() — prevents prompt injection via user text.
 */
export function wrapUserInput(content: string): string {
  return `<user-input>\n${content}\n</user-input>`;
}

/**
 * Build the user message for the current turn.
 * Wraps content and handles image attachments.
 */
export function buildUserMessage(content: string): LLMMessage {
  return {
    role: 'user',
    content: wrapUserInput(content),
  };
}
