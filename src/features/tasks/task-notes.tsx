"use client";
/** Comments and the event history timeline in the task sheet (design 04, section 6; TSK-4). */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import type { TaskDetail } from "@/contracts/tasks";
import { formatAgo } from "@/features/projects/format";
import type { TaskSheetActions } from "./use-task";

export function CommentList(props: {
  comments: TaskDetail["comments"];
  actions: TaskSheetActions;
}) {
  const { comments, actions } = props;
  const [body, setBody] = useState("");
  const [isSending, setSending] = useState(false);
  return (
    <section aria-labelledby="comments-heading" className="flex flex-col gap-2">
      <h3 id="comments-heading" className="font-semibold">
        Comments
      </h3>
      {comments.length === 0 ? null : (
        <ul aria-label="Comments" className="flex flex-col gap-2">
          {comments.map(({ id, body: text, createdAt }) => (
            <li key={id} className="rounded-md bg-surface-2 px-3 py-2">
              <p className="break-words whitespace-pre-wrap">{text}</p>
              <p className="text-xs text-muted">{formatAgo(createdAt)}</p>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = body.trim();
          if (trimmed === "" || isSending) return;
          setSending(true);
          void actions.comment(trimmed).then((isSaved) => {
            setSending(false);
            if (isSaved) setBody("");
          });
        }}
      >
        <Textarea
          id="new-comment"
          aria-label="New comment"
          placeholder="Add a comment…"
          rows={2}
          maxLength={4000}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
          }}
        />
        <Button type="submit" size="sm" className="self-end" loading={isSending}>
          Comment
        </Button>
      </form>
    </section>
  );
}

export function EventHistory({ events }: { events: TaskDetail["events"] }) {
  return (
    <section aria-labelledby="history-heading" className="flex flex-col gap-2">
      <h3 id="history-heading" className="font-semibold">
        History
      </h3>
      <ol aria-label="History" className="flex flex-col gap-2 border-l border-border pl-3">
        {events.map(({ id, summary, createdAt }) => (
          <li key={id} className="text-sm">
            <span className="break-words">{summary}</span>{" "}
            <span className="text-muted">· {formatAgo(createdAt)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
