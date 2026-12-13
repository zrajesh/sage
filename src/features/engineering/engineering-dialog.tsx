"use client";
/**
 * Engineering dialog (ENG, ADR-070, ADR-124). Responsibility: pick a chosen repository and a task
 * (analyse the repository, prioritize its open issues, draft its documentation, or summarize,
 * review or trace the impact of a pull request), ask once, and show
 * the checked answer in place. Shows the five data states for the repository list: loading, failed
 * with retry, none chosen (with the way to Integrations), and loaded. Public: EngineeringDialog.
 */
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select, TextInput } from "@/components/ui/field";
import type { EngineeringInput, EngineeringKind, EngineeringResult } from "@/contracts/engineering";
import { fetchRepositories } from "@/features/integrations/api";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import { askEngineering } from "./api";
import { EngineeringResultView } from "./result-view";

const KINDS: readonly { value: EngineeringKind; label: string }[] = [
  { value: "review", label: "Review a pull request" },
  { value: "pr_summary", label: "Summarize a pull request" },
  { value: "impact", label: "Impact of a pull request" },
  { value: "analysis", label: "Analyse the repository" },
  { value: "issues", label: "Prioritize open issues" },
  { value: "docs", label: "Draft documentation" },
];

/** Tasks about the whole repository need no pull request number. */
const isRepositoryTask = (kind: EngineeringKind): kind is "analysis" | "issues" | "docs" =>
  kind === "analysis" || kind === "issues" || kind === "docs";

/** `repository` is chosen first when the dialog opens from that repository's row. */
type Props = { open: boolean; repository?: string | undefined; onClose: () => void };

function useChosenRepositories(open: boolean) {
  const load = useCallback(() => fetchRepositories(), []);
  const { view, reload } = useLoad(load, 0, open);
  const repositories = (loadedValue(view)?.repositories ?? []).filter(
    ({ access }) => access !== "none",
  );
  return { view, reload, names: repositories.map(({ fullName }) => fullName) };
}

/** What the owner picked; kept so "Ask another" starts from the last question. */
type Choice = { repository: string; kind: EngineeringKind; number: string };

/** The request body, or the message saying what is missing. */
function bodyOf(choice: Choice) {
  const { repository, kind, number } = choice;
  if (isRepositoryTask(kind)) return { repository, kind } satisfies EngineeringInput;
  const parsed = Number(number.trim());
  if (!Number.isInteger(parsed) || parsed < 1) return "Enter the pull request number.";
  return { repository, kind, number: parsed } satisfies EngineeringInput;
}

function RepositoryState(props: { kind: "loading" | "failed" | "empty"; onRetry: () => void }) {
  const { kind, onRetry } = props;
  if (kind === "loading") return <p className="text-sm text-muted">Loading repositories…</p>;
  if (kind === "failed") {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-sm">
        <p>Could not load your repositories.</p>
        <Button size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <p className="text-sm">
      Sage has no repository to read yet. Choose one in{" "}
      <Link href="/integrations" className="text-accent underline">
        Integrations
      </Link>
      .
    </p>
  );
}

function useAsk() {
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<EngineeringResult | undefined>(undefined);
  const controllerRef = useRef<AbortController | undefined>(undefined);
  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = undefined;
    setIsAsking(false);
  }, []);
  useEffect(() => cancel, [cancel]);
  const ask = async (body: EngineeringInput) => {
    const controller = new AbortController();
    controllerRef.current = controller;
    setIsAsking(true);
    setError("");
    const outcome = await askEngineering(body, controller.signal);
    if (outcome.kind === "cancelled" || controllerRef.current !== controller) return;
    controllerRef.current = undefined;
    setIsAsking(false);
    if (outcome.kind === "failed") {
      const { message } = outcome;
      setError(message);
      return;
    }
    const { result: answered } = outcome;
    setResult(answered);
  };
  return { ask, cancel, isAsking, error, setError, result, setResult };
}

type FormProps = {
  names: string[];
  initial: Choice;
  isAsking: boolean;
  /** The server's answer when asking failed; shown apart from field errors (F10). */
  failure: string;
  onAsk: (choice: Choice, body: EngineeringInput) => void;
  onCancel: () => void;
};

function TaskForm(props: FormProps) {
  const { names, initial, isAsking, failure, onAsk, onCancel } = props;
  const [error, setError] = useState("");
  const repositoryId = useId();
  const kindId = useId();
  const numberId = useId();
  const { repository: initialRepository, kind: initialKind, number: initialNumber } = initial;
  const [picked, setPicked] = useState(initialRepository);
  const [kind, setKind] = useState<EngineeringKind>(initialKind);
  const [number, setNumber] = useState(initialNumber);
  const repository = names.includes(picked) ? picked : (names[0] ?? "");
  const hasError = error !== "";
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const choice = { repository, kind, number };
        const body = bodyOf(choice);
        if (typeof body === "string") setError(body);
        else onAsk(choice, body);
      }}
    >
      <Field id={repositoryId} label="Repository">
        <Select
          id={repositoryId}
          value={repository}
          options={names.map((name) => ({ value: name, label: name }))}
          onChange={setPicked}
          className="w-full"
        />
      </Field>
      <Field id={kindId} label="Task">
        <Select id={kindId} value={kind} options={KINDS} onChange={setKind} className="w-full" />
      </Field>
      {isRepositoryTask(kind) ? null : (
        <Field id={numberId} label="Pull request number" {...(hasError ? { error } : {})}>
          <TextInput
            id={numberId}
            inputMode="numeric"
            value={number}
            invalid={hasError}
            aria-describedby={hasError ? `${numberId}-message` : undefined}
            onChange={(event) => {
              setNumber(event.target.value);
              setError("");
            }}
          />
        </Field>
      )}
      {isRepositoryTask(kind) && hasError ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {failure === "" ? null : (
        <p role="alert" className="text-sm text-danger">
          {failure}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" loading={isAsking}>
          Ask
        </Button>
      </div>
      <p role="status" className="sr-only">
        {isAsking ? "Sage is reading the code. This can take a minute." : ""}
      </p>
    </form>
  );
}

/** Focus moves to the answer when it arrives, so keyboard and screen reader users land on it. */
function Answered(props: { result: EngineeringResult; onClose: () => void; onAgain: () => void }) {
  const { result, onClose, onAgain } = props;
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  return (
    <div className="flex flex-col gap-4">
      <h3 ref={headingRef} tabIndex={-1} className="text-base font-semibold focus:outline-none">
        Answer
      </h3>
      <EngineeringResultView result={result} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button onClick={onClose}>Close</Button>
        <Button variant="primary" onClick={onAgain}>
          Ask another
        </Button>
      </div>
    </div>
  );
}

function stateOf(kind: "loading" | "failed" | "loaded", count: number) {
  if (kind === "loaded") return count === 0 ? "empty" : undefined;
  return kind;
}

export function EngineeringDialog({ open, repository = "", onClose }: Props) {
  const { view, reload, names } = useChosenRepositories(open);
  const { ask, cancel, isAsking, error, setError, result, setResult } = useAsk();
  const fresh: Choice = { repository, kind: "review", number: "" };
  const [last, setLast] = useState<Choice | undefined>(undefined);
  useEffect(() => {
    if (!open) {
      cancel();
      setError("");
      setResult(undefined);
    }
  }, [open, cancel, setError, setResult]);
  const close = () => {
    cancel();
    setLast(undefined);
    onClose();
  };
  const state = stateOf(view.kind, names.length);
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Ask about code"
      description="Sage reads the files it needs and cites file and line. It names the files it did not read."
    >
      {state !== undefined ? (
        <RepositoryState kind={state} onRetry={() => void reload()} />
      ) : result !== undefined ? (
        <Answered
          result={result}
          onClose={close}
          onAgain={() => {
            setResult(undefined);
          }}
        />
      ) : (
        <TaskForm
          names={names}
          initial={last ?? fresh}
          isAsking={isAsking}
          failure={error}
          onAsk={(choice, body) => {
            setLast(choice);
            void ask(body);
          }}
          onCancel={close}
        />
      )}
    </Dialog>
  );
}
