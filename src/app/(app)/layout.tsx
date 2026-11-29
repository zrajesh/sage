/** Layout for every signed-in screen: session check, then the app shell (design 03). */
import type { ReactNode } from "react";
import { AppShell } from "@/features/shell/app-shell";
import { requirePageSession } from "@/server/modules/access/page-guard";

export const dynamic = "force-dynamic";

export default async function SignedInLayout({ children }: { children: ReactNode }) {
  await requirePageSession();
  return <AppShell>{children}</AppShell>;
}
