import type { McpServer } from "@modelcontextprotocol/server";
import type { SottoClient } from "../sotto-client.ts";
import { statusInput, statusOutput } from "../schemas.ts";
import { readOnlyAnnotations, toolResult } from "./result.ts";

export function registerStatusTool(server: McpServer, client: SottoClient) {
  server.registerTool(
    "sotto_get_status",
    {
      description:
        "Sotto のアプリ/API バージョン、利用可能機能、ユーザー辞書の件数・上限を取得します。",
      inputSchema: statusInput,
      outputSchema: statusOutput,
      annotations: readOnlyAnnotations,
    },
    (_args, context) =>
      toolResult(() =>
        client.call(
          "GET",
          "/v1/status",
          statusOutput,
          undefined,
          context.mcpReq.signal,
        ),
      ),
  );
}
