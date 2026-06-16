import { readPrompt } from '../../engine/prompt/read-prompt';
import { hasPathSeparator } from '../../engine/tool/path-guards';
import type { ToolHandler } from '../../engine/types';

export const getSkillTool: ToolHandler = {
  name: 'get_skill',
  displayName: 'Get Skill',
  description:
    'Load a skill prompt by name. Skills provide specialized instructions for specific tasks. Call this to activate a skill before using it.',
  parameters: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description: 'Name of the skill to load (without .md extension)',
      },
    },
    required: ['name'],
  },

  async execute(args): Promise<string> {
    const { name } = args as { name: string };
    if (!name || typeof name !== 'string') {
      return 'Error: name must be a non-empty string.';
    }
    if (hasPathSeparator(name)) {
      return 'Error: Invalid skill name — path separators not allowed.';
    }

    const content = readPrompt(`context/plugin/skill/${name}.md`);
    if (!content) {
      return `Error: Skill "${name}" not found.`;
    }
    return content;
  },
};