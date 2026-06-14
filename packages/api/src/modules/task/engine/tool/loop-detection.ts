import { createHash } from 'node:crypto';

/**
 * Detects when the LLM is stuck in a loop — making the same tool calls repeatedly.
 * Uses a sliding window of recent tool call hashes.
 */
export class LoopDetector {
  private window: string[] = [];
  private readonly windowSize = 6;
  private warnThreshold = 3;
  private blockThreshold = 5;

  /**
   * Hash a tool call for loop detection.
   */
  private hashToolCall(toolName: string, args: unknown): string {
    const normalized = JSON.stringify({ toolName, args }, Object.keys(args as object).sort());
    return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
  }

  /**
   * Record tool calls and check for loops.
   * Returns: 'ok' | 'warn' | 'blocked'
   */
  record(toolCalls: Array<{ name: string; args: unknown }>): 'ok' | 'warn' | 'blocked' {
    if (toolCalls.length === 0) return 'ok';

    const hash = toolCalls.map((tc) => this.hashToolCall(tc.name, tc.args)).join('|');
    this.window.push(hash);

    if (this.window.length > this.windowSize) {
      this.window.shift();
    }

    // Count occurrences of the current hash in the window
    const currentHash = this.window[this.window.length - 1];
    const count = this.window.filter((h) => h === currentHash).length;

    if (count >= this.blockThreshold) {
      return 'blocked';
    }
    if (count >= this.warnThreshold) {
      return 'warn';
    }
    return 'ok';
  }

  /**
   * Clear the detection window.
   */
  clear(): void {
    this.window = [];
  }
}
