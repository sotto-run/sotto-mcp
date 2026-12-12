import { homedir } from "node:os";
import { join } from "node:path";
import { SottoError } from "./errors.ts";

export function discoveryPath(): string {
  return join(
    homedir(),
    "Library",
    "Application Support",
    "run.sotto.app",
    "local-api.json",
  );
}

export function readToken(value: string | undefined): string {
  if (!value) throw new SottoError("token_missing");
  if (value.length > 4096 || !/^[A-Za-z0-9\-._~+/]+=*$/.test(value)) {
    throw new SottoError("token_invalid");
  }
  return value;
}
