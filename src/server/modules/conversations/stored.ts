/**
 * Parsers for the jsonb a conversation message stores (citations, tool blocks, plan). A value that
 * no longer parses is dropped rather than breaking the chat. Public: storedCitations, storedTools,
 * storedPlan.
 */
import { citationSchema, planSchema, toolBlockSchema } from "@/contracts/chat";
import * as z from "zod/mini";

export const storedCitations = z.catch(z.array(citationSchema), []);
/** Blocks saved before CHAT-6 have no approval; the approval's state is read live (overlay below). */
export const storedTools = z.catch(
  z.array(
    z.extend(toolBlockSchema, {
      approval: z.pipe(
        z.optional(toolBlockSchema.shape.approval),
        z.transform((value) => value ?? null),
      ),
    }),
  ),
  [],
);

/** A stored plan that no longer parses is left out rather than breaking the chat. */
export const storedPlan = z.catch(z.nullable(planSchema), null);
