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