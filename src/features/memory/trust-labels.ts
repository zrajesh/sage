/** Plain-language source labels for memory trust tiers, shared by every memory screen. */
import type { MemoryDetail } from "@/contracts/memory";

export const TRUST_LABELS: Record<MemoryDetail["trust"], string> = {
  owner_stated: "You said this",
  observed: "Seen in your records",
  inferred: "Sage inferred this",
  untrusted: "From outside content",
};
