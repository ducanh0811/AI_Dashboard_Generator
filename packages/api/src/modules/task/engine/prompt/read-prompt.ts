import { existsSync, readFileSync } from 'node:fs';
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

const DEFAULT_TASK_MODULE_ROOT = join(_here, '..', '..');
const TASK_ROOT_MARKER = join('context', 'core', 'system', 'system-prompt.md');

function candidateRootsFromCwd(): string[] {
  if (typeof process === 'undefined' || typeof process.cwd !== 'function') {
    return [];
  }

  const roots: string[] = [];
  let current = process.cwd();
  while (true) {
    roots.push(join(current, 'packages', 'api', 'src', 'modules', 'task'));
    roots.push(join(current, 'src', 'modules', 'task'));
    roots.push(current);

    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return roots;
}

function findTaskModuleRoot(): string {
  const candidates = [DEFAULT_TASK_MODULE_ROOT, ...candidateRootsFromCwd()];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (existsSync(join(candidate, TASK_ROOT_MARKER))) {
      return candidate;
    }
  }

  return DEFAULT_TASK_MODULE_ROOT;
}

/** Task module root: `<...>/task/` */
export const TASK_MODULE_ROOT = findTaskModuleRoot();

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
