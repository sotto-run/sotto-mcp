import { McpServer } from "@modelcontextprotocol/server";
import { SottoClient } from "./sotto-client.ts";
import { registerStatusTool } from "./tools/status.ts";
import { registerDictionaryTools } from "./tools/dictionary.ts";
import { registerPreviewTool } from "./tools/preview.ts";

export function createServer(client = new SottoClient()): McpServer {
  const server = new McpServer({ name: "sotto-mcp", version: "0.1.0" });
  registerStatusTool(server, client);
  registerDictionaryTools(server, client);
  registerPreviewTool(server, client);
  return server;
}
