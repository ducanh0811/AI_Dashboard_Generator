import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ToolContext, ToolHandler } from '../../engine/types';
import { hasPathTraversal } from '../../engine/tool/path-guards';
import { truncateResult } from '../../engine/tool/tool-cache';

export const readFileTool: ToolHandler = {
  name: 'read_file',
  displayName: 'Read File',
  description:
    'Read the contents of a file. Returns the file text. Use this to inspect files before editing or to extract data.',
  parameters: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to the file to read (relative to task working directory)',
      },
    },
    required: ['path'],
  },

  async execute(args, ctx: ToolContext): Promise<string> {
    const { path } = args as { path: string };
    if (!path || hasPathTraversal(path)) {
      return 'Error: Invalid path — path traversal sequences not allowed.';
    }

    // Resolve relative to task path or cwd
    const resolvedPath = ctx.path ? join(ctx.path, path) : path;

    try {
      const content = await readFile(resolvedPath, 'utf-8');
      return truncateResult('read_file', content);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return `Error reading file "${path}": ${message}`;
    }
  },
};