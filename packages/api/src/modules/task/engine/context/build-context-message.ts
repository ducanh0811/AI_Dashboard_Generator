import type { LLMMessage } from '../../../../lib/llm/types';

export interface BuildContextMessageInput {
  sessionPrompt?: string;
  skillNames?: string[];
  toolNames?: Array<{ name: string; description: string }>;
  userInstructions?: string | null;
  memoryContent?: string | null;
  compactSummary?: string | null;
}

const TOOLS_ACTIVATION_HINT =
  "\n\nThese tools are NOT active yet. Call `get_tool('<name>')` to activate before use. Do NOT answer from memory when a tool can do it.";

const SKILLS_ACTIVATION_HINT = "\n\nCall `get_skill('<name>')` to load.";

/**
 * Build the <system-reminder> context message prepended on every LLM call.
 * Injection order: SESSION → SKILLS → TOOLS → USER → MEMORY.
 */
export function buildContextMessage(input: BuildContextMessageInput): LLMMessage {
  const parts: string[] = [];

  if (input.sessionPrompt) {
    parts.push(`# SESSION\n${input.sessionPrompt}`);
  }

  if (input.skillNames && input.skillNames.length > 0) {
    parts.push(`# SKILLS\n${input.skillNames.join(', ')}${SKILLS_ACTIVATION_HINT}`);
  }

  if (input.toolNames && input.toolNames.length > 0) {
    const toolList = input.toolNames
      .map((t) => `${t.name} — ${t.description.split('.')[0]}`)
      .join('\n');
    parts.push(`# TOOLS\n${toolList}${TOOLS_ACTIVATION_HINT}`);
  }

  if (input.userInstructions?.trim()) {
    parts.push(`# USER\n${input.userInstructions.trim()}`);
  }

  if (input.compactSummary?.trim()) {
    parts.push(
      `# CONVERSATION HISTORY\nThe following is a summary of earlier conversation turns that have been compacted to save context space:\n\n${input.compactSummary.trim()}`,
    );
  }

  if (input.memoryContent) {
    parts.push(`# MEMORY\n${input.memoryContent}`);
  }

  return {
    role: 'user',
    content: `<system-reminder>\n${parts.join('\n\n')}\n</system-reminder>\n`,
  };
}
