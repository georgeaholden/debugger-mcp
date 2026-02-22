import * as vscode from 'vscode';
import { DebugService } from './debug-service.js';
import { SessionTracker } from './session-tracker.js';
import { IPC_ROUTES } from '../shared/constants.js';
import type { IDebugClient } from '../shared/client-interface.js';

export class DirectClient implements IDebugClient {
  constructor(
    private debugService: DebugService,
    private sessionTracker: SessionTracker,
  ) {}

  async request<T>(route: string, body?: any): Promise<T> {
    const result = await this.routeRequest(route, body ?? {});
    return result as T;
  }

  getWorkspaceFolder(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  private async routeRequest(url: string, body: any): Promise<any> {
    switch (url) {
      case IPC_ROUTES.HEALTH:
        return { status: 'ok', sessions: this.sessionTracker.getAllSessions().length };

      // Session management
      case IPC_ROUTES.START_SESSION:
        return this.debugService.startSession(body, this.sessionTracker);
      case IPC_ROUTES.STOP_SESSION:
        await this.debugService.stopSession(body.sessionId, this.sessionTracker);
        return {};
      case IPC_ROUTES.RESTART_SESSION:
        await this.debugService.stopSession(body.sessionId, this.sessionTracker);
        await new Promise(r => setTimeout(r, 500));
        return this.debugService.startSession(body, this.sessionTracker);
      case IPC_ROUTES.LIST_SESSIONS:
        return { sessions: this.sessionTracker.getAllSessions() };
      case IPC_ROUTES.LIST_CONFIGURATIONS:
        return this.debugService.listConfigurations();

      // Execution control
      case IPC_ROUTES.CONTINUE:
        return this.debugService.continue(body.sessionId, body.threadId, this.sessionTracker);
      case IPC_ROUTES.PAUSE:
        return this.debugService.pause(body.sessionId, body.threadId, this.sessionTracker);
      case IPC_ROUTES.STEP_OVER:
        return this.debugService.stepOver(body.sessionId, body.threadId, body.count, this.sessionTracker);
      case IPC_ROUTES.STEP_INTO:
        return this.debugService.stepInto(body.sessionId, body.threadId, body.count, this.sessionTracker);
      case IPC_ROUTES.STEP_OUT:
        return this.debugService.stepOut(body.sessionId, body.threadId, body.count, this.sessionTracker);

      // Breakpoints
      case IPC_ROUTES.SET_BREAKPOINT:
        return this.debugService.setBreakpoint(body);
      case IPC_ROUTES.SET_FUNCTION_BREAKPOINT:
        return this.debugService.setFunctionBreakpoint(body);
      case IPC_ROUTES.REMOVE_BREAKPOINT:
        return this.debugService.removeBreakpoint(body);
      case IPC_ROUTES.LIST_BREAKPOINTS:
        return this.debugService.listBreakpoints();
      case IPC_ROUTES.TOGGLE_BREAKPOINT:
        return this.debugService.toggleBreakpoint(body);

      // State inspection
      case IPC_ROUTES.GET_THREADS:
        return this.debugService.getThreads(body.sessionId, this.sessionTracker);
      case IPC_ROUTES.GET_STACK_TRACE:
        return this.debugService.getStackTrace(body, this.sessionTracker);
      case IPC_ROUTES.GET_SCOPES:
        return this.debugService.getScopes(body, this.sessionTracker);
      case IPC_ROUTES.GET_VARIABLES:
        return this.debugService.getVariables(body, this.sessionTracker);
      case IPC_ROUTES.EVALUATE:
        return this.debugService.evaluate(body, this.sessionTracker);

      // Status & Output
      case IPC_ROUTES.GET_STATUS:
        return this.debugService.getStatus(body.sessionId, this.sessionTracker);
      case IPC_ROUTES.GET_OUTPUT:
        return this.debugService.getOutput(body.sessionId, this.sessionTracker, body.categories, body.clear);

      default:
        throw new Error(`Unknown route: ${url}`);
    }
  }
}
