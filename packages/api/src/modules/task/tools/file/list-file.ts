import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ToolContext, ToolHandler } from '../../engine/types';
import { hasPathTraversal } from '../../engine/tool/path-guards';

export const listFileTool: ToolHandler = {
  name: 'list_file',
  displayName: 'List Files',
  description: 'List files and directories at the given path. Returns names, types, and sizes.',
  parameters: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Directory path to list (relative to task working directory). Defaults to "."',
      },
    },
    required: [],
  },

  async execute(args, ctx: ToolContext): Promise<string> {
    const { path = '.' } = args as { path?: string };
    if (hasPathTraversal(path)) {
      return 'Error: Invalid path — path traversal sequences not allowed.';
    }

    const resolvedPath = ctx.path ? join(ctx.path, path) : path;

    try {
      const entries = await readdir(resolvedPath, { withFileTypes: true });
      const results = await Promise.all(
        entries.map(async (entry) => {
          try {
            const fullPath = join(resolvedPath, entry.name);
            const s = await stat(fullPath);
            return `${entry.isDirectory() ? 'DIR' : 'FILE'}  ${s.size.toString().padStart(10)}  ${entry.name}`;
          } catch {
            return `????  ??????????  ${entry.name}`;
          }
        }),
      );

      if (results.length === 0) return '(empty directory)';
      return results.join('\n');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return `Error listing directory "${path}": ${message}`;
    }
  },
};