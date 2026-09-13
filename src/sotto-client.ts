import { Agent, request } from "node:http";
import { z } from "zod";
import { discoveryPath, readToken } from "./config.ts";
import { discoverPort } from "./discovery.ts";
import { httpErrorStatuses, SottoError } from "./errors.ts";
import { apiErrorSchema, limits } from "./schemas.ts";

export interface ClientOptions {
  token?: string | undefined;
  discoveryFile?: string;
  timeoutMs?: number;
}

export class SottoClient {
  private readonly token: string | undefined;
  private readonly discoveryFile: string;
  private readonly timeoutMs: number;

  constructor(options: ClientOptions = {}) {
    this.token = options.token ?? process.env.SOTTO_TOKEN;
    this.discoveryFile = options.discoveryFile ?? discoveryPath();
    this.timeoutMs = options.timeoutMs ?? limits.timeoutMs;
  }

  async call<T extends z.ZodType>(
    method: "GET" | "POST",
    path: string,
    schema: T,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<z.output<T>> {
    const token = readToken(this.token);
    const port = await discoverPort(this.discoveryFile);
    if (signal?.aborted) throw new SottoError("cancelled");
    const payload =
      body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    if (payload && payload.length > limits.requestBytes)
      throw new SottoError("request_too_large");
    const mutating = path === "/v1/user-dictionary/upsert";
    // グローバル Agent や環境変数のプロキシ設定を利用しない。
    const agent = new Agent({ keepAlive: false, proxyEnv: {} });
    try {
      const raw = await new Promise<unknown>((resolve, reject) => {
        const req = request({
          hostname: "127.0.0.1",
          port,
          family: 4,
          method,
          path,
          agent,
          maxHeaderSize: 16 * 1024,
          headers: {
            authorization: `Bearer ${token}`,
            accept: "application/json",
            ...(payload
              ? {
                  "content-type": "application/json",
                  "content-length": payload.length,
                }
              : {}),
          },
        });
        let settled = false;
        const finish = (error?: SottoError, data?: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener("abort", cancel);
          if (error) {
            reject(error);
            req.destroy();
          } else resolve(data);
        };
        const cancel = () => finish(new SottoError("cancelled", mutating));
        // 無通信時間ではなく、ヘッダーと本文の受信全体に期限を設ける。
        const timer = setTimeout(
          () => finish(new SottoError("timeout", mutating)),
          this.timeoutMs,
        );
        signal?.addEventListener("abort", cancel, { once: true });
        req.on("error", () =>
          finish(new SottoError("connection_failed", mutating)),
        );
        req.on("response", (res) => {
          const status = res.statusCode ?? 0;
          const fail = (code: ConstructorParameters<typeof SottoError>[0]) => {
            finish(new SottoError(code, mutating));
            res.destroy();
          };
          if (status >= 300 && status < 400) {
            fail("redirect_rejected");
            return;
          }
          if (
            !/^application\/json(?:\s*;|\s*$)/i.test(
              res.headers["content-type"] ?? "",
            ) ||
            (res.headers["content-encoding"] &&
              res.headers["content-encoding"] !== "identity")
          ) {
            fail("invalid_response");
            return;
          }
          if (Number(res.headers["content-length"]) > limits.responseBytes) {
            fail("response_too_large");
            return;
          }
          let size = 0;
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > limits.responseBytes) {
              fail("response_too_large");
              return;
            }
            chunks.push(chunk);
          });
          res.on("error", () => fail("connection_failed"));
          res.on("end", () => {
            if (settled) return;
            let data: unknown;
            try {
              data = JSON.parse(
                new TextDecoder("utf-8", { fatal: true }).decode(
                  Buffer.concat(chunks),
                ),
              );
            } catch {
              fail("invalid_response");
              return;
            }
            if (status !== 200) {
              const parsed = apiErrorSchema.safeParse(data);
              const code = parsed.success ? parsed.data.error.code : "";
              if (
                Object.hasOwn(httpErrorStatuses, code) &&
                httpErrorStatuses[code as keyof typeof httpErrorStatuses] ===
                  status
              ) {
                finish(new SottoError(code as keyof typeof httpErrorStatuses));
              } else fail("api_error");
              return;
            }
            finish(undefined, data);
          });
        });
        req.end(payload);
      });
      const parsed = schema.safeParse(raw);
      if (!parsed.success) throw new SottoError("invalid_response", mutating);
      return parsed.data;
    } finally {
      agent.destroy();
    }
  }
}
