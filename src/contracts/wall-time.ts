/**
 * Wall-clock time shared by automation schedules and notification quiet hours. Kept on its own so
 * the notifications contract, loaded on every page by the shell, does not pull in the automation
 * and briefing contracts. Public: wallTimeSchema.
 */
import * as z from "zod/mini";

/** A wall-clock time, 24-hour "HH:MM". */
export const wallTimeSchema = z.string().check(z.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/));
