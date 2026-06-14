import { createOllamaClient } from './ollama-client';
import type { LLMClient } from './types';

export { createOllamaClient } from './ollama-client';
export type { LLMClient, LLMMessage, LLMTool, ChatParams, ChatResponse, LLMStreamEvent } from './types';

/**
 * Get the model name from environment.
 */
export function getLLMModel(): string {
  return process.env.OLLAMA_MODEL || 'qwen2.5-coder:latest';
}

/**
 * Create an LLM client based on the configured provider.
 * Currently only Ollama is supported.
 */
export function createLLMClient(): LLMClient {
  return createOllamaClient();
}
