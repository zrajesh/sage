"use client";
/**
 * Research start dialog (design 04, section 13; RSH-6). Responsibility: take a topic, depth, the
 * collection for the report and the weekly monitor choice, show the quota estimate before anything
 * starts, then start one run and point to its progress. Public: ResearchStartDialog.
 */
import { useRouter } from "next/navigation";
import { useCallback, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, SegmentedControl } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { MAX_TOPIC_LENGTH, type ResearchDepth } from "@/contracts/research";
import { fetchCollections } from "@/features/knowledge/api";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import { fetchEstimate, startResearch } from "./api";
import { estimateLine } from "./format";

const DEPTHS = [
  { value: "quick", label: "Quick" },
  { value: "standard", label: "Standard" },
  { value: "deep", label: "Deep" },
] as const;

const DEFAULT_COLLECTION = "";
const MIN_TOPIC = 3;

/** `monitorWeekly` opens the form with weekly monitoring chosen (the "Watch a topic" template). */
type Props = { open: boolean; onClose: () => void; monitorWeekly?: boolean };

function EstimateText({ depth }: { depth: ResearchDepth }) {
  const load = useCallback(() => fetchEstimate(depth), [depth]);
  const { view } = useLoad(load);
  const estimate = loadedValue(view);
  const isFailed = view.kind === "failed";
  const text =
    estimate !== undefined
      ? estimateLine(estimate)
      : isFailed
        ? "The estimate is not available right now."
        : "Estimating…";
  return (
    <p aria-live="polite" className="text-sm text-muted">
      {text}
    </p>
  );
}

function useCollectionOptions(open: boolean) {
  const load = useCallback(() => fetchCollections(), []);
  const { view } = useLoad(load, 0, open);
  const collections = loadedValue(view) ?? [];
  return [
    { value: DEFAULT_COLLECTION, label: "Research reports" },
    ...collections
      .filter(({ name }) => name !== "Research reports")
      .map(({ id, name }) => ({ value: id, label: name })),
  ];
}

function useStart(onClose: () => void) {
  const router = useRouter();
  const toast = useToast();
  const [isStarting, setIsStarting] = useState(false);
  const [failure, setFailure] = useState("");
  // One key per dialog opening: a double submit or a retry after a lost answer starts one run.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const start = async (body: Parameters<typeof startResearch>[0]) => {
    setIsStarting(true);
    setFailure("");
    const outcome = await startResearch(body, key);
    setIsStarting(false);
    if (outcome.kind === "failed") {
      const { message } = outcome;
      setFailure(message);
      return;
    }
    const { id } = outcome;
    const href = `/knowledge/research/${id}`;
    setKey(crypto.randomUUID());
    onClose();
    toast({
      title: "Research started",
      tone: "success",
      ...(body.monitorWeekly
        ? { description: "Sage checks this topic again every week. Change it in Automations." }
        : {}),
      action: {
        label: "View progress",
        run: () => {
          router.push(href);
        },
      },
    });
  };
  return { start, isStarting, failure };
}

type Choices = { depth: ResearchDepth; collection: string; monitorWeekly: boolean };
const INITIAL_CHOICES: Choices = {
  depth: "standard",
  collection: DEFAULT_COLLECTION,
  monitorWeekly: false,
};

function ResearchChoices(props: {
  open: boolean;
  choices: Choices;
  onChange: (choices: Choices) => void;
}) {
  const { open, choices, onChange } = props;
  const { depth, collection, monitorWeekly } = choices;
  const collectionId = useId();
  const monitorId = useId();
  const collections = useCollectionOptions(open);
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span aria-hidden="true" className="text-sm font-medium">
          Depth
        </span>
        <SegmentedControl
          label="Depth"
          options={DEPTHS}
          value={depth}
          onChange={(value) => {
            onChange({ ...choices, depth: value });
          }}
        />
      </div>
      <Field id={collectionId} label="Save to collection">
        <Select
          id={collectionId}
          value={collection}
          options={collections}
          onChange={(value) => {
            onChange({ ...choices, collection: value });
          }}
          className="w-full"
        />
      </Field>
      <Checkbox
        id={monitorId}
        label="Check this topic again every week"
        checked={monitorWeekly}
        onChange={(checked) => {
          onChange({ ...choices, monitorWeekly: checked });
        }}
      />
    </>
  );
}

export function ResearchStartDialog({ open, onClose, monitorWeekly: isWeekly = false }: Props) {
  const topicId = useId();
  const [topic, setTopic] = useState("");
  const [choices, setChoices] = useState<Choices>({ ...INITIAL_CHOICES, monitorWeekly: isWeekly });
  const { depth, collection, monitorWeekly } = choices;
  // A field error is about what the owner typed; a failure is the server's answer (F10).
  const [error, setError] = useState("");
  // The shell mounts this dialog for each opening, so both start empty every time (F11).
  const { start, isStarting, failure } = useStart(onClose);
  const trimmed = topic.trim();
  const isTooShort = trimmed.length < MIN_TOPIC;
  const submit = () => {
    if (isTooShort) {
      setError("Describe the topic in a few words.");
      return;
    }
    void start({
      topic: trimmed,
      depth,
      monitorWeekly,
      ...(collection === DEFAULT_COLLECTION ? {} : { collectionId: collection }),
    });
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      isDismissible={!isStarting}
      isFullScreenOnPhone
      title="Start research"
      description="Sage searches, reads sources and writes a cited report into Knowledge."
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field id={topicId} label="Topic" {...(error === "" ? {} : { error })}>
          <Textarea
            id={topicId}
            value={topic}
            rows={3}
            maxLength={MAX_TOPIC_LENGTH}
            invalid={error !== ""}
            aria-describedby={error === "" ? undefined : `${topicId}-message`}
            placeholder="What should Sage find out?"
            onChange={(event) => {
              setTopic(event.target.value);
              setError("");
            }}
          />
        </Field>
        <ResearchChoices open={open} choices={choices} onChange={setChoices} />
        {open ? <EstimateText depth={depth} /> : null}
        {failure === "" ? null : (
          <p role="alert" className="text-sm text-danger">
            {failure}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button onClick={onClose} disabled={isStarting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isStarting}>
            Start research
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
