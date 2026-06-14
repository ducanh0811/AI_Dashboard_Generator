/** OpenAI-flavoured tool call descriptor (used in assistant messages). */
export type ToolCallDescriptor = {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
};

/**
 * Content blocks for user messages — supports plain text and image attachments.
 */
export type UserContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'url'; url: string } };

/**
 * Unified conversation message — follows OpenAI wire format.
 */
export type LLMMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | UserContentBlock[] }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: ToolCallDescriptor[];
      thinking?: string;
      thinkingSignature?: string;
      redactedThinkingBlocks?: Array<{ data: string }>;
    }
  | { role: 'tool'; tool_call_id: string; content: string };

/** Tool definition sent to the LLM. */
export type LLMTool = {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type ChatParams = {
  model: string;
  system?: string;
  messages: LLMMessage[];
  tools?: LLMTool[];
  limits?: { output?: number; reasoning?: number };
  temperature?: number;
  toolChoice?: 'auto' | 'any';
  signal?: AbortSignal;
};

export type ChatResponse = {
  content: string;
  toolCalls?: Array<{ id: string; name: string; args: unknown }>;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
};

/**
 * Events yielded by the LLM stream layer.
 */
export type LLMStreamEvent =
  | { type: 'text_delta'; delta: string }
  | { type: 'text_done' }
  | { type: 'thinking_delta'; delta: string }
  | { type: 'thinking_done'; text: string; signature: string }
  | { type: 'thinking_redacted'; data: string }
  | { type: 'tool_use'; id: string; name: string; args: unknown }
  | { type: 'done'; usage: { promptTokens: number; completionTokens: number }; stopReason?: string }
  | { type: 'error'; message: string };

export interface LLMClient {
  chat(params: ChatParams): Promise<ChatResponse>;
  stream(params: ChatParams): AsyncIterable<LLMStreamEvent>;
}
