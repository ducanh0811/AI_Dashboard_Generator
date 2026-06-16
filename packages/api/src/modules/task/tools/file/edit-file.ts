import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ToolContext, ToolHandler } from '../../engine/types';
import { hasPathTraversal } from '../../engine/tool/path-guards';

export const editFileTool: ToolHandler = {
  name: 'edit_file',
  displayName: 'Edit File',
  description:
    'Edit a file by replacing exact string matches. Provide old_string (must be unique in the file) and new_string. Returns the number of replacements made.',
  parameters: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to the file to edit (relative to task working directory)',
      },
      old_string: {
        type: 'string',
        description: 'Exact text to find and replace (must be unique in the file)',
      },
      new_string: {
        type: 'string',
        description: 'Text to replace old_string with',
      },
    },
    required: ['path', 'old_string', 'new_string'],
  },

  async execute(args, ctx: ToolContext): Promise<string> {
    const { path, old_string, new_string } = args as { path: string; old_string: string; new_string: string };
    if (!path || hasPathTraversal(path)) {
      return 'Error: Invalid path — path traversal sequences not allowed.';
    }
    if (!old_string) {
      return 'Error: old_string must be non-empty.';
    }
    if (old_string === new_string) {
      return 'Error: old_string and new_string are identical — no change needed.';
    }

    const resolvedPath = ctx.path ? join(ctx.path, path) : path;

    try {
      const content = await readFile(resolvedPath, 'utf-8');
      const occurrences = content.split(old_string).length - 1;
      if (occurrences === 0) {
        return `Error: old_string not found in "${path}". No edits made.`;
      }
      if (occurrences > 1) {
        return `Error: old_string appears ${occurrences} times in "${path}" — it must be unique. Provide more context to make it unique.`;
      }

      const newContent = content.replace(old_string, new_string);
      await writeFile(resolvedPath, newContent, 'utf-8');

      // Update artifact buffer
      if (ctx.artifactBuffer) {
        ctx.artifactBuffer.set(path, { id: '', content: newContent });
      }

      return `Edited "${path}": 1 replacement made.`;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return `Error editing file "${path}": ${message}`;
    }
  },
};