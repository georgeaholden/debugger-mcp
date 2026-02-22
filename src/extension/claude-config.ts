import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

const CLAUDE_CONFIG_PATH = path.join(os.homedir(), '.claude.json');
const MCP_SERVER_KEY = 'vscode-debugger';

interface ClaudeConfig {
  mcpServers?: Record<string, any>;
  projects?: Record<string, { mcpServers?: Record<string, any>; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface ClaudeConfigResult {
  success: boolean;
  error?: string;
  details?: string;
}

export function updateClaudeConfig(port: number): ClaudeConfigResult {
  let config: ClaudeConfig = {};

  try {
    if (fs.existsSync(CLAUDE_CONFIG_PATH)) {
      const raw = fs.readFileSync(CLAUDE_CONFIG_PATH, 'utf-8');
      config = JSON.parse(raw);
    }
  } catch {
    config = {};
  }

  const mcpUrl = `http://localhost:${port}/mcp`;
  const httpEntry = { type: 'http', url: mcpUrl };
  let changed = false;

  // Update global config
  if (!config.mcpServers) {
    config.mcpServers = {};
  }
  const existing = config.mcpServers[MCP_SERVER_KEY];
  if (existing?.type !== 'http' || existing?.url !== mcpUrl) {
    config.mcpServers[MCP_SERVER_KEY] = httpEntry;
    changed = true;
  }

  // Update project-level configs that have old entries for this server
  let projectsUpdated = 0;
  if (config.projects) {
    for (const [, project] of Object.entries(config.projects)) {
      const projectServer = project.mcpServers?.[MCP_SERVER_KEY];
      if (projectServer && (projectServer.type !== 'http' || projectServer.url !== mcpUrl)) {
        project.mcpServers![MCP_SERVER_KEY] = httpEntry;
        projectsUpdated++;
        changed = true;
      }
    }
  }

  if (!changed) {
    return { success: true, details: 'Already up to date' };
  }

  try {
    fs.writeFileSync(CLAUDE_CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf-8');
  } catch (err) {
    return {
      success: false,
      error: `Failed to write ${CLAUDE_CONFIG_PATH}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const parts: string[] = ['Updated ~/.claude.json'];
  if (projectsUpdated > 0) {
    parts.push(`Migrated ${projectsUpdated} project config(s) from stdio to HTTP`);
  }

  return { success: true, details: parts.join('. ') };
}
