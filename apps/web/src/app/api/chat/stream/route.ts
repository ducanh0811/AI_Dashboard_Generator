import { loadSystemPromptDef, readSessionPrompt } from '@ds471/api/prompt';
import { resolveTools } from '@ds471/api';
import { mainRun } from '@ds471/api';
import { PrismaClient } from '@ds471/db';
import { NextRequest } from 'next/server';

/**
 * SSE streaming endpoint for the main orchestrator loop.
 * POST /api/chat/stream
 *
 * Body: { taskId?: string, message: string, fileContext?: string, filePath?: string }
 *
 * If taskId is provided, continues an existing conversation.
 * If not, creates a new task.
 *
 * Returns SSE events matching MainStreamEvent types:
 *  - { type: 'task_created', taskId }  (sent first so client can track)
 *  - { type: 'main_text', delta }
 *  - { type: 'main_think', delta }
 *  - { type: 'main_tool', callId, toolName, displayName, args }
 *  - { type: 'main_result', callId, result, status }
 *  - { type: 'agent_start', callId, agentName, agentDisplayName }
 *  - { type: 'agent_text', callId, delta }
 *  - { type: 'agent_tool', callId, toolName, displayName, args, toolCallId }
 *  - { type: 'agent_result', callId, toolCallId, result }
 *  - { type: 'agent_done', callId, status, summary }
 *  - { type: 'file_artifact', id, name, content, messageId }
 *  - { type: 'stream_done', messageId }
 *  - { type: 'stream_error', message }
 */

interface ChatRequest {
  taskId?: string;
  message: string;
  fileContext?: string;
  filePath?: string;
}

export const runtime = 'nodejs';
export const maxDuration = 300;

const prisma = new PrismaClient();

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ChatRequest;
    const { taskId: existingTaskId, message, fileContext, filePath } = body;

    if (!message || typeof message !== 'string') {
      return new Response(JSON.stringify({ error: 'Message is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const userId = 'default-user';

    // Find or create task
    let taskId: string;
    let parentId: string | null = null;

    if (existingTaskId) {
      const task = await prisma.task.findUnique({ where: { id: existingTaskId } });
      if (!task) {
        return new Response(JSON.stringify({ error: 'Task not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      taskId = existingTaskId;

      // Find the last message to use as parent
      const lastMsg = await prisma.message.findFirst({
        where: { taskId },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      parentId = lastMsg?.id ?? null;
    } else {
      // Derive a short title from the user's first message
      const title = message.replace(/\s+/g, ' ').trim().slice(0, 80) || 'New conversation';
      const task = await prisma.task.create({
        data: { userId, type: 'dashboard', title },
      });
      taskId = task.id;
    }

    // Persist user message — include file path and preview for the LLM
    let fullMessage = message;
    if (filePath || fileContext) {
      const parts: string[] = [];
      if (filePath) {
        // Normalize backslashes to forward slashes so the LLM doesn't
        // mangle Windows paths (e.g. C:\Users\... → \U treated as escape)
        const safePath = filePath.replace(/\\/g, '/');
        parts.push(`[Data file uploaded — use this file path with pandas_analyze tool]:\nFile path: ${safePath}`);
      }
      if (fileContext) {
        parts.push(`[Data preview — first ~4000 chars of file content]:\n${fileContext}`);
      }
      // A sentinel terminates the injected data context so the GET /api/tasks/:id
      // endpoint can reliably strip it when replaying history (the file preview
      // contains arbitrary newlines, so a plain \n\n split would be ambiguous).
      fullMessage = `${parts.join('\n\n')}\n\n[END DATA CONTEXT]\n\n${message}`;
    }

    const userMsg = await prisma.message.create({
      data: {
        taskId,
        role: 'user',
        content: fullMessage,
        parentId,
      },
    });

    // Load system prompt (behavior rules) + session prompt (workflow + tools)
    const systemDef = loadSystemPromptDef('main');
    const sessionPrompt = readSessionPrompt('session-main');

    // Resolve tools from system prompt frontmatter, fallback to session tools
    const tools = resolveTools(systemDef.tools.length > 0 ? systemDef.tools : sessionPrompt.tools);

    const abortController = new AbortController();

    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();

        function sendEvent(data: Record<string, unknown>) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        }

        // Send task ID so the frontend can reuse it for subsequent messages
        sendEvent({ type: 'task_created', taskId });

        try {
          for await (const event of mainRun(
            { prisma, taskId },
            {
              userMessage: fullMessage,
              parentId: userMsg.id,
              preSaved: true,
              msgId: userMsg.id,
              tools,
              systemPrompt: systemDef.body,
              sessionPrompt: sessionPrompt.prompt,
              userId,
              signal: abortController.signal,
            },
          )) {
            sendEvent(event);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Stream interrupted';
          console.error('chat/stream error:', msg);
          sendEvent({ type: 'stream_error', message: `Connection to model interrupted: ${msg}` });
        } finally {
          controller.close();
        }
      },

      cancel() {
        abortController.abort();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (err) {
    console.error('chat/stream setup error:', err);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    );
  }
}