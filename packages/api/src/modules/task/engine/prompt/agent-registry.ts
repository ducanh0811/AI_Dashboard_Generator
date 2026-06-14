import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './frontmatter-parser';
import { readPrompt, TASK_MODULE_ROOT } from './read-prompt';

export interface AgentDefinition {
  name: string;
  displayName: string;
  description: string;
  tools?: string;
  disallowedTools?: string;
  maxTurns?: number;
  maxTokens?: number;
  temperature?: number;
  model?: string;
  skills?: string[];
  body: string;
}

const AGENT_DIR = join(TASK_MODULE_ROOT, 'context/plugin/agent');

const cache = new Map<string, { agent: AgentDefinition; expires: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

function walkDir(dir: string): string[] {
  const files: string[] = [];
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...walkDir(fullPath));
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        files.push(fullPath);
      }
    }
  } catch {
    return [];
  }
  return files;
}

/**
 * Load all agent definitions from the context directory.
 */
export function loadAgentRegistry(): Map<string, AgentDefinition> {
  const registry = new Map<string, AgentDefinition>();
  const files = walkDir(AGENT_DIR);

  for (const file of files) {
    const content = readPrompt(file.replace(TASK_MODULE_ROOT + '/', ''));
    if (!content) continue;

    const { frontmatter, body } = parseFrontmatter(content);
    if (!frontmatter.name) continue;

    const agent: AgentDefinition = {
      name: frontmatter.name,
      displayName: frontmatter.displayName || frontmatter.name,
      description: frontmatter.description || '',
      tools: frontmatter.tools,
      disallowedTools: frontmatter.disallowedTools,
      maxTurns: frontmatter.maxTurns ? parseInt(frontmatter.maxTurns, 10) : undefined,
      maxTokens: frontmatter.maxTokens ? parseInt(frontmatter.maxTokens, 10) : undefined,
      temperature: frontmatter.temperature ? parseFloat(frontmatter.temperature) : undefined,
      model: frontmatter.model,
      skills: frontmatter.skills ? frontmatter.skills.split(',').map((s: string) => s.trim()) : [],
      body,
    };

    registry.set(agent.name, agent);
  }

  return registry;
}

/**
 * Get a single agent definition by name (cached).
 */
export function getAgentDefinition(name: string): AgentDefinition | null {
  const cached = cache.get(name);
  if (cached && cached.expires > Date.now()) {
    return cached.agent;
  }

  const relativePath = `context/plugin/agent/${name.replace('/', '-')}.md`;
  const content = readPrompt(relativePath);
  if (!content) return null;

  const { frontmatter, body } = parseFrontmatter(content);
  if (!frontmatter.name) return null;

  const agent: AgentDefinition = {
    name: frontmatter.name,
    displayName: frontmatter.displayName || frontmatter.name,
    description: frontmatter.description || '',
    tools: frontmatter.tools,
    disallowedTools: frontmatter.disallowedTools,
    maxTurns: frontmatter.maxTurns ? parseInt(frontmatter.maxTurns, 10) : undefined,
    maxTokens: frontmatter.maxTokens ? parseInt(frontmatter.maxTokens, 10) : undefined,
    temperature: frontmatter.temperature ? parseFloat(frontmatter.temperature) : undefined,
    model: frontmatter.model,
    skills: frontmatter.skills ? frontmatter.skills.split(',').map((s: string) => s.trim()) : [],
    body,
  };

  cache.set(name, { agent, expires: Date.now() + CACHE_TTL });
  return agent;
}

/**
 * List all available skill names.
 */
export function listSkillNames(): string[] {
  const skillDir = join(TASK_MODULE_ROOT, 'context/plugin/skill');
  try {
    return readdirSync(skillDir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => f.replace('.md', ''));
  } catch {
    return [];
  }
}
