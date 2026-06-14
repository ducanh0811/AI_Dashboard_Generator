import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './frontmatter-parser';
import { readPrompt, TASK_MODULE_ROOT } from './read-prompt';

const SYSTEM_DIR = join(TASK_MODULE_ROOT, 'context/core/system');
const SESSION_DIR = join(TASK_MODULE_ROOT, 'context/core/session');

const systemCache = new Map<string, { content: string; expires: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Load and concatenate all system prompts.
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
