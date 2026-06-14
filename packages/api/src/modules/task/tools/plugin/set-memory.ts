import { randomUUID } from 'node:crypto';
import { TaskType } from '@ds471/db';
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
    'Call immediately when user intent is clear to register type + phase — the tool returns workflow instructions to follow. ' +
    'Only pass fields that change — existing values are preserved. ' +
    'Phase transitions are one-way and enforced server-side.',
  parameters: {
    type: 'object',
    properties: {
      type: {
        type: 'string',
        enum: ['chat', 'dashboard'],
        description: 'Task type. dashboard is for AI-generated dashboards.',
      },
      phase: {
        type: 'string',
        description:
          'Workflow to activate. ' +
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
    required: ['type', 'phase', 'title', 'context'],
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
    if (resolvedPhase !== prevPhase) {
      const allowed = ALLOWED_TRANSITIONS[prevPhase] ?? [];
      if (!allowed.includes(resolvedPhase)) {
        const allowedStr = allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)';
        return errResult(
          `Transition "${prevPhase || 'empty'}" → "${resolvedPhase}" is not allowed. Allowed: ${allowedStr}.`,
        );
      }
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
      } catch {
        console.warn('memory.title_sync_failed', ctx.taskId);
      }
    }

    if (ctx.artifactBuffer) {
      ctx.artifactBuffer.set('memory.md', { id, content });
    }

    if (resolvedPhase && resolvedType) {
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

    return `Memory updated — type: ${merged.type ?? 'unset'}, phase: ${merged.phase ?? 'unset'}.`;
  },
};
