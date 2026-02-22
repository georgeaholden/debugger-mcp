import * as vscode from 'vscode';
import { HttpServer } from './http-server.js';
import { DebugService } from './debug-service.js';
import { SessionTracker } from './session-tracker.js';
import { PortManager } from './port-manager.js';
import { DapTracker } from './dap-tracker.js';
import { DirectClient } from './direct-client.js';
import { McpServerHost } from './mcp-server-host.js';
import { updateClaudeConfig } from './claude-config.js';
import { SidebarProvider } from './sidebar-provider.js';

let httpServer: HttpServer | undefined;
let portManager: PortManager | undefined;
let mcpServerHost: McpServerHost | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const dapTracker = new DapTracker();
  const debugService = new DebugService(dapTracker);
  const sessionTracker = new SessionTracker();
  portManager = new PortManager();

  // Register DAP message tracker for all debug types (intercepts stopped/output events)
  context.subscriptions.push(
    vscode.debug.registerDebugAdapterTrackerFactory('*', dapTracker),
  );

  // Track debug sessions
  context.subscriptions.push(
    vscode.debug.onDidStartDebugSession(session => sessionTracker.add(session)),
    vscode.debug.onDidTerminateDebugSession(session => sessionTracker.remove(session)),
    vscode.debug.onDidChangeActiveDebugSession(session => sessionTracker.setActive(session)),
  );

  // Create in-process MCP server host (supports both Streamable HTTP and SSE transports)
  // Sessions are created on-demand when clients connect — no pre-initialization needed.
  const directClient = new DirectClient(debugService, sessionTracker);
  mcpServerHost = new McpServerHost(directClient);

  // Read preferred port from settings
  const vsConfig = vscode.workspace.getConfiguration('debuggerMcp');
  const preferredPort = vsConfig.get<number>('port', 45557);

  // Start HTTP server with MCP support
  httpServer = new HttpServer(debugService, sessionTracker, portManager.authToken, preferredPort);
  httpServer.setMcpServerHost(mcpServerHost);
  const port = await httpServer.start();
  await portManager.writePort(port);

  const mcpUrl = `http://localhost:${port}/mcp`;

  // Setup sidebar
  const sidebarProvider = new SidebarProvider(context.extensionUri);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewType, sidebarProvider),
  );

  // Update sidebar: server status
  sidebarProvider.updateState({
    serverStatus: 'running',
    port,
    mcpUrl,
  });

  // Auto-configure Claude Code and update sidebar
  function refreshClaudeConfig(): void {
    const autoConfig = vscode.workspace.getConfiguration('debuggerMcp').get<boolean>('autoConfigureClaude', true);
    if (!autoConfig) {
      sidebarProvider.updateState({
        claudeConfigStatus: 'disabled',
        claudeConfigError: undefined,
        claudeConfigDetails: 'Enable in settings: debuggerMcp.autoConfigureClaude',
      });
      return;
    }

    const result = updateClaudeConfig(port);
    if (result.success) {
      sidebarProvider.updateState({
        claudeConfigStatus: 'configured',
        claudeConfigError: undefined,
        claudeConfigDetails: result.details,
      });
    } else {
      sidebarProvider.updateState({
        claudeConfigStatus: 'error',
        claudeConfigError: result.error,
        claudeConfigDetails: undefined,
      });
    }
  }

  // Wire sidebar refresh button
  sidebarProvider.onRefreshConfig(refreshClaudeConfig);

  // Run initial config
  refreshClaudeConfig();

  // Register command for manual config refresh
  context.subscriptions.push(
    vscode.commands.registerCommand('vscode-debugger-mcp.refreshClaudeConfig', () => {
      refreshClaudeConfig();
      vscode.window.showInformationMessage('Debugger MCP: Claude config updated');
    }),
  );

  // Cleanup on deactivation
  context.subscriptions.push({
    dispose: () => {
      mcpServerHost?.close();
      httpServer?.stop();
      portManager?.cleanup();
    },
  });

  // Command to show the server port
  context.subscriptions.push(
    vscode.commands.registerCommand('vscode-debugger-mcp.showPort', () => {
      vscode.window.showInformationMessage(
        `Debugger MCP running on port ${port}\nMCP endpoint: ${mcpUrl}`,
      );
    }),
  );

  console.log(`[vscode-debugger-mcp] MCP server started on ${mcpUrl}`);
}

export function deactivate(): void {
  mcpServerHost?.close();
  httpServer?.stop();
  portManager?.cleanup();
}
