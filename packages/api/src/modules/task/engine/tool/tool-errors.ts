/**
 * Format an error envelope for tool execution failures.
 */
export function errorEnvelope(message: string, code?: string): string {
  return JSON.stringify({ error: message, code });
}

/**
 * Check if an error is an abort error.
 */
export function isAbortError(err: unknown): boolean {
  if (err instanceof Error && err.name === 'AbortError') {
    return true;
  }
  if (typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError') {
    return true;
  }
  return false;
}

/**
 * Format an error result from a tool.
 */
export function errResult(message: string): string {
  return `Error: ${message}`;
}
