import type { ToolHandler } from '../../engine/types';

export const getToolTool: ToolHandler = {
  name: 'get_tool',
  displayName: 'Get Tool',
  description:
    'Activate a tool by name. Some tools are not active by default to reduce context usage. Call this to activate a tool before using it. Pass name="list" to see available inactive tools.',
  parameters: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description: 'Name of the tool to activate, or "list" to see inactive tools',
      },
    },
    required: ['name'],
  },

  async execute(args): Promise<string> {
    const { name } = args as { name: string };
    if (!name || typeof name !== 'string') {
      return 'Error: name must be a non-empty string.';
    }
    // This tool is a marker — activation is handled by main-run.ts which adds
    // the tool name to activeToolNames after this call. Just confirm.
    return `Tool "${name}" activated.`;
  },
};