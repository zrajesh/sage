/** Layout for every signed-in screen: session check, then the app shell (design 03). */
import type { ReactNode } from "react";
import { AppShell } from "@/features/shell/app-shell";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { ownerName } from "@/server/modules/access/profile";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { nudgeDispatcher } from "@/workflows/dispatcher";

export const dynamic = "force-dynamic";

export default async function SignedInLayout({ children }: { children: ReactNode }) {
  const ownerId = await requirePageSession();
  // A signed-in visit runs background work that is due (retries, work a stopped process left).
  nudgeDispatcher();
  const name = await withOwner(getDb(), ownerId, (tx) => ownerName(tx));
  return (
    <AppShell ownerId={ownerId} ownerName={name}>
      {children}
    </AppShell>
  );
}
