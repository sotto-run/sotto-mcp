import type { McpServer } from "@modelcontextprotocol/server";
import type { SottoClient } from "../sotto-client.ts";
import { previewInput, previewOutput } from "../schemas.ts";
import { readOnlyAnnotations, toolResult } from "./result.ts";

export function registerPreviewTool(server: McpServer, client: SottoClient) {
  server.registerTool(
    "sotto_preview_correction",
    {
      description:
        "保存済み辞書と設定を使って入力文字列の L1 補正をプレビューします。音声認識の精度測定ではありません。bundleId 指定時はそのアプリの設定、未指定時はデフォルト設定を使います。録音、履歴保存、クリップボード操作、挿入は行いません。結果に辞書 revision を含みます。",
      inputSchema: previewInput,
      outputSchema: previewOutput,
      annotations: readOnlyAnnotations,
    },
    (args, context) =>
      toolResult(() =>
        client.call(
          "POST",
          "/v1/correction/preview",
          previewOutput,
          args,
          context.mcpReq.signal,
        ),
      ),
  );
}
