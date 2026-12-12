#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server.ts";

const handle = serveStdio(() => createServer(), {
  onerror: () => {
    process.stderr.write("sotto-mcp: MCP 通信エラーが発生しました。\n");
  },
});

async function shutdown() {
  try {
    await handle.close();
  } catch {
    process.exitCode = 1;
  }
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
