import * as vscode from 'vscode';

export interface SidebarState {
  serverStatus: 'running' | 'stopped' | 'error';
  port: number | null;
  mcpUrl: string | null;
  claudeConfigStatus: 'configured' | 'not_configured' | 'error' | 'disabled';
  claudeConfigError?: string;
  claudeConfigDetails?: string;
}

export class SidebarProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'debuggerMcp.statusView';

  private view: vscode.WebviewView | undefined;
  private state: SidebarState = {
    serverStatus: 'stopped',
    port: null,
    mcpUrl: null,
    claudeConfigStatus: 'not_configured',
  };

  private onRefreshConfigCallback?: () => void;

  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
    };

    webviewView.webview.onDidReceiveMessage((message) => {
      if (message.command === 'refreshClaudeConfig') {
        this.onRefreshConfigCallback?.();
      } else if (message.command === 'copyUrl') {
        if (this.state.mcpUrl) {
          vscode.env.clipboard.writeText(this.state.mcpUrl);
          vscode.window.showInformationMessage('MCP URL copied to clipboard');
        }
      }
    });

    this.updateWebview();
  }

  onRefreshConfig(callback: () => void): void {
    this.onRefreshConfigCallback = callback;
  }

  updateState(partial: Partial<SidebarState>): void {
    this.state = { ...this.state, ...partial };
    this.updateWebview();
  }

  private updateWebview(): void {
    if (!this.view) return;
    this.view.webview.html = this.getHtml();
  }

  private getHtml(): string {
    const { serverStatus, port, mcpUrl, claudeConfigStatus, claudeConfigError, claudeConfigDetails } = this.state;

    const serverStatusIcon = serverStatus === 'running' ? '$(check)' : serverStatus === 'error' ? '$(error)' : '$(circle-slash)';
    const serverStatusColor = serverStatus === 'running' ? 'var(--vscode-testing-iconPassed)' : serverStatus === 'error' ? 'var(--vscode-testing-iconFailed)' : 'var(--vscode-disabledForeground)';
    const serverStatusText = serverStatus === 'running' ? 'Running' : serverStatus === 'error' ? 'Error' : 'Stopped';

    const claudeIcon = claudeConfigStatus === 'configured' ? '$(check)' : claudeConfigStatus === 'error' ? '$(warning)' : claudeConfigStatus === 'disabled' ? '$(circle-slash)' : '$(circle-slash)';
    const claudeColor = claudeConfigStatus === 'configured' ? 'var(--vscode-testing-iconPassed)' : claudeConfigStatus === 'error' ? 'var(--vscode-testing-iconFailed)' : 'var(--vscode-disabledForeground)';
    const claudeText = claudeConfigStatus === 'configured' ? 'Configured' : claudeConfigStatus === 'error' ? 'Error' : claudeConfigStatus === 'disabled' ? 'Disabled' : 'Not configured';

    return /*html*/`<!DOCTYPE html>
<html>
<head>
  <style>
    body {
      padding: 0 12px;
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
    }
    .section {
      margin-bottom: 16px;
    }
    .section-title {
      font-weight: bold;
      margin-bottom: 6px;
      text-transform: uppercase;
      font-size: 11px;
      color: var(--vscode-sideBarSectionHeader-foreground);
      letter-spacing: 0.5px;
    }
    .status-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 4px;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .info-row {
      margin-bottom: 4px;
      color: var(--vscode-descriptionForeground);
    }
    .info-row .label {
      color: var(--vscode-foreground);
    }
    .url-box {
      background: var(--vscode-textCodeBlock-background);
      border: 1px solid var(--vscode-widget-border);
      border-radius: 3px;
      padding: 6px 8px;
      font-family: var(--vscode-editor-font-family);
      font-size: 12px;
      word-break: break-all;
      margin: 6px 0;
      user-select: all;
    }
    .error-text {
      color: var(--vscode-errorForeground);
      font-size: 12px;
      margin-top: 4px;
    }
    .detail-text {
      color: var(--vscode-descriptionForeground);
      font-size: 12px;
      margin-top: 4px;
    }
    button {
      width: 100%;
      padding: 4px 8px;
      margin-top: 6px;
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      border: none;
      border-radius: 2px;
      cursor: pointer;
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
    }
    button:hover {
      background: var(--vscode-button-secondaryHoverBackground);
    }
    button.primary {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
    }
    button.primary:hover {
      background: var(--vscode-button-hoverBackground);
    }
    .instructions {
      margin-top: 8px;
      font-size: 12px;
      color: var(--vscode-descriptionForeground);
    }
    .instructions code {
      background: var(--vscode-textCodeBlock-background);
      padding: 1px 4px;
      border-radius: 2px;
      font-family: var(--vscode-editor-font-family);
      font-size: 11px;
    }
    .instructions pre {
      background: var(--vscode-textCodeBlock-background);
      border: 1px solid var(--vscode-widget-border);
      border-radius: 3px;
      padding: 8px;
      font-family: var(--vscode-editor-font-family);
      font-size: 11px;
      white-space: pre-wrap;
      word-break: break-all;
      margin: 6px 0;
    }
    hr {
      border: none;
      border-top: 1px solid var(--vscode-widget-border);
      margin: 12px 0;
    }
  </style>
</head>
<body>
  <div class="section">
    <div class="section-title">Server</div>
    <div class="status-row">
      <div class="status-dot" style="background: ${serverStatusColor}"></div>
      <span>${serverStatusText}</span>
    </div>
    ${port ? `<div class="info-row"><span class="label">Port:</span> ${port}</div>` : ''}
    ${mcpUrl ? `
      <div class="url-box">${mcpUrl}</div>
      <button onclick="copyUrl()">Copy URL</button>
    ` : ''}
  </div>

  <hr />

  <div class="section">
    <div class="section-title">Claude Code</div>
    <div class="status-row">
      <div class="status-dot" style="background: ${claudeColor}"></div>
      <span>~/.claude.json: ${claudeText}</span>
    </div>
    ${claudeConfigError ? `<div class="error-text">${claudeConfigError}</div>` : ''}
    ${claudeConfigDetails ? `<div class="detail-text">${claudeConfigDetails}</div>` : ''}
    <button class="primary" onclick="refreshConfig()">Update Claude Config</button>
  </div>

  <hr />

  <div class="section">
    <div class="section-title">Other MCP Clients</div>
    <div class="instructions">
      ${mcpUrl ? `
        <p>Add to your MCP client config:</p>
        <pre>{
  "type": "http",
  "url": "${mcpUrl}"
}</pre>
        <p><strong>Claude Desktop</strong> — add to <code>claude_desktop_config.json</code> under <code>mcpServers</code></p>
        <p><strong>VS Code MCP</strong> — add to <code>.vscode/mcp.json</code> under <code>servers</code></p>
      ` : '<p>Server not running.</p>'}
    </div>
  </div>

  <script>
    const vscode = acquireVsCodeApi();
    function refreshConfig() {
      vscode.postMessage({ command: 'refreshClaudeConfig' });
    }
    function copyUrl() {
      vscode.postMessage({ command: 'copyUrl' });
    }
  </script>
</body>
</html>`;
  }
}
