/**
 * MCP client contract (PRD MCP; architecture 06 section 4 item 8). What Sage needs from a remote
 * MCP server reached over HTTPS: the tools it offers and a way to call one. Tool names,
 * descriptions and schemas come from the server and are untrusted. Failures are ProviderError:
 * "revoked" (the server refused the credentials), "not_found" (no such tool) or a retryable code.
 * Every call has a deadline in the real adapter.
 */
export type McpToolDescriptor = {
  name: string;
  description: string;
  /** JSON Schema of the tool's arguments, as the server published it. */
  inputSchema: unknown;
};

export type McpServerRef = {
  /** HTTPS endpoint of the server. */
  url: string;
  /** Optional bearer credential, unsealed only for the call. */
  credential?: string | undefined;
};

export type McpClient = {
  readonly id: string;
  listTools(server: McpServerRef): Promise<McpToolDescriptor[]>;
  /** `signal` aborts the call when the executor gives up on it (timeout or cancel). */
  callTool(
    server: McpServerRef & {
      name: string;
      arguments: Record<string, unknown>;
      signal?: AbortSignal | undefined;
    },
  ): Promise<{ content: string; isError: boolean }>;
};
