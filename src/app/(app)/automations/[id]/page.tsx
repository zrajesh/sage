/** One automation in the editor, with its runs. */
import { AutomationEditor } from "@/features/automations/automation-editor";

type Params = Promise<{ id: string }>;

export default async function AutomationEditorPage({ params }: { params: Params }) {
  const { id } = await params;
  return <AutomationEditor automationId={id} />;
}
