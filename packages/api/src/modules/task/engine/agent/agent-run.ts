import { createLLMClient, getLLMModel } from '../../../../lib/llm/index';
import type { LLMMessage, LLMTool } from '../../../../lib/llm/types';
import type { PrismaClient } from '@ds471/db';
import { composeAbortSignals } from '../tool/abort-signals';
import { LoopDetector } from '../tool/loop-detection';
import { createReadCache } from '../tool/tool-cache';
import { errorEnvelope } from '../tool/tool-errors';
import { executeTool } from '../tool/tool-execute';
import { partitionBatches } from '../tool/tool-registry';
import type { ArtifactBuffer, ToolHandler } from '../types';
import { buildContextMessage } from '../context/build-context-message';

export type AgentLoopEvent =
  | { type: 'text_delta'; delta: string }
  | { type: 'tool'; toolName: string; displayName?: string; args: unknown; toolCallId: string }
  | { type: 'tool_result'; toolCallId: string; result: string }
  | { type: 'file_artifact'; id: string; name: string; content: string; messageId: string | null };

export interface AgentRunInput {
  systemPrompt?: string;
  sessionPrompt?: string;
  agentPrompt?: string;
  task: string;
  skillNames?: string[];
  skills?: string[];
  maxTurns?: number;
  maxTokens?: number;
  temperature?: number;
  model?: string;
  tools: ToolHandler[];
  taskId: string;
  userId: string;
  prisma: PrismaClient;
  path?: string;
  messageId?: string;
  signal?: AbortSignal;
  onEvent?: (event: AgentLoopEvent) => void;
  artifactBuffer?: ArtifactBuffer;
}

export interface AgentRunResult {
  output: string;
  toolsUsed: string[];
  iterations: number;
  timedOut: boolean;
}

const SUBAGENT_MAX_TURNS = 40;
const SUBAGENT_TIMEOUT_MS = 1_080_000; // 18 minutes
const MAX_OUTPUT_TOKENS_RECOVERY_LIMIT = 3;

export async function agentRun(input: AgentRunInput): Promise<AgentRunResult> {
  const agentLabel = input.agentPrompt?.split('\n')[0]?.slice(0, 60) ?? 'agent';
  console.log(`[agent] 🚀 starting: ${agentLabel} (maxTurns: ${input.maxTurns ?? SUBAGENT_MAX_TURNS})`);
  const {
    agentPrompt,
    sessionPrompt,
    task,
    skillNames,
    maxTurns,
    tools,
    taskId,
    userId,
    prisma,
    path,
    messageId,
    signal,
    onEvent,
  } = input;

  const systemPrompt = input.systemPrompt ?? '';
  const activeToolNames = new Set(tools.map((t) => t.name));

  const buildLlmTools = (): LLMTool[] =>
    tools
      .filter((h) => activeToolNames.has(h.name))
      .map((h) => ({
        type: 'function',
        function: { name: h.name, description: h.description, parameters: h.parameters },
      }));

  const buildContextMsg = (): LLMMessage =>
    buildContextMessage({
      sessionPrompt,
      skillNames,
      memoryContent: agentPrompt || null,
    });

  const taskMessage: LLMMessage = { role: 'user', content: task };
  const messages: LLMMessage[] = [buildContextMsg(), taskMessage];

  const llm = createLLMClient();
  const toolsUsed: string[] = [];
  let finalOutput = '';
  const iterationLimit = maxTurns ?? SUBAGENT_MAX_TURNS;

  let maxOutputTokensRecoveryCount = 0;
  const loopDetector = new LoopDetector();
  const readCache = createReadCache();
  let actualIterations = 0;

  const agentAbort = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    agentAbort.abort();
  }, SUBAGENT_TIMEOUT_MS);

  const onParentAbort = () => agentAbort.abort();
  if (signal?.aborted) agentAbort.abort();
  else signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    for (let iteration = 0; iteration < iterationLimit; iteration++, actualIterations++) {
      if (iteration > 0) messages[0] = buildContextMsg();
      if (iteration % 5 === 0) console.log(`[agent] ── iteration ${iteration + 1}/${iterationLimit} ──`);
      if (agentAbort.signal.aborted) {
        if (timedOut) {
          finalOutput =
            finalOutput ||
            'Agent timed out after 18 minutes. Try breaking the task into smaller steps.';
        }
        break;
      }

      let iterText = '';
      let iterThinking = '';
      let iterThinkingSignature = '';
      const iterRedactedThinkingBlocks: Array<{ data: string }> = [];
      let iterStopReason: string | undefined;
      const iterToolCalls: Array<{ id: string; name: string; args: unknown }> = [];
      let streamErrored = false;

      try {
        for await (const chunk of llm.stream({
          model: input.model ?? getLLMModel(),
          system: systemPrompt,
          messages,
          tools: buildLlmTools(),
          limits: { output: input.maxTokens ?? 8192 },
          temperature: input.temperature,
          signal: agentAbort.signal,
        })) {
          if (chunk.type === 'text_delta') {
            iterText += chunk.delta;
            onEvent?.({ type: 'text_delta', delta: chunk.delta });
          } else if (chunk.type === 'tool_use') {
            iterToolCalls.push({ id: chunk.id, name: chunk.name, args: chunk.args });
            const argsPreview = JSON.stringify(chunk.args).slice(0, 150);
            console.log(`[agent] 🔧 tool_call: ${chunk.name}(${argsPreview})`);
            onEvent?.({
              type: 'tool',
              toolName: chunk.name,
              displayName: tools.find((t) => t.name === chunk.name)?.displayName,
              args: chunk.args,
              toolCallId: chunk.id,
            });
          } else if (chunk.type === 'thinking_done') {
            iterThinking = chunk.text;
            iterThinkingSignature = chunk.signature;
          } else if (chunk.type === 'thinking_redacted') {
            iterRedactedThinkingBlocks.push({ data: chunk.data });
          } else if (chunk.type === 'done') {
            iterStopReason = chunk.stopReason;
          } else if (chunk.type === 'error') {
            iterText = iterText || `[Agent error: ${chunk.message}]`;
            streamErrored = true;
            break;
          }
        }
      } catch (streamErr) {
        if (!agentAbort.signal.aborted) {
          console.error('agent-run.llm_stream_error', taskId, iteration, streamErr);
        }
        iterText = iterText || '[Agent error: connection to model interrupted]';
        streamErrored = true;
      }

      if (streamErrored) break;

      if (iterStopReason === 'model_context_window_exceeded') {
        finalOutput =
          finalOutput ||
          '[Agent stopped: conversation too long for context window. Break the task into smaller steps.]';
        break;
      }

      if (iterStopReason === 'max_tokens' && iterToolCalls.length === 0) {
        if (maxOutputTokensRecoveryCount < MAX_OUTPUT_TOKENS_RECOVERY_LIMIT) {
          maxOutputTokensRecoveryCount++;
          continue;
        }
        finalOutput = iterText || finalOutput;
        break;
      }

      maxOutputTokensRecoveryCount = 0;

      if (iterToolCalls.length === 0) {
        finalOutput = iterText;
        break;
      }

      const toolResultMsgs: LLMMessage[] = [];
      const resultsMap = new Map<string, string>();
      const toolSignal = composeAbortSignals(signal, agentAbort.signal);

      const runOneTool = async (tc: {
        id: string;
        name: string;
        args: unknown;
      }): Promise<string> => {
        const handler = tools.find((h) => h.name === tc.name);
        if (!handler) {
          return errorEnvelope(
            `Tool "${tc.name}" not found. Available: ${tools.map((t) => t.name).join(', ')}.`,
            'ToolNotFound',
          );
        }
        // Wire emit so tools like write_file can forward file_artifact events
        // through onEvent back to the parent spawn_agent handler.
        // Only file_artifact events are expected from subagent tools — the
        // spawn-agent handler in turn emits them to the main SSE stream.
        const toolEmit = (event: import('../types').MainStreamEvent) => {
          if (event.type === 'file_artifact') {
            onEvent?.({
              type: 'file_artifact',
              id: event.id,
              name: event.name,
              content: event.content,
              messageId: event.messageId,
            });
          }
        };
        return executeTool(
          handler,
          tc.args,
          {
            prisma,
            taskId,
            userId,
            path,
            messageId,
            signal: toolSignal,
            callId: tc.id,
            readCache,
            artifactBuffer: input.artifactBuffer,
            emit: toolEmit,
          },
          {
            loopDetector,
            iteration,
            logContext: { taskId },
          },
        );
      };

      const batches = partitionBatches(iterToolCalls);
      for (const batch of batches) {
        if (batch.isConcurrencySafe && batch.toolCalls.length > 1) {
          const results = await Promise.all(batch.toolCalls.map((tc) => runOneTool(tc)));
          for (let i = 0; i < results.length; i++) {
            resultsMap.set(batch.toolCalls[i]!.id, results[i]!);
          }
        } else {
          for (const tc of batch.toolCalls) {
            resultsMap.set(tc.id, await runOneTool(tc));
          }
        }
      }

      for (const tc of iterToolCalls) {
        toolsUsed.push(tc.name);
        const result = resultsMap.get(tc.id) ?? 'Tool result missing';
        // Log tool result
        const isErr = result.startsWith('Error:') || result.includes('"error"');
        const resultPreview = result.slice(0, 200).replace(/\n/g, ' ');
        console.log(`[agent] ${isErr ? '❌' : '✅'} ${tc.name} result: ${resultPreview}${result.length > 200 ? '...' : ''}`);
        const truncated =
          result.length > 100_000
            ? `${result.slice(0, 100_000)}\n[TRUNCATED — result exceeded 100k chars]`
            : result;
        onEvent?.({ type: 'tool_result', toolCallId: tc.id, result: truncated });
        toolResultMsgs.push({ role: 'tool', tool_call_id: tc.id, content: truncated });
      }

      messages.push(
        {
          role: 'assistant',
          content: iterText || null,
          thinking: iterThinking || undefined,
          thinkingSignature: iterThinkingSignature || undefined,
          redactedThinkingBlocks:
            iterRedactedThinkingBlocks.length > 0 ? [...iterRedactedThinkingBlocks] : undefined,
          tool_calls: iterToolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: JSON.stringify(tc.args) },
          })),
        },
        ...toolResultMsgs,
      );
    }
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }

  console.log(`[agent] done — iterations: ${actualIterations}, timedOut: ${timedOut}, output: ${(finalOutput ?? '').slice(0, 120).replace(/\n/g, ' ')}`);
  return { output: finalOutput, toolsUsed, iterations: actualIterations, timedOut };
}
