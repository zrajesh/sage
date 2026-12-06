/** Shopping research progress and comparison (design 04, section 13a). */
import { notFound } from "next/navigation";
import { z } from "zod";
import { ShoppingRunView } from "@/features/shopping/run-view";

export default async function ShoppingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <ShoppingRunView id={id} />;
}
