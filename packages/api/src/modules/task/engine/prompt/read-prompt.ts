import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Prompt directory absolute path.
 */
const _here =
  typeof __dirname !== 'undefined' && !__dirname.startsWith('/ROOT')
    ? __dirname
    : dirname(fileURLToPath(import.meta.url));

/** Engine directory: `<...>/task/engine/` */
export const ENGINE_DIR = join(_here, '..');

/** Task module root: `<...>/task/` */
export const TASK_MODULE_ROOT = join(_here, '..', '..');

/**
 * Check for path traversal attempts.
 */
function hasPathTraversal(path: string): boolean {
  return path.includes('..') || path.startsWith('/');
}

/**
 * Read a prompt file by path relative to the task module root.
 * e.g. readPrompt('context/core/system/system.md')
 */
export function readPrompt(relativePath: string): string {
  if (hasPathTraversal(relativePath)) {
    console.warn('prompt.readPrompt_traversal_blocked', relativePath);
    return '';
  }
  try {
    return readFileSync(join(TASK_MODULE_ROOT, relativePath), 'utf-8');
  } catch {
    console.warn('prompt.readPrompt_file_not_found', relativePath);
    return '';
  }
}
