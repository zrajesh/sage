"use client";
/** Client half of the component gallery: every component in its main states. */
import { useState } from "react";
import { ApprovalCard } from "@/components/ui/approval-card";
import { Badge, StatusPill, type RunStatus } from "@/components/ui/badge";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Checkbox, SegmentedControl, Switch, Tabs } from "@/components/ui/controls";
import { ConfirmDialog, Sheet } from "@/components/ui/dialog";
import { Field, TextInput, Textarea } from "@/components/ui/field";
import { QuotaMeter } from "@/components/ui/progress";
import { Banner, Card, EmptyState, Kbd, Skeleton } from "@/components/ui/surface";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { Pickers } from "./gallery-pickers";
import { GalleryTable } from "./gallery-table";

const VARIANTS: ButtonVariant[] = [
  "primary",
  "secondary",
  "ghost",
  "destructive",
  "destructive-ghost",
  "link",
];
const STATUSES: RunStatus[] = [
  "running",
  "waiting_approval",
  "waiting_quota",
  "completed",
  "failed",
  "cancelled",
  "paused",
];

function Overlays() {
  const [isConfirmOpen, setConfirmOpen] = useState(false);
  const [isSheetOpen, setSheetOpen] = useState(false);
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        onClick={() => {
          setConfirmOpen(true);
        }}
      >
        Open confirm
      </Button>
      <Button
        onClick={() => {
          setSheetOpen(true);
        }}
      >
        Open sheet
      </Button>
      <Button
        onClick={() => {
          toast({ title: "Saved", description: "Changes stored.", tone: "success" });
        }}
      >
        Show toast
      </Button>
      <Button
        onClick={() => {
          toast({
            title: "Task completed",
            action: { label: "Undo", run: () => undefined },
          });
        }}
      >
        Show undo toast
      </Button>
      <ConfirmDialog
        open={isConfirmOpen}
        onClose={() => {
          setConfirmOpen(false);
        }}
        title="Delete project?"
        description="The project and its tasks are removed. Memories stay."
        confirmLabel="Delete project"
        onConfirm={() => {
          setConfirmOpen(false);
        }}
      />
      <Sheet
        open={isSheetOpen}
        onClose={() => {
          setSheetOpen(false);
        }}
        title="Details"
      >
        <p>Sheet content.</p>
      </Sheet>
    </div>
  );
}

function Choices() {
  const [checked, setChecked] = useState(true);
  const [on, setOn] = useState(false);
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [tab, setTab] = useState<"all" | "unread">("all");
  return (
    <div className="flex flex-col gap-3">
      <Checkbox id="gal-check" label="Remember me" checked={checked} onChange={setChecked} />
      <Checkbox
        id="gal-mixed"
        label="Some selected"
        checked={false}
        indeterminate
        onChange={setChecked}
      />
      <Switch label="Daily briefing" checked={on} onChange={setOn} />
      <SegmentedControl
        label="Density"
        value={density}
        onChange={setDensity}
        options={[
          { value: "comfortable", label: "Comfortable" },
          { value: "compact", label: "Compact" },
        ]}
      />
      <Tabs
        label="Notifications"
        value={tab}
        onChange={setTab}
        options={[
          { value: "all", label: "All" },
          { value: "unread", label: "Unread" },
        ]}
      />
    </div>
  );
}

export function Gallery() {
  return (
    <ToastProvider>
      <main className="mx-auto flex max-w-3xl flex-col gap-6 p-4">
        <h1 className="text-2xl font-semibold">Components</h1>
        <div className="flex flex-wrap gap-2">
          {VARIANTS.map((variant) => (
            <Button key={variant} variant={variant}>
              {variant}
            </Button>
          ))}
          <Button loading>Saving</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((status) => (
            <StatusPill key={status} status={status} />
          ))}
          <Badge tone="accent">accent</Badge>
          <Kbd>⌘ K</Kbd>
        </div>
        <Field id="title" label="Title" help="Shown in lists.">
          <TextInput id="title" />
        </Field>
        <Field id="notes" label="Notes" optional error="Notes are too long.">
          <Textarea id="notes" invalid />
        </Field>
        <Card title="Quota" description="Model tokens">
          <QuotaMeter used={1240} limit={200000} unit="tokens" resetsAt="00:00 UTC" />
          <QuotaMeter used={160000} limit={200000} unit="tokens" resetsAt="00:00 UTC" />
          <QuotaMeter used={190000} limit={200000} unit="tokens" resetsAt="00:00 UTC" />
        </Card>
        <Banner tone="warning">Quota is almost used up.</Banner>
        <Skeleton className="h-8 w-full" />
        <EmptyState title="No projects yet" description="Create one to group tasks." />
        <ApprovalCard
          actionSentence="Send email to a sample recipient"
          requester={{ label: "Chat “Sample plans”", href: "/chat" }}
          risk="high"
          input={"to: sample@example.test\nsubject: Hello"}
          untrustedSources={["Email from a sample sender"]}
          expiresAt="in 10 minutes"
          isExpired={false}
          onApprove={() => undefined}
          onReject={() => undefined}
          onEdit={() => undefined}
        />
        <Choices />
        <Pickers />
        <GalleryTable />
        <Overlays />
      </main>
    </ToastProvider>
  );
}
