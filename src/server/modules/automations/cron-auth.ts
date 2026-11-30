/**
 * Cron caller check (architecture 06: forged cron call). Responsibility: accept only the platform
 * cron's `Authorization: Bearer <CRON_SECRET>`, compared in constant time; refuse everything when no
 * secret is configured. Public: isCronCaller.
 */
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function isCronCaller(authorization: string | null, secret: string | undefined): boolean {
  if (secret === undefined || authorization === null) {
    return false;
  }
  return timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`));
}
