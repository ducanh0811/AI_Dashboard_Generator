import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './frontmatter-parser';
import { readPrompt, TASK_MODULE_ROOT } from './read-prompt';

/**
 * Directory layout (matching leadzen-lda pattern):
 *
 *   context/system/          ← Role-based system prompts (preferred)
 *     system-main.md          Primary orchestrator prompt (with tools frontmatter)
 *     system-agent.md         Sub-agent prompt (with tools frontmatter)
 *
 *   context/core/system/      ← Legacy concatenated system prompts (fallback)
 *     system-prompt.md        Concatenated fallback if no role file exists
 *
 *   context/core/session/     ← Session/workflow prompts
 *     session-main.md         Main orchestrator workflow
 *     session-agent.md        Sub-agent workflow
 *
 *   context/plugin/agent/     ← Agent definitions (frontmatter + prompt body)
 *   context/plugin/memory/    ← Workflow phase files
 */
const LEGACY_SYSTEM_DIR = join(TASK_MODULE_ROOT, 'context/core/system');

export type SystemPromptRole = 'main' | 'agent';

export interface SystemDefinition {
  /** System prompt body (frontmatter stripped) — goes in the LLM `system` field. */
  body: string;
  /** Tool names declared in frontmatter — drive resolveTools(). */
  tools: string[];
}

const systemCache = new Map<string, { content: string; expires: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Load the system prompt as a plain string (legacy mode).
 * Concatenates all .md files in context/core/system/.
 */
export function loadSystemPrompt(): string {
  const cached = systemCache.get('system');
  if (cached && cached.expires > Date.now()) {
    return cached.content;
  }

  const parts: string[] = [];
  try {
    const files = readdirSync(LEGACY_SYSTEM_DIR)
      .filter((f) => f.endsWith('.md'))
      .sort();
    for (const file of files) {
      const content = readPrompt(`context/core/system/${file}`);
      if (content) parts.push(content);
    }
  } catch {
    // Directory may not exist yet
  }

  const result = parts.join('\n\n');
  systemCache.set('system', { content: result, expires: Date.now() + CACHE_TTL });
  return result;
}

/**
 * Load a system prompt by role (e.g., 'main', 'agent').
 *
 * Lookup order (matching leadzen-lda pattern):
 * 1. context/system/system-{role}.md  (preferred — role-based with frontmatter)
 * 2. context/core/system/system-{role}.md (fallback)
 * 3. Concatenated legacy system dir + session tools
 */
export function loadSystemPromptDef(role: string): SystemDefinition {
  const cacheKey = `def:${role}`;
  const cached = systemCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    return JSON.parse(cached.content);
  }

  // Try role-specific file: context/system/system-{role}.md (preferred path)
  let raw: string | null = null;
  const candidatePaths = [
    `context/system/system-${role}.md`,
    `context/core/system/system-${role}.md`,
  ];

  for (const path of candidatePaths) {
    const content = readPrompt(path);
    if (content) {
      raw = content;
      break;
    }
  }

  if (raw) {
    const { frontmatter, body } = parseFrontmatter(raw);
    const tools = (frontmatter.tools ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const result: SystemDefinition = { body: body.trim(), tools };
    systemCache.set(cacheKey, { content: JSON.stringify(result), expires: Date.now() + CACHE_TTL });
    return result;
  }

  // Fallback: use loadSystemPrompt() + readSessionPrompt for tools
  const body = loadSystemPrompt();
  const session = readSessionPrompt('session-main');
  return { body, tools: session.tools };
}

/**
 * Load a session prompt and extract its tools list from frontmatter.
 */
export function readSessionPrompt(name: string): { prompt: string; tools: string[] } {
  const content = readPrompt(`context/core/session/${name}.md`);
  if (!content) return { prompt: '', tools: [] };

  const { frontmatter, body } = parseFrontmatter(content);
  const tools = frontmatter.tools
    ? frontmatter.tools
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : [];

  return { prompt: body, tools };
}