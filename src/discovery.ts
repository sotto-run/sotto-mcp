import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { z } from "zod";
import { discoveryPath } from "./config.ts";
import { SottoError } from "./errors.ts";

export const MAX_DISCOVERY_BYTES = 4096;
const discoverySchema = z.strictObject({
  apiVersion: z.number().int().positive(),
  port: z.number().int().min(1).max(65535),
});

export async function discoverPort(path = discoveryPath()): Promise<number> {
  try {
    const file = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await file.stat();
      if (
        !stat.isFile() ||
        stat.size > MAX_DISCOVERY_BYTES ||
        (stat.mode & 0o777) !== 0o600 ||
        (process.getuid && stat.uid !== process.getuid())
      ) {
        throw new SottoError("discovery_invalid");
      }
      // stat 後にファイルが増大しても、読込量を制限する。
      const buffer = Buffer.alloc(MAX_DISCOVERY_BYTES + 1);
      let size = 0;
      while (size < buffer.length) {
        const { bytesRead } = await file.read(
          buffer,
          size,
          buffer.length - size,
          null,
        );
        if (bytesRead === 0) break;
        size += bytesRead;
      }
      if (size > MAX_DISCOVERY_BYTES) throw new SottoError("discovery_invalid");
      const data = discoverySchema.parse(
        JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            buffer.subarray(0, size),
          ),
        ),
      );
      if (data.apiVersion !== 1)
        throw new SottoError("unsupported_api_version");
      return data.port;
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error instanceof SottoError) throw error;
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      throw new SottoError("discovery_missing");
    }
    throw new SottoError("discovery_invalid");
  }
}
