import { z } from "zod";

export const limits = {
  pageSize: 100,
  defaultPageSize: 50,
  batchSize: 100,
  entryLength: 256,
  previewLength: 16_384,
  requestBytes: 256 * 1024,
  responseBytes: 1024 * 1024,
  timeoutMs: 10_000,
} as const;

const revision = z.string().min(1).max(256);
const cursor = z.string().min(1).max(2048);
const entryText = z.string().min(1).max(limits.entryLength);
export const entrySchema = z.object({
  source: entryText,
  replacement: entryText,
});
export const statusInput = z.strictObject({});
export const statusOutput = z.object({
  apiVersion: z.literal(1),
  appVersion: z.string().min(1).max(128),
  capabilities: z.object({
    listUserDictionary: z.boolean(),
    upsertUserDictionary: z.boolean(),
    previewCorrection: z.boolean(),
  }),
  dictionary: z.object({
    count: z.number().int().nonnegative(),
    limit: z.number().int().nonnegative().nullable(),
  }),
});

export const listInput = z.strictObject({
  query: z.string().max(256).optional(),
  limit: z.number().int().min(1).max(limits.pageSize).optional(),
  cursor: cursor.optional(),
});
export const listOutput = z.object({
  entries: z.array(entrySchema).max(limits.pageSize),
  revision,
  nextCursor: cursor.nullable(),
});

export const upsertInput = z.strictObject({
  expectedRevision: revision,
  entries: z
    .array(z.strictObject({ source: entryText, replacement: entryText }))
    .min(1)
    .max(limits.batchSize),
});
export const upsertOutput = z.object({
  entries: z.array(entrySchema).min(1).max(limits.batchSize),
  revision,
});

export const previewInput = z.strictObject({
  text: z.string().min(1).max(limits.previewLength),
  bundleId: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/)
    .optional(),
});
export const previewOutput = z.object({
  text: z.string().max(limits.responseBytes),
  revision,
});

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1).max(128),
    message: z.string().max(4096),
  }),
});
