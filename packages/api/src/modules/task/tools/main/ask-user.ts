import type { ToolContext, ToolHandler } from '../../engine/types';

export const askUserTool: ToolHandler = {
  name: 'ask_user',
  displayName: 'Ask User',
  description:
    'Ask the user a question and wait for their response. Use when you need clarification or a decision before proceeding.',
  parameters: {
    type: 'object',
    properties: {
      question: {
        type: 'string',
        description: 'The question to ask the user',
      },
    },
    required: ['question'],
  },

  async execute(args, ctx: ToolContext): Promise<string> {
    const { question } = args as { question: string };
    // In a full implementation, this would emit a 'main_ask' event and wait for user response.
    // For now, return the question as a prompt for the user in the next message.
    ctx.emit?.({
      type: 'main_ask',
      callId: ctx.callId ?? 'ask',
      questions: [{ question, header: 'Question', multiSelect: false }],
    });
    return `[Waiting for user response to: "${question}"]`;
  },
};