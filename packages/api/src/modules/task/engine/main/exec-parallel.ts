/**
 * exec-parallel.ts — Parallel tool execution with SSE streaming for one LLM turn.
 *
 * All tool calls start concurrently. Each pushes events into a shared async queue;
 * the drain loop yields them in arrival order to the SSE stream.
 * DB writes stay sequential (original call order, chained parentIds) — callers
 * collect results from the returned Map after all tools finish.
 *
 * Simplified from leadzen-lda: no Redis gate (ask-mode), no ask_user approval flow.
 */
import { errorEnvelope, formatToolNotFoundError } from '../tool/tool-errors';
import { executeTool } from '../tool/tool-execute';
import type { LoopDetector } from '../tool/loop-detection';
import type { MainStreamEvent, ToolContext, ToolHandler } from '../types';

const TOOL_REJECTED_RESULT = 'Tool call rejected. Do not proceed.';

export { TOOL_REJECTED_RESULT };

function resultStatus(result: string): 'success' | 'error' {
  try {
    if ('error' in (JSON.parse(result) as object)) return 'error';
  } catch {
    /* not JSON */
  }
  return 'success';
}

/**
 * Execute all tool calls concurrently, streaming chunks live.
 * Returns a Map of callId → result string for DB persistence.
 */
export async function* execParallel(
  toolCalls: Array<{ id: string; name: string; args: unknown }>,
  handlers: ToolHandler[],
  baseCtx: Omit<ToolContext, 'emit'>,
  iterText: string,
  loopDetector: LoopDetector,
  iteration: number,
  activeToolNames: Set<string>,
): AsyncGenerator<MainStreamEvent, Map<string, string>> {
  const results = new Map<string, string>();

  type QItem =
    | MainStreamEvent
    | {
        __done: true;
        callId: string;
        result: string;
        status: 'success' | 'error';
      };
  const queue: QItem[] = [];
  let notify: (() => void) | null = null;
  const enqueue = (item: QItem) => {
    queue.push(item);
    const n = notify;
    notify = null;
    n?.();
  };

  // Wire emit into tool context so tools like write_file can send file_artifact
  // events that flow through the SSE stream to the client.
  // Matches the leadzen-lda pattern where toolEmit pushes events into the
  // shared queue and the drain loop yields them to the SSE stream.
  const toolEmit = (event: MainStreamEvent) => {
    enqueue(event);
  };

  let remaining = toolCalls.length;

  for (const tc of toolCalls) {
    const handler = handlers.find((h) => h.name === tc.name);

    (async () => {
      try {
        if (baseCtx.signal?.aborted) {
          enqueue({
            __done: true,
            callId: tc.id,
            result: errorEnvelope('Interrupted by user', 'Aborted'),
            status: 'error',
          });
          return;
        }

        const notActivated = !!handler && !activeToolNames.has(handler.name);
        if (!handler || notActivated) {
          const availableNames = handlers
            .filter((h) => activeToolNames.has(h.name))
            .map((h) => h.name);
          const notFoundResult = formatToolNotFoundError(tc.name, availableNames, notActivated);
          enqueue({
            __done: true,
            callId: tc.id,
            result: notFoundResult,
            status: 'error',
          });
          return;
        }

        // Wire emit so tools can stream events (file_artifact, etc.) to the SSE client
        const ctx: ToolContext = { ...baseCtx, callId: tc.id, emit: toolEmit };
        const result = await executeTool(handler, tc.args, ctx, {
          loopDetector,
          iteration,
          logContext: { taskId: baseCtx.taskId },
        });
        enqueue({ __done: true, callId: tc.id, result, status: resultStatus(result) });
      } catch (err) {
        console.error('exec-parallel.iife_uncaught', { taskId: baseCtx.taskId, toolName: tc.name, err });
        enqueue({
          __done: true,
          callId: tc.id,
          result: errorEnvelope('Internal error executing tool', 'InternalError'),
          status: 'error' as const,
        });
      }
    })().catch(() => {
      if (!results.has(tc.id)) {
        enqueue({
          __done: true,
          callId: tc.id,
          result: errorEnvelope('Internal error executing tool', 'InternalError'),
          status: 'error' as const,
        });
      }
    });
  }

  // Drain queue until all tools have pushed their __done sentinel.
  while (remaining > 0) {
    while (queue.length > 0) {
      const item = queue.shift()!;
      if ('__done' in item) {
        remaining--;
        results.set(item.callId, item.result);
        yield {
          type: 'main_result',
          callId: item.callId,
          result: item.result,
          status: item.status,
        };
      } else {
        yield item as MainStreamEvent;
      }
    }
    if (remaining === 0) break;
    await new Promise<void>((r) => {
      notify = r;
    });
  }
  notify = null;

  return results;
}