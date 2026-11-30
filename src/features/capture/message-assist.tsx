"use client";
/**
 * Help with a message shared from another app (MSG-1, MSG-3; design 04 section 13b): Summarize and
 * Draft a reply. A drafted reply shows Copy reply and says Sage can't send it: the owner pastes it
 * in the other app and sends it themselves. Model output is shown as plain text only.
 * Public: useMessageAssist, MessageAssistActions, MessageAssistPanel.
 */
import { useState } from "react";
import { assistResponseSchema, type AssistAction, type AssistResponse } from "@/contracts/messages";
import { Button } from "@/components/ui/button";
import { Banner, Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/features/shell/api-fetch";

type AssistState =
  | { kind: "idle" }
  | { kind: "loading"; action: AssistAction }
  | { kind: "done"; response: AssistResponse }
  | { kind: "unreachable"; action: AssistAction };

async function requestAssist(action: AssistAction, text: string) {
  const response = await apiFetch("/api/v1/messages/assist", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, text }),
  }).catch(() => undefined);
  if (response?.ok !== true) return undefined;
  const { success, data } = assistResponseSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data : undefined;
}

export function useMessageAssist() {
  const [state, setState] = useState<AssistState>({ kind: "idle" });
  const run = async (action: AssistAction, text: string) => {
    if (text === "" || state.kind === "loading") return;
    setState({ kind: "loading", action });
    const response = await requestAssist(action, text);
    setState(response === undefined ? { kind: "unreachable", action } : { kind: "done", response });
  };
  return {
    state,
    run,
    clear: () => {
      setState({ kind: "idle" });
    },
  };
}

function loadingAction(state: AssistState): AssistAction | undefined {
  switch (state.kind) {
    case "loading": {
      const { action } = state;
      return action;
    }
    case "idle":
    case "done":
    case "unreachable":
      return undefined;
  }
}

export function MessageAssistActions(props: {
  state: AssistState;
  isDisabled: boolean;
  isWide: boolean;
  onRun: (action: AssistAction) => void;
}) {
  const { state, isDisabled, isWide, onRun } = props;
  const loading = loadingAction(state);
  const button = (action: AssistAction, label: string) => (
    <Button
      size={isWide ? "lg" : "md"}
      className={isWide ? "flex-1 justify-center" : undefined}
      loading={loading === action}
      disabled={isDisabled || (loading !== undefined && loading !== action)}
      onClick={() => {
        onRun(action);
      }}
    >
      {label}
    </Button>
  );
  return (
    <div className="flex flex-wrap gap-2">
      {button("summarize", "Summarize")}
      {button("reply", "Draft a reply")}
    </div>
  );
}

const TIME = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function CopyReply({ text }: { text: string }) {
  const toast = useToast();
  const copy = () => {
    navigator.clipboard.writeText(text).then(
      () => {
        toast({ tone: "success", title: "Reply copied" });
      },
      () => {
        toast({ tone: "danger", title: "Could not copy", description: "Select the text instead." });
      },
    );
  };
  return (
    <Button variant="primary" onClick={copy}>
      Copy reply
    </Button>
  );
}

function OkPanel({ action, text }: { action: AssistAction; text: string }) {
  if (action === "summarize") {
    return (
      <Card title="Summary">
        <p className="whitespace-pre-line break-words">{text}</p>
      </Card>
    );
  }
  return (
    <Card title="Drafted reply">
      <div className="flex flex-col gap-3">
        <p className="whitespace-pre-line break-words select-text">{text}</p>
        <p className="text-sm text-muted">
          Sage can&apos;t send this for you. Paste it in the app and send it yourself.
        </p>
        <div>
          <CopyReply text={text} />
        </div>
      </div>
    </Card>
  );
}

export function MessageAssistPanel({ state }: { state: AssistState }) {
  switch (state.kind) {
    case "idle":
    case "loading":
      return null;
    case "unreachable":
      return (
        <Banner tone="danger">Could not reach Sage. Check the connection and try again.</Banner>
      );
    case "done":
      break;
  }
  const { response } = state;
  switch (response.status) {
    case "ok": {
      const { action, text } = response;
      return <OkPanel action={action} text={text} />;
    }
    case "quota": {
      const { resetAt } = response;
      return (
        <Banner tone="warning">
          The daily model limit is used up. Try again after {TIME.format(new Date(resetAt))}.
        </Banner>
      );
    }
    case "unavailable":
      return (
        <Banner tone="danger">Sage could not help with this message right now. Try again.</Banner>
      );
  }
}
