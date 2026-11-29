/** Activity contracts shared by the API and the interface. */
import { z } from "zod";

export const runItemSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid().nullable(),
  status: z.string(),
  errorCode: z.string().nullable(),
  createdAt: z.iso.datetime(),
  inputTokens: z.number(),
  outputTokens: z.number(),
});

export const runPageSchema = z.object({
  items: z.array(runItemSchema),
  nextCursor: z.string().nullable(),
});

export type RunItem = z.infer<typeof runItemSchema>;
