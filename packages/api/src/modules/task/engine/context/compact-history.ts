import type { PrismaClient, Prisma } from '@ds471/db';
import { MessageRole } from '@ds471/db';
import { createLLMClient, getLLMModel } from '../../../../lib/llm/index';
import { buildHistory } from './build-history';

// ~125k tokens → compact before filling half the 200k window.
export const COMPACT_CHAR_THRESHOLD = 500_000;

const MIN_TO_SUMMARIZE = 4;
const MIN_TO_KEEP = 4;
const IDEAL_KEEP = 30;

interface DbMessage {
  id: string;
  role: string;
  content: string | null;
  parentId: string | null;
  thinking?: string | null;
  attachments?: string | null;
}

export interface CompactionResult {
  summary: string;
  keptPath: DbMessage[];
}

export interface CompactionOptions {
  signal?: AbortSignal;
}

const COMPACT_SYSTEM = `You are a conversation summarizer. Create a concise but complete summary of this conversation that will replace the full history so the conversation can continue seamlessly.

Preserve:
- All decisions made and their rationale
- File paths, code snippets, configurations discussed or created
- Current state of any ongoing work
- Tool calls and significant results
- Errors encountered and how they were resolved
- The user's goals and what has been accomplished

Write as a structured narrative. Be comprehensive.`;

/**
 * Attempt to compact the conversation history using an LLM summary.
 */
export async function compactHistoryIfNeeded(
  prisma: PrismaClient,
  taskId: string,
  path: DbMessage[],
  opts: CompactionOptions = {},
): Promise<CompactionResult | null> {
  if (path.length < MIN_TO_SUMMARIZE + MIN_TO_KEEP) return null;

  let splitIdx = Math.max(MIN_TO_SUMMARIZE, path.length - IDEAL_KEEP);
  while (splitIdx < path.length - MIN_TO_KEEP && path[splitIdx]?.role !== 'assistant') {
    splitIdx++;
  }

  if (splitIdx <= MIN_TO_SUMMARIZE - 1 || splitIdx >= path.length - MIN_TO_KEEP) return null;

  const toSummarize = path.slice(0, splitIdx);
  const keptPath = path.slice(splitIdx);

  try {
    const llm = createLLMClient();
    const summaryMessages = buildHistory(toSummarize);
    summaryMessages.push({
      role: 'user',
      content: 'Please summarize the conversation above comprehensively.',
    });

    let summary = '';
    for await (const chunk of llm.stream({
      model: getLLMModel(),
      system: COMPACT_SYSTEM,
      messages: summaryMessages,
      tools: [],
      limits: { output: 8_192 },
      signal: opts.signal,
    })) {
      if (chunk.type === 'text_delta') summary += chunk.delta;
      else if (chunk.type === 'error') {
        console.error('compact-history.llm_error', chunk.message);
        return null;
      }
    }

    if (!summary.trim()) {
      console.warn('compact-history.empty_summary', taskId);
      return null;
    }

    const compactMsgId = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const created = await tx.message.create({
        data: {
          taskId,
          role: MessageRole.compact,
          content: summary,
          parentId: toSummarize[toSummarize.length - 1]?.id ?? null,
        },
        select: { id: true },
      });
      await tx.message.update({
        where: { id: keptPath[0]!.id },
        data: { parentId: created.id },
      });
      return created.id;
    });

    return { summary, keptPath };
  } catch (err) {
    console.error('compact-history.failed', taskId, err);
    return null;
  }
}
