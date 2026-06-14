/**
 * Check for path traversal attempts (../ or ..\).
 */
export function hasPathTraversal(path: string): boolean {
  return path.includes('..');
}

/**
 * Check for path separators (/ or \).
 */
export function hasPathSeparator(path: string): boolean {
  return path.includes('/') || path.includes('\\');
}

/**
 * Validate a filename - no path separators, no absolute paths.
 */
export function isValidFilename(name: string): boolean {
  if (!name || name.length > 255) return false;
  if (hasPathTraversal(name)) return false;
  if (name.startsWith('/') || name.startsWith('\\')) return false;
  return true;
}
