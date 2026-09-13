import type { McpServer } from "@modelcontextprotocol/server";
import type { SottoClient } from "../sotto-client.ts";
import { SottoError } from "../errors.ts";
import {
  limits,
  listInput,
  listOutput,
  upsertInput,
  upsertOutput,
} from "../schemas.ts";
import { readOnlyAnnotations, toolResult } from "./result.ts";

// Foundation の whitespacesAndNewlines に合わせ、改行と Unicode 空白を除く。
export function trimEntryText(text: string): string {
  return text.replace(
    /^[\p{White_Space}\u200B]+|[\p{White_Space}\u200B]+$/gu,
    "",
  );
}

export function registerDictionaryTools(
  server: McpServer,
  client: SottoClient,
) {
  server.registerTool(
    "sotto_list_user_dictionary",
    {
      description:
        "ユーザー辞書を検索・取得します（既定50件、最大100件）。nextCursor がある場合は同じ query と limit で続きを取得してください。revision は更新時に必要です。",
      inputSchema: listInput,
      outputSchema: listOutput,
      annotations: readOnlyAnnotations,
    },
    (args, context) =>
      toolResult(() => {
        const query = new URLSearchParams({
          limit: String(args.limit ?? limits.defaultPageSize),
        });
        if (args.query !== undefined) query.set("query", args.query);
        if (args.cursor !== undefined) query.set("cursor", args.cursor);
        return client.call(
          "GET",
          `/v1/user-dictionary?${query}`,
          listOutput,
          undefined,
          context.mcpReq.signal,
        );
      }),
  );

  server.registerTool(
    "sotto_upsert_user_dictionary",
    {
      description:
        "取得済み revision を expectedRevision に指定し、辞書項目を一括追加・更新します。source の一致で更新し、新規項目は末尾に追加します。既存項目の補正内容が変わります。競合時は辞書と差分を再確認してください。タイムアウト時は自動再送せず辞書を取得して反映を確認してください。",
      inputSchema: upsertInput,
      outputSchema: upsertOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args, context) =>
      toolResult(() => {
        const entries = args.entries.map(({ source, replacement }) => ({
          source: trimEntryText(source),
          replacement: trimEntryText(replacement),
        }));
        if (
          entries.some(({ source, replacement }) => !source || !replacement) ||
          new Set(entries.map(({ source }) => source)).size !== entries.length
        ) {
          throw new SottoError("invalid_request");
        }
        return client.call(
          "POST",
          "/v1/user-dictionary/upsert",
          upsertOutput,
          {
            expectedRevision: args.expectedRevision,
            entries,
          },
          context.mcpReq.signal,
        );
      }),
  );
}
