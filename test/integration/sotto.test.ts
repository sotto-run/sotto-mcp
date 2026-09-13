import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { temporaryHome } from "../helpers/mock-sotto.ts";
import { listOutput, previewOutput, upsertOutput } from "../../src/schemas.ts";

test(
  "Swift HTTP サーバーと stdio MCP を接続して更新・補正・再起動を検証する",
  { timeout: 30_000 },
  async (t) => {
    const fixturePath = process.env.SOTTO_TEST_FIXTURE;
    assert.ok(
      fixturePath,
      "SOTTO_TEST_FIXTURE に Sotto の local-api-app-test 実行ファイルを指定してください。",
    );
    const temp = await temporaryHome();
    t.after(temp.close);
    const fixture = spawn(fixturePath, [temp.home, "--serve"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stderr = "";
    fixture.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    const lines = createInterface({ input: fixture.stdout });
    const ready = async () => {
      const [line] = await once(lines, "line", {
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(line, "READY", stderr);
    };
    t.after(async () => {
      lines.close();
      if (fixture.exitCode === null && fixture.signalCode === null) {
        const exited = once(fixture, "exit");
        fixture.stdin.end("quit\n");
        await exited;
      }
    });
    await ready();
    const client = new Client({
      name: "sotto-integration-test",
      version: "1.0.0",
    });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(process.cwd(), "dist/index.js")],
      env: { HOME: temp.home, SOTTO_TOKEN: "local-api-smoke-token" },
      stderr: "pipe",
    });
    t.after(() => client.close());
    await client.connect(transport);
    assert.equal((await client.listTools()).tools.length, 4);
    const list = await client.callTool({
      name: "sotto_list_user_dictionary",
      arguments: {},
    });
    const revision = listOutput.parse(list.structuredContent).revision;
    assert.equal(typeof revision, "string");
    const args = {
      expectedRevision: revision,
      entries: [{ source: "そっと", replacement: "Sotto" }],
    };
    const update = await client.callTool({
      name: "sotto_upsert_user_dictionary",
      arguments: args,
    });
    assert.notEqual(update.isError, true);
    const updated = upsertOutput.parse(update.structuredContent);
    assert.notEqual(updated.revision, revision);
    const preview = await client.callTool({
      name: "sotto_preview_correction",
      arguments: { text: "そっと" },
    });
    const corrected = previewOutput.parse(preview.structuredContent);
    assert.equal(corrected.text, "Sotto");
    assert.equal(corrected.revision, updated.revision);
    const conflict = await client.callTool({
      name: "sotto_upsert_user_dictionary",
      arguments: args,
    });
    assert.equal(conflict.isError, true);
    assert.match(JSON.stringify(conflict), /revision_conflict/);
    const restarted = ready();
    fixture.stdin.write("restart\n");
    await restarted;
    const after = await client.callTool({
      name: "sotto_list_user_dictionary",
      arguments: {},
    });
    const reloaded = listOutput.parse(after.structuredContent);
    assert.deepEqual(reloaded.entries, args.entries);
    const busy = ready();
    fixture.stdin.write("busy\n");
    await busy;
    const rejected = await client.callTool({
      name: "sotto_upsert_user_dictionary",
      arguments: {
        ...args,
        expectedRevision: reloaded.revision,
      },
    });
    assert.equal(rejected.isError, true);
    assert.match(JSON.stringify(rejected), /dictation_busy/);
    assert.equal(stderr, "");
  },
);
