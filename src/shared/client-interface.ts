export interface IDebugClient {
  request<T>(route: string, body?: any): Promise<T>;
  getWorkspaceFolder(): string | undefined;
}
