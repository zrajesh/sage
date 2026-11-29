"use client";
/**
 * Summarize (KB-7, design 04 section 12): asks for a summary and shows it above the text, or says
 * why there is none: the model's daily limit, or Sage being unavailable. The summary is model
 * output shown as plain text only.
 */
import { useState } from "react";
import type { SummaryResponse } from "@/contracts/knowledge";
import { Banner, Card } from "@/components/ui/surface";
import { summarizeDocument } from "./api";

type SummaryState = SummaryResponse | "idle" | "loading" | "unreachable";

export function useSummary(id: string) {
  const [state, setState] = useState<SummaryState>("idle");
  const summarize = async () => {
    setState("loading");
    setState((await summarizeDocument(id)) ?? "unreachable");
  };
  return { state, isSummarizing: state === "loading", summarize };
}

const TIME = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

export function SummaryPanel({ state }: { state: SummaryState }) {
  if (state === "idle" || state === "loading") return null;
  if (state === "unreachable") {
    return <Banner tone="danger">Could not summarize this document. Try again.</Banner>;
  }
  switch (state.status) {
    case "ok": {
      const { summary, isPartial } = state;
      return (
        <Card
          title="Summary"
          {...(isPartial ? { description: "From the beginning of a long document." } : {})}
        >
          <p className="whitespace-pre-line break-words">{summary}</p>
        </Card>
      );
    }
    case "quota": {
      const { resetAt } = state;
      return (
        <Banner tone="warning">
          The daily model limit is used up. Try again after {TIME.format(new Date(resetAt))}.
        </Banner>
      );
    }
    case "unavailable":
      return <Banner tone="danger">Sage could not summarize this right now. Try again.</Banner>;
  }
}
