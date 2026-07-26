import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ToolContext, ToolHandler } from '../../engine/types';
import { hasPathTraversal } from '../../engine/tool/path-guards';

export const writeFileTool: ToolHandler = {
  name: 'write_file',
  displayName: 'Write File',
  description:
    'Write content to a file. Creates parent directories if needed. Overwrites existing files.',
  parameters: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to write to (relative to task working directory)',
      },
      content: {
        type: 'string',
        description: 'Content to write to the file',
      },
    },
    required: ['path', 'content'],
  },

  async execute(args, ctx: ToolContext): Promise<string> {
    const { path, content } = args as { path: string; content: string };
    if (!path || hasPathTraversal(path)) {
      return 'Error: Invalid path — path traversal sequences not allowed.';
    }
    if (typeof content !== 'string') {
      return 'Error: content must be a string.';
    }

    const resolvedPath = ctx.path ? join(ctx.path, path) : path;

    try {
      await mkdir(dirname(resolvedPath), { recursive: true });

      // Dashboard versioning: if writing dashboard-spec.json and one already
      // exists for this task, archive the old one as dashboard-spec.v{N}.json
      // before overwriting. This preserves previous dashboards so users can
      // switch back to them in the sidebar.
      if (path === 'dashboard-spec.json') {
        const existing = await ctx.prisma.artifact.findUnique({
          where: { taskId_name: { taskId: ctx.taskId, name: 'dashboard-spec.json' } },
        });
        if (existing) {
          // Count existing archived versions to determine next version number
          const archived = await ctx.prisma.artifact.findMany({
            where: { taskId: ctx.taskId, name: { startsWith: 'dashboard-spec.v' } },
            select: { name: true },
          });
          const maxVersion = archived.reduce((max, a) => {
            const match = a.name.match(/^dashboard-spec\.v(\d+)\.json$/);
            return match ? Math.max(max, parseInt(match[1], 10)) : max;
          }, 0);
          const archivedName = `dashboard-spec.v${maxVersion + 1}.json`;

          // Rename the old artifact record
          await ctx.prisma.artifact.update({
            where: { id: existing.id },
            data: { name: archivedName },
          });

          // Also rename on filesystem if path is set
          if (ctx.path) {
            const { rename: fsRename } = await import('node:fs/promises');
            const oldFsPath = join(ctx.path, 'dashboard-spec.json');
            const newFsPath = join(ctx.path, archivedName);
            try { await fsRename(oldFsPath, newFsPath); } catch { /* file may not exist on disk yet */ }
          }

          // Update artifact buffer if the old spec was staged there
          if (ctx.artifactBuffer?.has('dashboard-spec.json')) {
            const old = ctx.artifactBuffer.get('dashboard-spec.json')!;
            ctx.artifactBuffer.set(archivedName, old);
          }

          // Emit archive event so frontend learns about the old version in real time
          ctx.emit?.({
            type: 'file_artifact',
            id: existing.id,
            name: archivedName,
            content: existing.content,
            messageId: existing.messageId ?? null,
            path: ctx.path ? join(ctx.path, archivedName) : archivedName,
          });
        }
      }

      // Stage write in artifact buffer for atomic flush on stream completion
      const id = randomUUID();
      if (ctx.artifactBuffer) {
        ctx.artifactBuffer.set(path, { id, content });
      }

      // Also write to filesystem immediately for agents that need to read back
      const { writeFile: fsWriteFile } = await import('node:fs/promises');
      await fsWriteFile(resolvedPath, content, 'utf-8');

      // Persist to DB
      await ctx.prisma.artifact.upsert({
        where: { taskId_name: { taskId: ctx.taskId, name: path } },
        create: { id, taskId: ctx.taskId, messageId: ctx.messageId ?? null, name: path, content },
        update: { content, messageId: ctx.messageId ?? null },
      });

      ctx.emit?.({
        type: 'file_artifact',
        id,
        name: path,
        content,
        messageId: ctx.messageId ?? null,
        path: resolvedPath,
      });

      return `File written: ${path}`;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return `Error writing file "${path}": ${message}`;
    }
  },
};