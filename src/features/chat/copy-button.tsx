"use client";
/** Copies text to the clipboard and says whether it worked (a reply, a code block). */
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const toast = useToast();
  const copy = () => {
    navigator.clipboard.writeText(text).then(
      () => {
        toast({ title: "Copied", tone: "success" });
      },
      () => {
        toast({ title: "Could not copy", tone: "danger" });
      },
    );
  };
  return (
    <Button variant="ghost" size="sm" onClick={copy} aria-label={label}>
      Copy
    </Button>
  );
}
