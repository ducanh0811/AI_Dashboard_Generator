import type { PrismaClient } from '@ds471/db';
import { parseFrontmatter } from '../prompt/frontmatter-parser';
import { readPrompt } from '../prompt/read-prompt';
import { hasPathSeparator } from '../tool/path-guards';

// ---------------------------------------------------------------------------
// loadHistory
// ---------------------------------------------------------------------------

interface DbMessage {
  id: string;
  parentId: string | null;
  role: string;
  content: string | null;
  thinking: string | null;
}

export interface LoadHistoryResult {
  path: DbMessage[];
  compactSummary: string | null;
}

/**
 * Load root→leaf message path for a task. Fetches all messages, walks leaf→root.
 * Stops at the first 'compact' boundary message and returns its content as
 * compactSummary; the boundary message itself is excluded from path.
 */
export async function loadHistory(
  prisma: PrismaClient,
  taskId: string,
  leafId: string,
): Promise<LoadHistoryResult> {
  const all: DbMessage[] = await prisma.message.findMany({
    where: { taskId },
    select: {
      id: true,
      parentId: true,
      role: true,
      content: true,
      thinking: true,
    },
  });
  const map = new Map(all.map((m: DbMessage) => [m.id, m]));
  const path: DbMessage[] = [];
  let compactSummary: string | null = null;
  let cur = map.get(leafId);
  let depth = 0;
  const MAX_DEPTH = 10_000;
  while (cur && depth++ < MAX_DEPTH) {
    if (cur.role === 'compact') {
      compactSummary = cur.content;
      break;
    }
    path.unshift(cur);
    cur = cur.parentId ? map.get(cur.parentId) : undefined;
  }
  return { path, compactSummary };
}

// ---------------------------------------------------------------------------
// injectWorkflow
// ---------------------------------------------------------------------------

/**
 * Auto-load workflow file based on memory.md frontmatter (type + phase).
 * Returns memory content with workflow appended, or original if no transition needed.
 */
export function injectWorkflow(rawMemory: string | null): string | null {
  if (!rawMemory) return rawMemory;
  const { frontmatter: fm } = parseFrontmatter(rawMemory);
  const type = fm.type;
  const phase = fm.phase;
  if (!type || !phase) return rawMemory;
  if (hasPathSeparator(type) || hasPathSeparator(phase)) return rawMemory;
  const workflow = readPrompt(`context/plugin/memory/${type}/${phase}.md`);
  return workflow ? `${rawMemory}\n\n${workflow}` : rawMemory;
}

// ---------------------------------------------------------------------------
// remapArtifacts
// ---------------------------------------------------------------------------

/**
 * Remap artifacts from tool_calls messages (or orphans) to a visible text message.
 */
export async function remapArtifacts(
  prisma: PrismaClient,
  taskId: string,
  toolCallMsgIds: Set<string>,
  targetMsgId: string,
  runStartedAt: Date,
): Promise<void> {
  const remapWhere =
    toolCallMsgIds.size > 0
      ? {
          taskId,
          OR: [
            { messageId: { in: [...toolCallMsgIds] } },
            { messageId: null, createdAt: { gte: runStartedAt } },
          ],
        }
      : { taskId, messageId: null, createdAt: { gte: runStartedAt } };

  try {
    await prisma.artifact.updateMany({ where: remapWhere, data: { messageId: targetMsgId } });
  } catch (err) {
    console.warn('main-helpers.artifact_remap_failed', { taskId, err });
  }
}