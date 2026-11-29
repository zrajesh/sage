/** Placeholder for destinations whose screens land in later tasks; unknown sections are 404. */
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/surface";
import { SECTION_TITLES } from "@/features/shell/nav-config";

type Params = Promise<{ section: string }>;

export default async function SectionPage({ params }: { params: Params }) {
  const { section } = await params;
  const title = SECTION_TITLES[section];
  if (title === undefined) notFound();
  return (
    <>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <EmptyState
        title="Coming soon"
        description={`${title} will be available in a later step of the build.`}
      />
    </>
  );
}
