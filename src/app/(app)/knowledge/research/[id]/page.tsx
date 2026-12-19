/** Research progress screen (design 04, section 13). */
import { notFound } from "next/navigation";
import * as z from "zod/mini";
import { ResearchProgress } from "@/features/research/progress-view";

export default async function ResearchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <ResearchProgress id={id} />;
}
