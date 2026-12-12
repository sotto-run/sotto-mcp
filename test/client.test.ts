import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { SottoClient } from "../src/sotto-client.ts";
import { errorResult, httpErrorStatuses, SottoError } from "../src/errors.ts";
import { limits, statusOutput, upsertOutput } from "../src/schemas.ts";
import { fixtures, mockSotto, MOCK_TOKEN } from "./helpers/mock-sotto.ts";

test("接続情報を毎回読み直し、再起動によるポート変更とトークン再発行に対応する", async (t) => {
  const first = await mockSotto();
  const second = await mockSotto();
  t.after(first.close);
  t.after(second.close);
  const client = new SottoClient({
    token: MOCK_TOKEN,
    discoveryFile: first.file,
  });
  assert.deepEqual(
    await client.call("GET", "/v1/status", statusOutput),
    fixtures.status,
  );
  await first.stop();
  const stale = await readFile(first.file, "utf8");
  await assert.rejects(client.call("GET", "/v1/status", statusOutput), {
    code: "connection_failed",
  });
  assert.equal(await readFile(first.file, "utf8"), stale);
  await writeFile(
    first.file,
    JSON.stringify({ apiVersion: 1, port: second.port }),
  );
  await client.call("GET", "/v1/status", statusOutput);
  assert.equal(second.calls.length, 1);
  second.state.token = "new-mock-token";
  await assert.rejects(client.call("GET", "/v1/status", statusOutput), {
    code: "unauthorized",
  });
  const updated = new SottoClient({
    token: second.state.token,
    discoveryFile: first.file,
  });
  await updated.call("GET", "/v1/status", statusOutput);
});

test("API エラーはコードで変換し、サーバーのメッセージと秘密情報を返さない", async (t) => {
  for (const [code, status] of Object.entries(httpErrorStatuses)) {
    const mock = await mockSotto((_req, res) =>
      res
        .writeHead(status)
        .end(
          JSON.stringify({ error: { code, message: `private ${MOCK_TOKEN}` } }),
        ),
    );
    t.after(mock.close);
    const client = new SottoClient({
      token: MOCK_TOKEN,
      discoveryFile: mock.file,
    });
    await assert.rejects(
      client.call("GET", "/v1/status", statusOutput),
      (error) => {
        assert.ok(error instanceof SottoError);
        assert.equal(error.code, code);
        assert.ok(!JSON.stringify(errorResult(error)).includes(MOCK_TOKEN));
        return true;
      },
    );
  }
  assert.ok(
    !JSON.stringify(errorResult(new Error(MOCK_TOKEN))).includes(MOCK_TOKEN),
  );
});

test("不正な応答、未知のエラー、リダイレクト、本文容量超過を拒否する", async (t) => {
  const cases = [
    {
      code: "invalid_response",
      send: (res: import("node:http").ServerResponse) => res.end("{"),
    },
    {
      code: "invalid_response",
      send: (res: import("node:http").ServerResponse) =>
        res.end('{"token":"secret"}'),
    },
    {
      code: "invalid_response",
      send: (res: import("node:http").ServerResponse) =>
        res.writeHead(200, { "content-type": "text/html" }).end("secret"),
    },
    {
      code: "api_error",
      send: (res: import("node:http").ServerResponse) =>
        res
          .writeHead(503)
          .end(
            JSON.stringify({ error: { code: "unknown", message: MOCK_TOKEN } }),
          ),
    },
    {
      code: "api_error",
      send: (res: import("node:http").ServerResponse) =>
        res.writeHead(500).end(
          JSON.stringify({
            error: { code: "unauthorized", message: MOCK_TOKEN },
          }),
        ),
    },
    {
      code: "redirect_rejected",
      send: (res: import("node:http").ServerResponse) =>
        res.writeHead(302, { location: "http://example.com/steal" }).end(),
    },
    {
      code: "response_too_large",
      send: (res: import("node:http").ServerResponse) =>
        res
          .writeHead(200, { "content-length": limits.responseBytes + 1 })
          .end(),
    },
    {
      code: "response_too_large",
      send: (res: import("node:http").ServerResponse) => {
        res.write(" ".repeat(limits.responseBytes));
        res.end(" ");
      },
    },
  ];
  for (const scenario of cases) {
    const mock = await mockSotto((_req, res) => scenario.send(res));
    t.after(mock.close);
    const client = new SottoClient({
      token: MOCK_TOKEN,
      discoveryFile: mock.file,
    });
    await assert.rejects(client.call("GET", "/v1/status", statusOutput), {
      code: scenario.code,
    });
    assert.equal(mock.calls.length, 1);
  }
});

test("更新の応答が途絶えても再送せず、保存結果が不明であることを返す", async (t) => {
  const mock = await mockSotto((_req, res) => {
    res.writeHead(200);
    res.write("{");
  });
  t.after(mock.close);
  const client = new SottoClient({
    token: MOCK_TOKEN,
    discoveryFile: mock.file,
    timeoutMs: 100,
  });
  const start = performance.now();
  await assert.rejects(
    client.call(
      "POST",
      "/v1/user-dictionary/upsert",
      upsertOutput,
      fixtures.upsertRequest,
    ),
    (error) => {
      assert.ok(error instanceof SottoError);
      assert.equal(error.code, "timeout");
      assert.equal(error.outcomeUnknown, true);
      assert.match(
        errorResult(error).structuredContent.error.message,
        /自動再送せず/,
      );
      return true;
    },
  );
  assert.ok(performance.now() - start < 2000);
  assert.equal(mock.calls.length, 1);
});

test("キャンセルと送信前の容量制限を処理する", async (t) => {
  const mock = await mockSotto();
  t.after(mock.close);
  const client = new SottoClient({
    token: MOCK_TOKEN,
    discoveryFile: mock.file,
  });
  await assert.rejects(
    client.call(
      "GET",
      "/v1/status",
      statusOutput,
      undefined,
      AbortSignal.abort(),
    ),
    { code: "cancelled", outcomeUnknown: false },
  );
  await assert.rejects(
    client.call("POST", "/v1/user-dictionary/upsert", upsertOutput, {
      text: "あ".repeat(limits.requestBytes),
    }),
    { code: "request_too_large" },
  );
  assert.equal(mock.calls.length, 0);
});
