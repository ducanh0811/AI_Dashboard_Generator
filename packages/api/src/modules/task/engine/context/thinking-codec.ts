interface ThinkingData {
  text?: string;
  signature?: string;
  redactedThinkingBlocks?: Array<{ data: string }>;
}

/**
 * Encode thinking text + signature + redacted blocks into a JSON string for DB storage.
 */
export function encodeThinking(data: ThinkingData): string {
  return JSON.stringify(data);
}

/**
 * Decode thinking from DB string back to ThinkingData.
 * Returns empty defaults if parsing fails.
 */
export function decodeThinking(thinking?: string | null): ThinkingData {
  if (!thinking) return { text: '', signature: '', redactedThinkingBlocks: [] };
  try {
    return JSON.parse(thinking) as ThinkingData;
  } catch {
    return { text: '', signature: '', redactedThinkingBlocks: [] };
  }
}
