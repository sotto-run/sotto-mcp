import assert from "node:assert/strict";
import { chmod, readFile, symlink, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { discoverPort, MAX_DISCOVERY_BYTES } from "../src/discovery.ts";
import { readToken } from "../src/config.ts";
import { temporaryHome } from "./helpers/mock-sotto.ts";

test("接続情報の形式・値・容量・権限を検証する", async (t) => {
  const temp = await temporaryHome();
  t.after(temp.close);
  await assert.rejects(discoverPort(temp.file), { code: "discovery_missing" });
  for (const data of [
    "{",
    "null",
    "[]",
    '{"apiVersion":1,"port":0}',
    '{"apiVersion":1,"port":65536}',
    '{"apiVersion":1,"port":1.5}',
    '{"apiVersion":1,"port":"80"}',
    '{"apiVersion":1,"port":80,"host":"example.com"}',
    " ".repeat(MAX_DISCOVERY_BYTES + 1),
  ]) {
    await writeFile(temp.file, data, { mode: 0o600 });
    await assert.rejects(discoverPort(temp.file), {
      code: "discovery_invalid",
    });
  }
  await writeFile(temp.file, '{"apiVersion":2,"port":12345}');
  await assert.rejects(discoverPort(temp.file), {
    code: "unsupported_api_version",
  });
  await writeFile(temp.file, '{"apiVersion":1,"port":12345}');
  assert.equal(await discoverPort(temp.file), 12345);
  await chmod(temp.file, 0o644);
  await assert.rejects(discoverPort(temp.file), { code: "discovery_invalid" });
  await chmod(temp.file, 0o600);
  await symlink(temp.file, `${temp.file}.link`);
  await assert.rejects(discoverPort(`${temp.file}.link`), {
    code: "discovery_invalid",
  });
  assert.equal(
    await readFile(temp.file, "utf8"),
    '{"apiVersion":1,"port":12345}',
  );
});

test("トークン未設定と不正なヘッダー値を区別し、値をエラーに含めない", () => {
  assert.throws(() => readToken(undefined), { code: "token_missing" });
  for (const token of [
    "secret\r\ninjected",
    " secret ",
    "秘密",
    "a".repeat(4097),
  ]) {
    assert.throws(() => readToken(token), { code: "token_invalid" });
  }
  assert.equal(readToken("abc_DEF-123+/="), "abc_DEF-123+/=");
});
