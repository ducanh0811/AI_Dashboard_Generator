export interface Frontmatter {
  [key: string]: string | undefined;
}

/**
 * Parse YAML-lite frontmatter from a markdown string.
 * Format: ---\nkey: value\n---\n<body>
 * Returns both frontmatter keys and the remaining body.
 */
export function parseFrontmatter(raw: string): { frontmatter: Frontmatter; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!match) return { frontmatter: {}, body: raw };

  const fm: Frontmatter = {};
  for (const line of match[1]!.split('\n')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (key) fm[key] = value;
  }
  return { frontmatter: fm, body: match[2]!.trim() };
}
