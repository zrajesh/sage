/**
 * Reply usage line (CHAT-10): which model answered and how much of today's model quota the reply
 * used, as one muted line under the reply. Pure formatting. Public: replyUsageText.
 */
import type { ReplyUsage } from "@/contracts/chat";

/** Below this share the line says "under 0.1 %", so a tiny reply never reads as free. */
const SMALLEST_SHARE = 0.1;

function shareText(percent: number): string {
  if (percent < SMALLEST_SHARE) {
    return `under ${SMALLEST_SHARE.toLocaleString("en")} %`;
  }
  const rounded = percent < 10 ? Math.round(percent * 10) / 10 : Math.round(percent);
  return `${rounded.toLocaleString("en")} %`;
}

export function replyUsageText(usage: ReplyUsage): string {
  const { models, tokens, quotaPercent } = usage;
  const tokenText = `${tokens.toLocaleString("en")} token${tokens === 1 ? "" : "s"}`;
  return `${models.join(", then ")} · ${tokenText} · ${shareText(quotaPercent)} of today's quota`;
}
