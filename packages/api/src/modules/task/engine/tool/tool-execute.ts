import type { ToolContext, ToolHandler } from '../types';
import { validateArgs } from './tool-validation';
import { truncateResult } from './tool-cache';
import type { LoopDetector } from './loop-detection';

export interface ExecuteToolOptions {
  loopDetector: LoopDetector;
  iteration: number;
  logContext: { taskId: string };
}

/**
 * Execute a tool with validation, loop detection, and result truncation.
 */
export async function executeTool(
  tool: ToolHandler,
  args: unknown,
  ctx: ToolContext,
  options: ExecuteToolOptions,
): Promise<string> {
  const { loopDetector, iteration, logContext } = options;

  // Validate arguments
  const validation = validateArgs(tool.parameters, args);
  if (!validation.valid) {
    return `Error: Invalid arguments - ${validation.error}`;
  }

  try {
    // Check for loops before executing
    const toolCalls = Array.isArray(args)
      ? args.map((a: unknown) => ({
          name: tool.name,
          args: a as object,
        }))
      : [{ name: tool.name, args: args as object }];

    const loopStatus = loopDetector.record(toolCalls);
    if (loopStatus === 'blocked') {
      return `Error: Loop detected — the same tool call has been made ${loopDetector['blockThreshold']} times. Change your approach.`;
    }
    if (loopStatus === 'warn' && iteration > 5) {
      console.warn('Tool execution may be in a loop', {
        ...logContext,
        toolName: tool.name,
        iteration,
      });
    }

    // Execute the tool
    const result = await tool.execute(args, ctx);

    // Truncate oversized results
    const truncated = truncateResult(tool.name, result);

    return truncated;
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error occurred';
    return `Error executing ${tool.name}: ${errorMessage}`;
  }
}
