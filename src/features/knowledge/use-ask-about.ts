"use client";
/**
 * "Ask about this" (design 04, section 12): starts a chat that answers from one document only and
 * opens it. Public: useAskAbout(documentId).
 */
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { createConversation } from "@/features/chat/start";

export function useAskAbout(documentId: string) {
  const router = useRouter();
  const toast = useToast();
  const [isStarting, setIsStarting] = useState(false);
  const ask = useCallback(async () => {
    setIsStarting(true);
    const id = await createConversation(documentId);
    if (id === undefined) {
      setIsStarting(false);
      toast({ title: "Could not start a chat. Try again.", tone: "danger" });
      return;
    }
    router.push(`/chat/${id}`);
  }, [documentId, router, toast]);
  return { ask, isStarting };
}
