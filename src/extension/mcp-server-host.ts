import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { randomUUID } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import { DirectClient } from './direct-client.js';
import { registerAllTools } from '../mcp-server/tools/index.js';
import { MCP_SERVER_NAME, MCP_SERVER_VERSION } from '../shared/constants.js';

/**
 * Hosts the MCP server in-process, supporting both Streamable HTTP and SSE transports.
 *
 * Each client connection gets its own McpServer + Transport pair so that
 * independent initialization handshakes don't conflict.
 *
 * - /mcp      → Streamable HTTP (what Claude Code "type": "http" uses)
 * - /sse      → SSE transport (legacy/alternative clients)
 * - /messages → SSE message endpoint
 */
export class McpServerHost {
  // Streamable HTTP: per-session transport + server pairs
  private streamableSessions = new Map<string, { transport: StreamableHTTPServerTransport; server: McpServer }>();

  // SSE: per-connection transports
  private sseTransports = new Map<string, SSEServerTransport>();

  constructor(private directClient: DirectClient) {}

  private createMcpServer(): McpServer {
    const server = new McpServer({
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
    });
    registerAllTools(server, this.directClient);
    return server;
  }

  /**
   * Handle requests to /mcp (Streamable HTTP: GET, POST, DELETE all go here).
   * Creates a new McpServer + Transport per session on first request (initialization).
   */
  async handleStreamable(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Check for existing session
    const sessionId = req.headers['mcp-session-id'] as string | undefined;

    if (sessionId && this.streamableSessions.has(sessionId)) {
      // Existing session — route to its transport
      const session = this.streamableSessions.get(sessionId)!;
      try {
        await session.transport.handleRequest(req, res);
      } catch (err) {
        console.error('[debugger-mcp] Streamable HTTP error:', err);
        if (!res.headersSent) {
          res.writeHead(500);
          res.end(JSON.stringify({ error: 'Internal MCP server error' }));
        }
      }
      return;
    }

    if (sessionId && !this.streamableSessions.has(sessionId)) {
      // Unknown session ID
      res.writeHead(404);
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Session not found' }, id: null }));
      return;
    }

    // No session ID — new connection; create a fresh McpServer + Transport
    try {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
      });
      const server = this.createMcpServer();
      await server.connect(transport);

      // Store the session once the transport assigns an ID
      transport.onclose = () => {
        const id = transport.sessionId;
        if (id) {
          this.streamableSessions.delete(id);
          console.log(`[debugger-mcp] Streamable session ${id} closed`);
        }
      };

      await transport.handleRequest(req, res);

      // After handling the init request, the transport now has a session ID
      const newSessionId = transport.sessionId;
      if (newSessionId) {
        this.streamableSessions.set(newSessionId, { transport, server });
        console.log(`[debugger-mcp] New Streamable session: ${newSessionId}`);
      }
    } catch (err) {
      console.error('[debugger-mcp] Streamable HTTP init error:', err);
      if (!res.headersSent) {
        res.writeHead(500);
        res.end(JSON.stringify({ error: 'Internal MCP server error' }));
      }
    }
  }

  /**
   * Handle GET /sse — establish a new SSE connection.
   */
  async handleSse(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const transport = new SSEServerTransport('/messages', res);
      const sessionId = transport.sessionId;
      this.sseTransports.set(sessionId, transport);

      transport.onclose = () => {
        this.sseTransports.delete(sessionId);
      };

      const mcpServer = this.createMcpServer();
      await mcpServer.connect(transport);
    } catch (err) {
      console.error('[debugger-mcp] SSE connection error:', err);
      if (!res.headersSent) {
        res.writeHead(500);
        res.end('SSE connection failed');
      }
    }
  }

  /**
   * Handle POST /messages?sessionId=X — route to SSE transport.
   */
  async handleSseMessage(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '', 'http://localhost');
    const sessionId = url.searchParams.get('sessionId');

    if (!sessionId) {
      res.writeHead(400);
      res.end('Missing sessionId parameter');
      return;
    }

    const transport = this.sseTransports.get(sessionId);
    if (!transport) {
      res.writeHead(404);
      res.end('Session not found');
      return;
    }

    try {
      await transport.handlePostMessage(req, res);
    } catch (err) {
      console.error('[debugger-mcp] SSE message error:', err);
      if (!res.headersSent) {
        res.writeHead(500);
        res.end('Message handling failed');
      }
    }
  }

  async close(): Promise<void> {
    for (const [, session] of this.streamableSessions) {
      try { await session.transport.close(); } catch { /* ignore */ }
      try { await session.server.close(); } catch { /* ignore */ }
    }
    this.streamableSessions.clear();
    for (const [, transport] of this.sseTransports) {
      try { await transport.close(); } catch { /* ignore */ }
    }
    this.sseTransports.clear();
  }
}
