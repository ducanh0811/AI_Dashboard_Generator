import type { LLMMessage } from '../../../../lib/llm/types';
import { buildContextMessage } from '../context/build-context-message';
import type { ToolHandler } from '../types';

export interface BuildAgentContextInput {
  sessionPrompt?: string;
  skillNames?: string[];
  unactivatedTools?: ToolHandler[];
  agentPrompt?: string;
}

/**
 * Build the context message for a subagent.
 * Subagents get a simpler context: SESSION + SKILLS + TOOLS + MEMORY (agent prompt).
 */
export function buildAgentContextMessage(input: BuildAgentContextInput): LLMMessage {
  return buildContextMessage({
    sessionPrompt: input.sessionPrompt,
    skillNames: input.skillNames,
    toolNames: input.unactivatedTools?.map((t) => ({ name: t.name, description: t.description })),
    memoryContent: input.agentPrompt || null,
  });
}
