/** Signed-in sessions for Settings (ACC-3; design 04 section 21, Sessions and security). */
import * as z from "zod/mini";

export const sessionItemSchema = z.object({
  id: z.uuid(),
  /** Browser and system read from the user agent, such as "Chrome on macOS". */
  device: z.string(),
  createdAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  isCurrent: z.boolean(),
});

export const sessionListSchema = z.object({ items: z.array(sessionItemSchema) });
export const revokedCountSchema = z.object({ revoked: z.int().check(z.gte(0)) });

export type SessionItem = z.infer<typeof sessionItemSchema>;
export type SessionList = z.infer<typeof sessionListSchema>;
