import { randomUUID } from 'node:crypto';
import { parseFrontmatter } from '../../engine/prompt/frontmatter-parser';
import { readPrompt } from '../../engine/prompt/read-prompt';
import type { ToolContext, ToolHandler } from '../../engine/types';

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  '': ['create-dashboard', 'create-chat'],
  'create-chat': ['create-dashboard'],
  'create-dashboard': ['edit-dashboard'],
  'edit-dashboard': [],
};

const VALID_TASK_TYPES = new Set(['chat', 'dashboard'] as string[]);

function parseContext(content: string): string {
  const match = content.match(/## Context\n([\s\S]*?)(?=\n##|$)/);
  return match?.[1]?.trim() ?? '';
}

function sanitizeYamlValue(s: string): string {
  return s.replace(/[\r\n]/g, ' ');
}

function sanitizeContext(s: string): string {
  return s.replace(/<\/?system-reminder>/gi, (m) => `[${m.slice(1, -1)}]`);
}

function buildContent(state: {
  type?: string;
  phase?: string;
  title?: string;
  context?: string;
}): string {
  const fmLines = [
    ...(state.type ? [`type: ${state.type}`] : []),
    ...(state.phase ? [`phase: ${state.phase}`] : []),
    ...(state.title ? [`title: ${sanitizeYamlValue(state.title)}`] : []),
  ];
  const parts = fmLines.length > 0 ? [`---\n${fmLines.join('\n')}\n---`] : [];
  if (state.context) parts.push(`\n## Context\n${sanitizeContext(state.context)}`);
  return parts.join('\n');
}

function hasPathSeparator(s: string): boolean {
  return s.includes('/') || s.includes('\\');
}

function errResult(msg: string): string {
  return `Error: ${msg}`;
}

export const setMemory: ToolHandler = {
  name: 'set_memory',
  displayName: 'Set Memory',
  description:
    "Read or update this task's state (type, phase, title, context). " +
    'On first call, provide type + phase to register intent and receive workflow instructions. ' +
    'On subsequent calls, only pass fields that change — omit type/phase for context-only updates. ' +
    'Workflow instructions are returned only on phase transitions, not on every call. ' +
    'Phase transitions are one-way and enforced server-side.',
  parameters: {
    type: 'object',
    properties: {
      type: {
        type: 'string',
        enum: ['chat', 'dashboard'],
        description:
          'Task type. Required on first call to register intent. ' +
          'dashboard is for AI-generated dashboards.',
      },
      phase: {
        type: 'string',
        description:
          'Workflow phase to transition to. ' +
          'Required to change phase; omit if only updating title/context. ' +
          'chat: create-chat → create-dashboard. ' +
          'dashboard: create-dashboard → edit-dashboard.',
      },
      title: {
        type: 'string',
        description: 'Short task label for sidebar (3-6 words)',
      },
      context: {
        type: 'string',
        description: '1-2 sentences summarizing the task goal',
      },
    },
    required: [],
  },

  async execute(args, ctx: ToolContext) {
    const input = args as { type?: string; phase?: string; title?: string; context?: string };

    if (input.type && !VALID_TASK_TYPES.has(input.type))
      return errResult(`Invalid type "${input.type}". Allowed: ${[...VALID_TASK_TYPES].join(', ')}.`);
    if (input.title && input.title.length > 100)
      return errResult('title too long (max 100 characters).');
    if (input.context && input.context.length > 2000)
      return errResult('context too long (max 2000 characters).');

    const existing = await ctx.prisma.artifact.findUnique({
      where: { taskId_name: { taskId: ctx.taskId, name: 'memory.md' } },
      select: { content: true },
    });
    const prev = existing?.content ?? '';
    const prevFm = parseFrontmatter(prev).frontmatter;
    const prevPhase = prevFm.phase ?? '';
    const prevType = prevFm.type;

    const resolvedType =
      prevType && prevType !== 'chat'
        ? prevType
        : input.type && VALID_TASK_TYPES.has(input.type)
          ? input.type
          : prevType;

    const resolvedPhase = input.phase ?? prevPhase;
    const phaseChanged = resolvedPhase !== prevPhase;
    if (phaseChanged) {
      const allowed = ALLOWED_TRANSITIONS[prevPhase] ?? [];
      if (!allowed.includes(resolvedPhase)) {
        const allowedStr = allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)';
        console.log(`[set_memory] ❌ transition blocked: "${prevPhase || 'empty'}" → "${resolvedPhase}" (allowed: ${allowedStr})`);
        return errResult(
          `Transition "${prevPhase || 'empty'}" → "${resolvedPhase}" is not allowed. Allowed: ${allowedStr}.`,
        );
      }
      console.log(`[set_memory] 🔄 phase transition: "${prevPhase || 'empty'}" → "${resolvedPhase}" (type: ${resolvedType ?? 'unset'})`);
    } else {
      console.log(`[set_memory] 📝 memory update: type=${resolvedType ?? 'unset'}, phase=${resolvedPhase}, title=${input.title ?? '(unchanged)'}, context=${(input.context ?? '').slice(0, 80)}`);
    }

    const merged = {
      type: resolvedType,
      phase: resolvedPhase || undefined,
      title: input.title ?? prevFm.title,
      context: input.context ?? parseContext(prev),
    };

    const content = buildContent(merged);

    const id = randomUUID();
    await ctx.prisma.$executeRaw`
      INSERT INTO "Artifact" (id, "taskId", "messageId", name, content, "createdAt")
      VALUES (${id}, ${ctx.taskId}, ${ctx.messageId ?? null}, ${'memory.md'}, ${content}, NOW())
      ON CONFLICT ("taskId", name)
      DO UPDATE SET content = EXCLUDED.content, "messageId" = EXCLUDED."messageId"
    `;

    if (merged.title) {
      try {
        await ctx.prisma.task.update({ where: { id: ctx.taskId }, data: { title: merged.title } });
        // Notify the frontend so the sidebar can update the task title in real time
        ctx.emit?.({ type: 'task_meta', taskType: merged.type ?? null, taskTitle: merged.title });
      } catch {
        console.warn('memory.title_sync_failed', ctx.taskId);
      }
    }

    if (ctx.artifactBuffer) {
      ctx.artifactBuffer.set('memory.md', { id, content });
    }

    // Only return workflow instructions on phase transition — not on every call.
    // The workflow is already injected into the system context via injectWorkflow(),
    // so returning it here on non-transition calls floods the context and causes
    // the LLM to re-follow the same workflow, triggering LoopDetector.
    if (phaseChanged && resolvedPhase && resolvedType) {
      if (hasPathSeparator(resolvedPhase) || hasPathSeparator(resolvedType)) {
        console.warn('memory.path_traversal_blocked', { taskId: ctx.taskId, resolvedType, resolvedPhase });
        return errResult('Invalid phase or type.');
      }
      const workflowContent = readPrompt(
        `context/plugin/memory/${resolvedType}/${resolvedPhase}.md`,
      );
      if (workflowContent) return workflowContent;
      return errResult(
        `Workflow file not found for type="${resolvedType}" phase="${resolvedPhase}".`,
      );
    }

    const parts: string[] = [`Memory updated — type: ${merged.type ?? 'unset'}, phase: ${merged.phase ?? 'unset'}.`];
    if (phaseChanged) parts.push(`Phase transitioned: ${prevPhase || '(empty)'} → ${resolvedPhase}.`);
    if (!phaseChanged && Object.keys(input).length > 0) parts.push('No phase change — workflow unchanged.');
    return parts.join(' ');
  },
};
