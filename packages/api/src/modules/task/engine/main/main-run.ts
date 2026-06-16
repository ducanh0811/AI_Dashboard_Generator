/**
 * main-run.ts — Tool-calling LLM loop for one user→assistant turn.
 *
 * Handles: tool dispatch, max-iteration cap, recovery from max_tokens,
 * memory refresh, artifact flushing.
 */
import 'server-only';

import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@ds471/db';
import { MessageRole } from '@ds471/db';
import { createLLMClient, getLLMModel } from '../../../../lib/llm/index';
import type { LLMMessage, LLMTool } from '../../../../lib/llm/types';
import { buildHistory } from '../context/build-history';
import { COMPACT_CHAR_THRESHOLD, compactHistoryIfNeeded } from '../context/compact-history';
import { appendRecoveryMessages } from '../context/recovery-messages';
import { encodeThinking } from '../context/thinking-codec';
import { trimHistoryToBudget } from '../context/trim-history';
import { buildContextMessage } from '../context/build-context-message';
import { listSkillNames } from '../prompt/agent-registry';
import { LoopDetector } from '../tool/loop-detection';
import { createReadCache } from '../tool/tool-cache';
import { isAbortError } from '../tool/tool-errors';
import { partitionBatches } from '../tool/tool-registry';
import type { ArtifactBuffer, MainStreamEvent, ToolHandler } from '../types';
import { execParallel, TOOL_REJECTED_RESULT } from './exec-parallel';
import { injectWorkflow, loadHistory, remapArtifacts } from './main-helpers';

const MAX_ITERATIONS = 40;
const MAX_OUTPUT_TOKENS_RECOVERY_LIMIT = 5;
const MAX_CONCURRENT_TOOLS = 5;
const MAX_AGENTS_PER_TURN = 6;

export interface MainCtx {
  prisma: PrismaClient;
  taskId: string;
}

export interface MainRunInput {
  userMessage: string;
  parentId: string | null;
  preSaved?: boolean;
  msgId?: string;
  tools: ToolHandler[];
  systemPrompt: string;
  sessionPrompt: string;
  userId: string;
  signal?: AbortSignal;
  artifactBuffer?: ArtifactBuffer;
}

export async function* mainRun(ctx: MainCtx, input: MainRunInput): AsyncGenerator<MainStreamEvent> {
  const { prisma, taskId } = ctx;
  const { tools, systemPrompt, sessionPrompt, userId, signal } = input;

  // 1. Persist user message
  let userMsgId: string;
  if (!input.preSaved) {
    let msg: { id: string };
    try {
      msg = await prisma.message.create({
        data: { taskId, role: 'user', content: input.userMessage, parentId: input.parentId },
      });
    } catch (err) {
      console.error('main-run.user_msg_create_failed', { taskId, err });
      yield { type: 'stream_error', message: 'Failed to save your message. Try again.' };
      return;
    }
    userMsgId = msg.id;
  } else {
    if (!input.msgId) {
      yield { type: 'stream_error', message: 'Internal error: missing msgId.' };
      return;
    }
    userMsgId = input.msgId;
  }

  // 2. Build initial context
  let _contextLoad: [Awaited<ReturnType<typeof loadHistory>>, { content: string } | null];
  try {
    _contextLoad = await Promise.all([
      loadHistory(prisma, taskId, userMsgId),
      prisma.artifact.findUnique({
        where: { taskId_name: { taskId, name: 'memory.md' } },
        select: { content: true },
      }),
    ]);
  } catch (err) {
    console.error('main-run.context_load_failed', { taskId, err });
    yield { type: 'stream_error', message: 'Failed to load conversation context. Try again.' };
    return;
  }
  const [{ path: history, compactSummary: loadedSummary }, memoryArtifact] = _contextLoad;

  // Auto-init memory.md if not exists (default to create-chat phase)
  let memoryContent = injectWorkflow(memoryArtifact?.content ?? null);
  if (!memoryArtifact) {
    try {
      const defaultMemory = `---
type: chat
phase: create-chat
---

## Context
Default chat phase. Transition to create-dashboard when user wants to visualize data.
`;
      await prisma.artifact.create({
        data: {
          taskId,
          name: 'memory.md',
          content: defaultMemory,
          messageId: userMsgId,
        },
      });
      memoryContent = injectWorkflow(defaultMemory);
      console.log('main-run.memory_auto_init', taskId);
    } catch (err) {
      console.error('main-run.memory_auto_init_failed', { taskId, err });
    }
  }

  let compactSummary: string | null = loadedSummary;

  const activeToolNames = new Set(tools.map((t) => t.name));
  const buildLlmTools = (): LLMTool[] =>
    tools
      .filter((h) => activeToolNames.has(h.name))
      .map((h) => ({
        type: 'function' as const,
        function: { name: h.name, description: h.description, parameters: h.parameters },
      }));

  const buildContextMsg = () =>
    buildContextMessage({
      sessionPrompt,
      skillNames: listSkillNames(),
      toolNames: tools
        .filter((t) => !activeToolNames.has(t.name))
        .map((t) => ({ name: t.name, description: t.description })),
      memoryContent,
    });

  const messages: LLMMessage[] = [buildContextMsg(), ...buildHistory(history)];

  // Auto-compact when raw history is too large
  const rawHistoryChars = history.reduce(
    (sum, m) => sum + (m.content?.length ?? 0) + (m.thinking?.length ?? 0),
    0,
  );
  if (rawHistoryChars > COMPACT_CHAR_THRESHOLD) {
    try {
      const compaction = await compactHistoryIfNeeded(prisma, taskId, history, { signal });
      if (compaction) {
        compactSummary = compaction.summary;
        messages.splice(0);
        messages.push(buildContextMsg(), ...buildHistory(compaction.keptPath));
      }
    } catch (err) {
      console.error('main-run.compact_unexpected_error', { taskId, err });
    }
  }

  const llm = createLLMClient();
  const runStartedAt = new Date();
  let lastAssistantMsgId = userMsgId;
  let lastMsgId = userMsgId;
  const toolCallMsgIds = new Set<string>();
  let maxOutputTokensRecoveryCount = 0;
  let currentOutputLimit = 16_000;

  const loopDetector = new LoopDetector();
  const readCache = createReadCache();
  const artifactBuffer: ArtifactBuffer = input.artifactBuffer ?? new Map();

  // 3. LLM tool-call loop
  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    if (signal?.aborted) return;
    console.log(`[main] ── iteration ${iteration + 1}/${MAX_ITERATIONS} ──`);

    if (iteration > 0) {
      // Refresh memory content if set_memory was called in a previous iteration
      const bufferedMemory = artifactBuffer.get('memory.md');
      if (bufferedMemory) memoryContent = injectWorkflow(bufferedMemory.content);
      messages[0] = buildContextMsg();
    }

    const trimmedMessages = trimHistoryToBudget(messages);

    let iterText = '';
    let iterThinking = '';
    let iterThinkingSignature = '';
    const iterRedactedThinkingBlocks: Array<{ data: string }> = [];
    let iterStopReason: string | undefined;
    const iterToolCalls: Array<{ id: string; name: string; args: unknown }> = [];

    try {
      for await (const chunk of llm.stream({
        model: getLLMModel(),
        system: systemPrompt,
        messages: trimmedMessages,
        tools: buildLlmTools(),
        limits: { output: currentOutputLimit },
        signal,
      })) {
        if (chunk.type === 'text_delta') {
          iterText += chunk.delta;
          yield { type: 'main_text', delta: chunk.delta };
        } else if (chunk.type === 'thinking_delta') {
          yield { type: 'main_think', delta: chunk.delta };
        } else if (chunk.type === 'thinking_done') {
          iterThinking = chunk.text;
          iterThinkingSignature = chunk.signature;
        } else if (chunk.type === 'thinking_redacted') {
          iterRedactedThinkingBlocks.push({ data: chunk.data });
        } else if (chunk.type === 'tool_use') {
          if (iterToolCalls.some((t) => t.id === chunk.id)) {
            console.warn('main-run.duplicate_tool_call_id_dropped', { taskId, toolCallId: chunk.id });
          } else {
            iterToolCalls.push({ id: chunk.id, name: chunk.name, args: chunk.args });
            const argsPreview = JSON.stringify(chunk.args).slice(0, 200);
            console.log(`[main] 🔧 tool_call: ${chunk.name}(${argsPreview})`);
          }
        } else if (chunk.type === 'done') {
          iterStopReason = chunk.stopReason;
        } else if (chunk.type === 'error') {
          yield { type: 'stream_error', message: chunk.message };
          return;
        }
      }
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) {
        return;
      }
      console.error('main-run.llm_stream_error', { taskId, iteration, err });
      yield { type: 'stream_error', message: 'Connection to model failed. Try again.' };
      return;
    }

    if (iterStopReason === 'model_context_window_exceeded') {
      yield {
        type: 'stream_error',
        message: 'Context window exceeded — conversation too long. Start a new task.',
      };
      return;
    }

    // max_tokens with no tool calls — inject recovery prompt and retry
    if (iterStopReason === 'max_tokens' && iterToolCalls.length === 0) {
      if (maxOutputTokensRecoveryCount < MAX_OUTPUT_TOKENS_RECOVERY_LIMIT) {
        maxOutputTokensRecoveryCount++;
        if (currentOutputLimit < 32_768) {
          currentOutputLimit = 32_768;
        } else if (currentOutputLimit < 65_536) {
          currentOutputLimit = 65_536;
        }
        appendRecoveryMessages(messages, {
          text: iterText,
          thinking: iterThinking || undefined,
          thinkingSignature: iterThinkingSignature || undefined,
          redactedThinkingBlocks:
            iterRedactedThinkingBlocks.length > 0 ? [...iterRedactedThinkingBlocks] : undefined,
        });
        continue;
      }
      yield {
        type: 'stream_error',
        message: 'Response cut off — output limit reached. Disable thinking or shorten your request.',
      };
      return;
    }

    // max_tokens with tool calls — verify args are complete JSON before executing
    if (iterStopReason === 'max_tokens' && iterToolCalls.length > 0) {
      const allArgsValid = iterToolCalls.every((tc) => {
        try {
          JSON.parse(typeof tc.args === 'string' ? tc.args : JSON.stringify(tc.args));
          return true;
        } catch {
          return false;
        }
      });
      if (!allArgsValid) {
        yield {
          type: 'stream_error',
          message: 'Response was cut off with incomplete tool arguments. Try again.',
        };
        return;
      }
    }

    // Persist assistant message
    const assistantContent =
      iterToolCalls.length > 0
        ? JSON.stringify({
            type: 'tool_calls',
            text: iterText || null,
            tool_calls: iterToolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: { name: tc.name, arguments: JSON.stringify(tc.args) },
            })),
          })
        : iterText;

    if (!assistantContent && !iterThinking && iterRedactedThinkingBlocks.length === 0) {
      if (maxOutputTokensRecoveryCount < MAX_OUTPUT_TOKENS_RECOVERY_LIMIT) {
        maxOutputTokensRecoveryCount++;
        appendRecoveryMessages(messages, { text: '' });
        continue;
      }
      yield { type: 'stream_error', message: 'No response received from model. Try again.' };
      return;
    }

    // Thinking-only response: inject recovery
    if (!assistantContent && (iterThinking || iterRedactedThinkingBlocks.length > 0)) {
      if (maxOutputTokensRecoveryCount < MAX_OUTPUT_TOKENS_RECOVERY_LIMIT) {
        maxOutputTokensRecoveryCount++;
        appendRecoveryMessages(messages, {
          text: '',
          thinking: iterThinking || undefined,
          thinkingSignature: iterThinkingSignature || undefined,
          redactedThinkingBlocks:
            iterRedactedThinkingBlocks.length > 0 ? [...iterRedactedThinkingBlocks] : undefined,
        });
        continue;
      }
      yield {
        type: 'stream_error',
        message: 'Model returned no text after thinking. Try again or disable thinking.',
      };
      return;
    }
    maxOutputTokensRecoveryCount = 0;

    let assistantMsg: { id: string };
    try {
      assistantMsg = await prisma.message.create({
        data: {
          taskId,
          role: 'assistant',
          content: assistantContent,
          parentId: lastMsgId,
          thinking: encodeThinking({
            text: iterThinking || undefined,
            signature: iterThinkingSignature || undefined,
            redactedThinkingBlocks:
              iterRedactedThinkingBlocks.length > 0 ? iterRedactedThinkingBlocks : undefined,
          }),
        },
      });
    } catch (err) {
      console.error('main-run.assistant_msg_create_failed', { taskId, iteration, err });
      yield { type: 'stream_error', message: 'Failed to save response. Try again.' };
      return;
    }
    lastAssistantMsgId = assistantMsg.id;
    lastMsgId = assistantMsg.id;

    // No tool calls → final text message
    if (iterToolCalls.length === 0) {
      // Flush staged artifact writes
      for (const [aName, { id, content }] of artifactBuffer) {
        await prisma.artifact
          .upsert({
            where: { taskId_name: { taskId, name: aName } },
            create: { id, taskId, messageId: assistantMsg.id, name: aName, content },
            update: { content, messageId: assistantMsg.id },
          })
          .catch((err: unknown) =>
            console.error('main-run.artifact_flush_failed', { taskId, artifactName: aName, err }),
          );
      }
      await remapArtifacts(prisma, taskId, toolCallMsgIds, assistantMsg.id, runStartedAt);
      yield { type: 'stream_done', messageId: assistantMsg.id };
      return;
    }

    toolCallMsgIds.add(assistantMsg.id);

    // 4. Execute tool calls in parallel batches
    const toolResultMsgs: LLMMessage[] = [];
    const toolResultIds = iterToolCalls.map(() => randomUUID());
    const toolResultRows: Array<{
      id: string;
      taskId: string;
      role: MessageRole;
      content: string;
      parentId: string;
    }> = [];

    // Cap spawn_agent calls per turn
    const overflowAgentIds = new Set<string>();
    {
      let agentCount = 0;
      for (const tc of iterToolCalls) {
        if (tc.name === 'spawn_agent') {
          agentCount++;
          if (agentCount > MAX_AGENTS_PER_TURN) overflowAgentIds.add(tc.id);
        }
      }
    }
    const executableToolCalls = iterToolCalls.filter((tc) => !overflowAgentIds.has(tc.id));

    const batches = partitionBatches(executableToolCalls);
    const resultsMap = new Map<string, string>();
    for (const id of overflowAgentIds) {
      resultsMap.set(
        id,
        JSON.stringify({
          error: `Spawn-agent limit (${MAX_AGENTS_PER_TURN}/turn) reached. Re-call this agent in the next turn.`,
          code: 'AgentLimitPerTurn',
        }),
      );
    }

    const toolCtx = {
      prisma,
      taskId,
      userId,
      messageId: lastAssistantMsgId,
      signal,
      readCache,
      artifactBuffer,
    };
    for (const batch of batches) {
      const chunkSize = batch.isConcurrencySafe ? MAX_CONCURRENT_TOOLS : 1;
      for (let i = 0; i < batch.toolCalls.length; i += chunkSize) {
        const chunk = batch.toolCalls.slice(i, i + chunkSize);
        const chunkResults = yield* execParallel(
          chunk,
          tools,
          toolCtx,
          iterText,
          loopDetector,
          iteration,
          activeToolNames,
        );
        for (const [k, v] of chunkResults) resultsMap.set(k, v);

        // Activate tools enabled by get_tool calls
        for (const tc of chunk) {
          if (tc.name === 'get_tool') {
            const name = (tc.args as { name?: string }).name;
            if (name && name !== 'list' && tools.some((h) => h.name === name))
              activeToolNames.add(name);
          }
        }
      }
    }

    // Collect results in original call order
    for (let i = 0; i < iterToolCalls.length; i++) {
      const tc = iterToolCalls[i]!;
      const result = resultsMap.get(tc.id) ?? JSON.stringify({ error: 'tool result missing' });
      // Log tool result
      const isErr = result.startsWith('Error:') || result.includes('"error"');
      const resultPreview = result.slice(0, 300).replace(/\n/g, ' ');
      console.log(`[main] ${isErr ? '❌' : '✅'} ${tc.name} result: ${resultPreview}${result.length > 300 ? '...' : ''}`);
      const truncated =
        result.length > 100_000
          ? `${result.slice(0, 100_000)}\n[TRUNCATED — result exceeded 100k chars]`
          : result;
      const parentId = i === 0 ? lastMsgId : toolResultIds[i - 1]!;
      toolResultRows.push({
        id: toolResultIds[i]!,
        taskId,
        role: MessageRole.tool,
        content: JSON.stringify({ tool_call_id: tc.id, result: truncated }),
        parentId,
      });
      toolResultMsgs.push({ role: 'tool', tool_call_id: tc.id, content: truncated });
    }

    // Persist tool result rows
    if (toolResultRows.length > 0) {
      let dbParentId = lastMsgId;
      for (let i = 0; i < toolResultRows.length; i++) {
        const row = toolResultRows[i]!;
        try {
          await prisma.message.create({ data: { ...row, parentId: dbParentId } });
          dbParentId = toolResultIds[i]!;
        } catch (err) {
          console.error('main-run.tool_result_persist_failed', { taskId, iteration, toolCallIndex: i, err });
          const tc = iterToolCalls[i]!;
          try {
            const fallback = await prisma.message.create({
              data: {
                id: randomUUID(),
                taskId,
                role: MessageRole.tool,
                content: JSON.stringify({
                  tool_call_id: tc.id,
                  result: JSON.stringify({ error: 'tool result could not be persisted' }),
                }),
                parentId: dbParentId,
              },
            });
            dbParentId = fallback.id;
          } catch (fallbackErr) {
            console.error('main-run.tool_result_persist_both_failed', { primaryErr: err, fallbackErr, taskId, callId: tc.id });
            yield { type: 'stream_error', message: 'Failed to save tool result. Try again.' };
            return;
          }
        }
      }
      lastMsgId = dbParentId;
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
          type: 'function' as const,
          function: { name: tc.name, arguments: JSON.stringify(tc.args) },
        })),
      },
      ...toolResultMsgs,
    );
  }

  // MAX_ITERATIONS hit
  if (toolCallMsgIds.size > 0) {
    try {
      const capMsg = await prisma.message.create({
        data: {
          taskId,
          role: 'assistant',
          content: '[Stopped — tool call limit reached]',
          parentId: lastMsgId,
        },
      });
      await remapArtifacts(prisma, taskId, toolCallMsgIds, capMsg.id, runStartedAt);
    } catch (err) {
      console.warn('main-run.iteration_cap_remap_failed', { taskId, err });
    }
  }

  yield {
    type: 'stream_error',
    message: 'Agent reached the tool call limit. Simplify your request or start a new task.',
  };
}