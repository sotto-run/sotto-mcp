import { errorResult } from "../errors.ts";

export async function toolResult<T extends Record<string, unknown>>(
  operation: () => Promise<T>,
) {
  try {
    const data = await operation();
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data) }],
      structuredContent: data,
    };
  } catch (error) {
    return errorResult(error);
  }
}

export const readOnlyAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;
