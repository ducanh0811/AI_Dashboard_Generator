import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './frontmatter-parser';
import { readPrompt, TASK_MODULE_ROOT } from './read-prompt';

const SYSTEM_DIR = join(TASK_MODULE_ROOT, 'context/core/system');
const SESSION_DIR = join(TASK_MODULE_ROOT, 'context/core/session');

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
    const files = readdirSync(SYSTEM_DIR)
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
 * Reads from context/system/system-{role}.md with frontmatter parsing.
 * Falls back to the concatenated system dir if role file doesn't exist.
 */
export function loadSystemPromptDef(role: string): SystemDefinition {
  const cacheKey = `def:${role}`;
  const cached = systemCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    return JSON.parse(cached.content);
  }

  // Try role-specific file first: context/system/system-{role}.md
  // Then try: context/core/system/system-{role}.md
  let raw: string | null = null;
  for (const dir of [join(TASK_MODULE_ROOT, 'context/system'), SYSTEM_DIR]) {
    const candidate = readPrompt(
      `${dir === SYSTEM_DIR ? 'context/core/system' : 'context/system'}/system-${role}.md`,
    );
    if (candidate) {
      raw = candidate;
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