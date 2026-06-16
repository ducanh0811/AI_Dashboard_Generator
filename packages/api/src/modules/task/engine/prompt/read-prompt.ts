import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Compute the engine directory from the module's own location.
 * Uses __dirname in CJS or import.meta.url in ESM — never process.cwd(),
 * which is unreliable in Next.js (Turbopack may set it to the project root).
 */
const _here =
  typeof __dirname !== 'undefined' && !__dirname.startsWith('/ROOT')
    ? __dirname
    : dirname(fileURLToPath(import.meta.url));

/** Engine directory: `<...>/task/engine/` */
export const ENGINE_DIR = join(_here, '..');

/**
 * Task module root: `<...>/task/`
 *
 * Strategy (matching leadzen-lda):
 * 1. Default from __dirname / import.meta.url — works in both CJS and ESM.
 * 2. Fallback: walk upward from process.cwd() looking for a context marker.
 *    This handles cases where the bundler rewrites __dirname.
 */
const DEFAULT_TASK_MODULE_ROOT = join(_here, '..', '..');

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

/** Marker files that confirm we found the task module root */
const TASK_ROOT_MARKERS = [
  join('context', 'core', 'system', 'system-prompt.md'),
  join('context', 'system', 'system-main.md'),
  join('context', 'plugin', 'agent'),
];

function findTaskModuleRoot(): string {
  // 1. Try the default (computed from __dirname) — fastest and most reliable
  for (const marker of TASK_ROOT_MARKERS) {
    if (existsSync(join(DEFAULT_TASK_MODULE_ROOT, marker))) {
      return DEFAULT_TASK_MODULE_ROOT;
    }
  }

  // 2. Fallback: walk from process.cwd()
  const candidates = candidateRootsFromCwd();
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    for (const marker of TASK_ROOT_MARKERS) {
      if (existsSync(join(candidate, marker))) {
        return candidate;
      }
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
