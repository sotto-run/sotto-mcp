import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const fixtures = JSON.parse(
  await readFile(
    new URL("../fixtures/local-api-v1.json", import.meta.url),
    "utf8",
  ),
);
export const MOCK_TOKEN = "mock-only-token-never-use-in-production";

export async function temporaryHome() {
  const root = join(process.cwd(), ".test-tmp");
  await mkdir(root, { recursive: true });
  const home = await mkdtemp(join(root, "sotto-"));
  const file = join(
    home,
    "Library",
    "Application Support",
    "run.sotto.app",
    "local-api.json",
  );
  await mkdir(join(file, ".."), { recursive: true });
  return {
    home,
    file,
    close: () => rm(home, { recursive: true, force: true }),
  };
}

export type MockHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  body: unknown,
) => void;

export async function mockSotto(handler?: MockHandler) {
  const temp = await temporaryHome();
  const calls: {
    method: string;
    url: string;
    headers: IncomingMessage["headers"];
    body: unknown;
  }[] = [];
  const state = {
    token: MOCK_TOKEN,
    revision: "mock-session:1",
    entries: structuredClone(fixtures.list.entries) as {
      source: string;
      replacement: string;
    }[],
  };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString();
    const body = raw ? JSON.parse(raw) : undefined;
    calls.push({
      method: req.method ?? "",
      url: req.url ?? "",
      headers: req.headers,
      body,
    });
    res.setHeader("content-type", "application/json");
    if (handler) {
      handler(req, res, body);
      return;
    }
    if (req.headers.authorization !== `Bearer ${state.token}`) {
      res.writeHead(401).end(
        JSON.stringify({
          error: { code: "unauthorized", message: "Authentication failed" },
        }),
      );
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/v1/status") {
      res.end(
        JSON.stringify({
          ...fixtures.status,
          dictionary: { count: state.entries.length, limit: 20 },
        }),
      );
    } else if (url.pathname === "/v1/user-dictionary") {
      const query = url.searchParams.get("query") ?? "";
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const offset = Number(url.searchParams.get("cursor") ?? 0);
      const filtered = state.entries.filter(
        (entry) =>
          entry.source.includes(query) || entry.replacement.includes(query),
      );
      res.end(
        JSON.stringify({
          entries: filtered.slice(offset, offset + limit),
          revision: state.revision,
          nextCursor:
            offset + limit < filtered.length ? String(offset + limit) : null,
        }),
      );
    } else if (url.pathname === "/v1/user-dictionary/upsert") {
      if (body.expectedRevision !== state.revision) {
        res.writeHead(409).end(JSON.stringify(fixtures.error));
        return;
      }
      for (const entry of body.entries) {
        const index = state.entries.findIndex(
          (current) => current.source === entry.source,
        );
        if (index === -1) state.entries.push(entry);
        else state.entries[index] = entry;
      }
      state.revision = `mock-session:${Number(state.revision.split(":")[1]) + 1}`;
      res.end(
        JSON.stringify({ entries: body.entries, revision: state.revision }),
      );
    } else if (url.pathname === "/v1/correction/preview") {
      // 辞書置換だけのモック。Sotto の L1 パイプラインを再実装しない。
      let text = body.text;
      for (const entry of state.entries)
        text = text.replaceAll(entry.source, entry.replacement);
      res.end(JSON.stringify({ text, revision: state.revision }));
    } else {
      res.writeHead(404).end(
        JSON.stringify({
          error: { code: "not_found", message: "Unknown endpoint" },
        }),
      );
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No TCP address");
  await writeFile(
    temp.file,
    JSON.stringify({ apiVersion: 1, port: address.port }),
    { mode: 0o600 },
  );
  return {
    ...temp,
    calls,
    state,
    port: address.port,
    async stop() {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
    async close() {
      if (server.listening) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      await temp.close();
    },
  };
}
