/** A new automation, saved as a draft first; `?template=` opens it with a template's form. */
import { AutomationEditor } from "@/features/automations/automation-editor";

export default async function NewAutomationPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { template } = await props.searchParams;
  return <AutomationEditor {...(typeof template === "string" ? { template } : {})} />;
}
