import assert from "node:assert/strict";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import {
  fixtures,
  mockSotto,
  MOCK_TOKEN,
  temporaryHome,
} from "./helpers/mock-sotto.ts";
import {
  apiErrorSchema,
  listOutput,
  previewInput,
  previewOutput,
  statusOutput,
  upsertInput,
  upsertOutput,
} from "../src/schemas.ts";

async function connect(
  t: TestContext,
  home: string,
  token = MOCK_TOKEN,
  modern = false,
  env: Record<string, string> = {},
) {
  const client = new Client(
    { name: "sotto-contract-test", version: "1.0.0" },
    {
      versionNegotiation: { mode: modern ? { pin: "2026-07-28" } : "legacy" },
    },
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(process.cwd(), "dist/index.js")],
    env: { HOME: home, SOTTO_TOKEN: token, ...env },
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (chunk) => {
    stderr += String(chunk);
  });
  t.after(async () => {
    await client.close();
    assert.equal(stderr, "", "stdio プロセスが不要な診断を出力しない");
  });
  await client.connect(transport);
  return client;
}

test("公開 JSON 例が入出力スキーマに一致する", () => {
  for (const [schema, value] of [
    [statusOutput, fixtures.status],
    [listOutput, fixtures.list],
    [upsertInput, fixtures.upsertRequest],
    [upsertOutput, fixtures.upsert],
    [previewInput, fixtures.previewRequest],
    [previewOutput, fixtures.preview],
    [apiErrorSchema, fixtures.error],
  ] as const)
    assert.deepEqual(schema.parse(value), value);
});

for (const modern of [false, true]) {
  test(
    `stdio の ${modern ? "2026" : "2025"} プロトコルで未起動・トークン未設定でも一覧を取得できる`,
    { timeout: 10_000 },
    async (t) => {
      const temp = await temporaryHome();
      t.after(temp.close);
      const client = await connect(t, temp.home, "", modern);
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map((tool) => tool.name).sort(), [
        "sotto_get_status",
        "sotto_list_user_dictionary",
        "sotto_preview_correction",
        "sotto_upsert_user_dictionary",
      ]);
      for (const tool of tools) {
        assert.equal(tool.inputSchema.type, "object");
        assert.equal(tool.outputSchema?.type, "object");
        assert.equal(
          tool.annotations?.readOnlyHint,
          tool.name !== "sotto_upsert_user_dictionary",
        );
        assert.equal(tool.annotations?.openWorldHint, false);
      }
      const result = await client.callTool({
        name: "sotto_get_status",
        arguments: {},
      });
      assert.equal(result.isError, true);
      assert.match(JSON.stringify(result), /token_missing/);
    },
  );
}

test(
  "トークン設定済みでも Sotto 未起動時は起動方法を案内する",
  { timeout: 10_000 },
  async (t) => {
    const temp = await temporaryHome();
    t.after(temp.close);
    const client = await connect(t, temp.home);
    const result = await client.callTool({
      name: "sotto_get_status",
      arguments: {},
    });
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result), /discovery_missing/);
  },
);

for (const modern of [false, true]) {
  test(
    `stdio の ${modern ? "2026" : "2025"} プロトコルから4ツールと HTTP の認証・ページング・更新競合・プレビューを検証する`,
    { timeout: 10_000 },
    async (t) => {
      const mock = await mockSotto();
      t.after(mock.close);
      const client = await connect(t, mock.home, MOCK_TOKEN, modern, {
        HTTP_PROXY: "http://127.0.0.1:1",
        HTTPS_PROXY: "http://127.0.0.1:1",
        http_proxy: "http://127.0.0.1:1",
        https_proxy: "http://127.0.0.1:1",
        ALL_PROXY: "http://127.0.0.1:1",
        NO_PROXY: "",
        no_proxy: "",
        NODE_USE_ENV_PROXY: "1",
      });
      await client.listTools();
      const status = await client.callTool({
        name: "sotto_get_status",
        arguments: {},
      });
      assert.deepEqual(status.structuredContent, fixtures.status);
      const first = await client.callTool({
        name: "sotto_list_user_dictionary",
        arguments: { limit: 1 },
      });
      assert.deepEqual(first.structuredContent, {
        entries: [fixtures.list.entries[0]],
        revision: "mock-session:1",
        nextCursor: "1",
      });
      const next = await client.callTool({
        name: "sotto_list_user_dictionary",
        arguments: { limit: 1, cursor: "1" },
      });
      assert.deepEqual(next.structuredContent, {
        entries: [fixtures.list.entries[1]],
        revision: "mock-session:1",
        nextCursor: null,
      });
      await client.callTool({
        name: "sotto_list_user_dictionary",
        arguments: { query: "日本語 &?+#" },
      });
      const search = new URL(mock.calls.at(-1)!.url, "http://127.0.0.1");
      assert.equal(search.searchParams.get("query"), "日本語 &?+#");
      assert.equal(search.searchParams.get("limit"), "50");
      const preview = await client.callTool({
        name: "sotto_preview_correction",
        arguments: fixtures.previewRequest,
      });
      assert.deepEqual(preview.structuredContent, fixtures.preview);
      assert.deepEqual(mock.calls.at(-1)!.body, fixtures.previewRequest);
      assert.equal(mock.state.revision, "mock-session:1");
      const update = await client.callTool({
        name: "sotto_upsert_user_dictionary",
        arguments: fixtures.upsertRequest,
      });
      assert.deepEqual(update.structuredContent, fixtures.upsert);
      const conflict = await client.callTool({
        name: "sotto_upsert_user_dictionary",
        arguments: fixtures.upsertRequest,
      });
      assert.equal(conflict.isError, true);
      assert.match(JSON.stringify(conflict), /revision_conflict/);
      assert.equal(mock.state.entries.length, 3);
      const edit = await client.callTool({
        name: "sotto_upsert_user_dictionary",
        arguments: {
          expectedRevision: "mock-session:2",
          entries: [{ source: "\u0085 そっと\u3000", replacement: " SOTTO\n" }],
        },
      });
      assert.deepEqual(edit.structuredContent, {
        entries: [{ source: "そっと", replacement: "SOTTO" }],
        revision: "mock-session:3",
      });
      assert.deepEqual(
        mock.state.entries.map((entry) => entry.source),
        ["そっと", "こーど", "えむしーぴー"],
      );
      for (const call of mock.calls) {
        assert.equal(call.headers.authorization, `Bearer ${MOCK_TOKEN}`);
        assert.equal(call.headers.host, `127.0.0.1:${mock.port}`);
        assert.equal(call.headers.origin, undefined);
        assert.equal(call.method, call.body ? "POST" : "GET");
        if (call.body)
          assert.equal(call.headers["content-type"], "application/json");
      }
    },
  );
}

test(
  "入力不正と trim 後の重複を HTTP 呼出前に拒否する",
  { timeout: 10_000 },
  async (t) => {
    const mock = await mockSotto();
    t.after(mock.close);
    const client = await connect(t, mock.home);
    for (const request of [
      { name: "sotto_list_user_dictionary", arguments: { limit: 101 } },
      {
        name: "sotto_preview_correction",
        arguments: { text: "a".repeat(16_385) },
      },
      {
        name: "sotto_preview_correction",
        arguments: { text: "test", bundleId: "http://example.com" },
      },
      {
        name: "sotto_upsert_user_dictionary",
        arguments: { expectedRevision: "rev", entries: [] },
      },
      {
        name: "sotto_upsert_user_dictionary",
        arguments: {
          expectedRevision: "rev",
          entries: [{ source: " ", replacement: "x" }],
        },
      },
      {
        name: "sotto_upsert_user_dictionary",
        arguments: {
          expectedRevision: "rev",
          entries: [
            { source: "a", replacement: "x" },
            { source: " a ", replacement: "y" },
          ],
        },
      },
    ]) {
      const result = await client.callTool(request);
      assert.equal(result.isError, true);
    }
    assert.equal(mock.calls.length, 0);
  },
);
