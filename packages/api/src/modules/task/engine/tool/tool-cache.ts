/**
 * Per-run cache for read_file dedup.
 * Tracks fingerprints of files read within a single task run.
 * Identical reads return a stub instead of re-reading.
 */

export interface ReadCache {
  has(fingerprint: string): boolean;
  add(fingerprint: string): void;
  clear(): void;
}

export function createReadCache(): ReadCache {
  const fingerprints = new Set<string>();

  return {
    has: (fingerprint: string) => fingerprints.has(fingerprint),
    add: (fingerprint: string) => {
      fingerprints.add(fingerprint);
    },
    clear: () => {
      fingerprints.clear();
    },
  };
}

/**
 * Default per-tool result character cap.
 */
export const DEFAULT_RESULT_CAP = 10_000;

/**
 * Caps for specific tools.
 */
export const TOOL_RESULT_CAPS: Record<string, number> = {
  read_file: 30_000,
};

/**
 * Truncate a tool result string to the cap for the given tool.
 * Uses head+tail truncation to preserve beginning and end.
 */
export function truncateResult(toolName: string, result: string): string {
  const cap = TOOL_RESULT_CAPS[toolName] ?? DEFAULT_RESULT_CAP;
  if (result.length <= cap) return result;

  const headLen = Math.floor(cap * 0.4);
  const tailLen = cap - headLen;
  const head = result.slice(0, headLen);
  const tail = result.slice(-tailLen);

  return `${head}\n[...${result.length - cap} characters truncated...]\n${tail}`;
}
