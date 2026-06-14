import type { ToolHandler } from '../types';

const _baseTools: ToolHandler[] = [];

export const MAIN_TOOLS: ToolHandler[] = [..._baseTools];

export const AGENT_TOOLS: ToolHandler[] = [];

export const agentToolsMap = new Map(AGENT_TOOLS.map((t) => [t.name, t]));

export function resolveTools(
  names: string[],
  pool: ToolHandler[] = MAIN_TOOLS,
): ToolHandler[] {
  const allByName = new Map(pool.map((t) => [t.name, t]));
  return names.flatMap((n) => {
    const t = allByName.get(n);
    return t ? [t] : [];
  });
}

export const READ_ONLY_TOOLS = new Set([
  'read_file',
  'list_file',
  'search_web',
  'fetch_web',
  'get_skill',
  'get_tool',
  'grep_reference',
  'pandas_analyze',
]);

export const ASK_BYPASS = new Set([...READ_ONLY_TOOLS, 'ask_user', 'spawn_agent', 'set_memory']);

export const VISIBLE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'search_web',
  'fetch_web',
  'spawn_agent',
  'spawn_task',
  'generate_image',
  'edit_image',
  'ask_user',
]);

export const CONCURRENT_SAFE = new Set([...READ_ONLY_TOOLS, 'ask_user']);

export interface Batch {
  isConcurrencySafe: boolean;
  toolCalls: Array<{ id: string; name: string; args: unknown }>;
}

export function partitionBatches(
  toolCalls: Array<{ id: string; name: string; args: unknown }>,
): Batch[] {
  return toolCalls.reduce((acc: Batch[], tc) => {
    const safe = CONCURRENT_SAFE.has(tc.name);
    if (safe && acc[acc.length - 1]?.isConcurrencySafe) {
      acc[acc.length - 1]!.toolCalls.push(tc);
    } else {
      acc.push({ isConcurrencySafe: safe, toolCalls: [tc] });
    }
    return acc;
  }, []);
}
