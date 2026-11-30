/** Project detail screen. */
import { ProjectScreen } from "@/features/projects/project-screen";

type Params = Promise<{ id: string }>;

export default async function ProjectPage({ params }: { params: Params }) {
  const { id } = await params;
  return <ProjectScreen projectId={id} />;
}
