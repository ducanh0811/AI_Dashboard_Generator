import type { ToolHandler } from '../types';
import { readFileTool } from '../../tools/file/read-file';
import { writeFileTool } from '../../tools/file/write-file';
import { editFileTool } from '../../tools/file/edit-file';
import { listFileTool } from '../../tools/file/list-file';
import { askUserTool } from '../../tools/main/ask-user';
import { setMemory } from '../../tools/plugin/set-memory';
import { spawnAgent } from '../../tools/plugin/spawn-agent';
import { getSkillTool } from '../../tools/plugin/get-skill';
import { getToolTool } from '../../tools/plugin/get-tool';
import { pandasAnalyze } from '../../tools/data/pandas-analyze';
import { dataAnalyzerTool } from '../../tools/data/data-analyzer-tool';

const _baseTools: ToolHandler[] = [
  readFileTool,
  writeFileTool,
  editFileTool,
  listFileTool,
  askUserTool,
  setMemory,
  spawnAgent,
  getSkillTool,
  getToolTool,
  pandasAnalyze,
  dataAnalyzerTool,
];

export const MAIN_TOOLS: ToolHandler[] = [..._baseTools];

// Agent tools: subset for subagent use — no orchestration tools
export const AGENT_TOOLS: ToolHandler[] = [
  readFileTool,
  writeFileTool,
  editFileTool,
  listFileTool,
  pandasAnalyze,
  dataAnalyzerTool,
];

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
  'get_skill',
  'get_tool',
  'pandas_analyze',
]);

export const ASK_BYPASS = new Set([...READ_ONLY_TOOLS, 'ask_user', 'spawn_agent', 'set_memory']);

export const VISIBLE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'spawn_agent',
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