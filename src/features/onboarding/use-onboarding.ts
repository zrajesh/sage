"use client";
/** Onboarding state: answers, imported notes and the final list of memories to confirm. */
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { OnboardingAnswers } from "@/contracts/onboarding";
import { fetchAnswerProposals, finishSetup, importNote } from "./api";
import type { Draft } from "./review-step";
import type { NoteFile } from "./steps";

export function initialAnswers(): OnboardingAnswers {
  return {
    name: "",
    role: "",
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    workStart: "09:00",
    workEnd: "17:00",
    answerLength: "balanced",
    tones: [],
    projects: [],
  };
}

export function useOnboarding() {
  const router = useRouter();
  const [answers, setAnswers] = useState(initialAnswers);
  const [files, setFiles] = useState<NoteFile[]>([]);
  const [imported, setImported] = useState<Draft[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const pickFiles = (picked: File[]) => {
    for (const file of picked) {
      const id = `${file.name}-${crypto.randomUUID()}`;
      setFiles((current) => [...current, { id, name: file.name, state: "reading", count: 0 }]);
      void importNote(file).then((outcome) => {
        const items = "items" in outcome ? outcome.items : [];
        const state = "items" in outcome ? "done" : "failed";
        setFiles((current) =>
          current.map((entry) =>
            entry.id === id ? { ...entry, state, count: items.length } : entry,
          ),
        );
        setImported((current) => [
          ...current,
          ...items.map((item, index) => ({ ...item, key: `${id}-${index}`, selected: true })),
        ]);
      });
    }
  };

  /** Builds the review list from the answers and imports; false when it could not be built. */
  const prepareReview = async (): Promise<boolean> => {
    setBusy(true);
    const own = await fetchAnswerProposals(answers);
    setBusy(false);
    if (own === undefined) {
      setError("Sage could not prepare your summary. Try again.");
      return false;
    }
    const mine = own.map((item, index) => ({ ...item, key: `own-${index}`, selected: true }));
    setDrafts([...mine, ...imported]);
    return true;
  };

  const finish = async () => {
    const { name, timeZone } = answers;
    setBusy(true);
    const memories = drafts
      .filter(({ selected, content }) => selected && content.trim() !== "")
      .map(({ content, memoryType, project }) => ({
        content: content.trim(),
        memoryType,
        project,
      }));
    const ok = await finishSetup({
      displayName: name.trim(),
      timeZone: timeZone.trim(),
      memories,
    });
    if (!ok) {
      setBusy(false);
      setError("Setup could not be saved. Check the time zone and try again.");
      return;
    }
    router.push("/");
  };

  return {
    answers,
    setAnswers,
    files,
    drafts,
    setDrafts,
    busy,
    error,
    clearError: () => {
      setError(undefined);
    },
    pickFiles,
    prepareReview,
    finish,
  };
}
