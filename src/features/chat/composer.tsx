"use client";
/** Composer pinned under the stream: Enter sends, Shift+Enter adds a line, Stop while streaming. */
import { useState, type SyntheticEvent, type KeyboardEvent } from "react";
import { MAX_MESSAGE_LENGTH } from "@/contracts/chat";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";

export function Composer(props: {
  isStreaming: boolean;
  isDisabled: boolean;
  onSend: (content: string) => void;
  onStop: () => void;
}) {
  const { isStreaming, isDisabled, onSend, onStop } = props;
  const [value, setValue] = useState("");
  const trimmed = value.trim();
  const canSend = trimmed !== "" && !isStreaming && !isDisabled;

  const submit = () => {
    if (!canSend) return;
    onSend(trimmed);
    setValue("");
  };
  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault();
    submit();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const { key, shiftKey, nativeEvent } = event;
    if (key === "Enter" && !shiftKey && !nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form
      onSubmit={onSubmit}
      className="sticky bottom-16 flex items-end gap-2 bg-bg pb-2 pt-2 sm:bottom-0"
    >
      <Textarea
        id="chat-message"
        aria-label="Message"
        placeholder="Message Sage"
        rows={2}
        maxLength={MAX_MESSAGE_LENGTH}
        value={value}
        disabled={isDisabled}
        onChange={(event) => {
          setValue(event.target.value);
        }}
        onKeyDown={onKeyDown}
        className="max-h-48 flex-1 resize-none"
      />
      {isStreaming ? (
        <Button onClick={onStop}>
          <span aria-hidden="true" className="size-2.5 bg-current" />
          Stop
        </Button>
      ) : (
        <Button type="submit" variant="primary" disabled={!canSend}>
          Send
        </Button>
      )}
    </form>
  );
}
