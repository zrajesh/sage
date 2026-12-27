"use client";
/**
 * Composer pinned under the stream: Enter sends and Shift+Enter adds a line, except on a touch
 * screen, where Enter adds a line and Send is the button (design 06, section 4). Stop while streaming.
 */
import {
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { MAX_MESSAGE_LENGTH } from "@/contracts/chat";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { forgetChatDraft, peekChatDraft } from "./api";

type ComposerProps = {
  /** The conversation whose kept draft (from Quick capture's Ask Sage) fills the field. */
  draftFor: string;
  isStreaming: boolean;
  isDisabled: boolean;
  onSend: (content: string) => void;
  onStop: () => void;
  /** Context chips above the field, such as the chat's project. */
  context?: ReactNode;
};

const NO_SUBSCRIPTION = () => () => undefined;

export function Composer(props: ComposerProps) {
  const { draftFor } = props;
  // The draft lives in this tab's storage, which the server cannot see: the server renders an
  // empty field, and the client remounts the field with the draft once hydrated.
  const draft = useSyncExternalStore(
    NO_SUBSCRIPTION,
    () => peekChatDraft(draftFor),
    () => null,
  );
  return (
    <ComposerForm key={draft === null ? "server" : "client"} {...props} initial={draft ?? ""} />
  );
}

function ComposerForm(props: ComposerProps & { initial: string }) {
  const { draftFor, isStreaming, isDisabled, onSend, onStop, initial, context } = props;
  const [value, setValue] = useState(initial);
  const trimmed = value.trim();
  const canSend = trimmed !== "" && !isStreaming && !isDisabled;

  const submit = () => {
    if (!canSend) return;
    onSend(trimmed);
    forgetChatDraft(draftFor);
    setValue("");
  };
  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault();
    submit();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const { key, shiftKey, nativeEvent } = event;
    if (key !== "Enter" || shiftKey || nativeEvent.isComposing) return;
    if (!window.matchMedia("(pointer: coarse)").matches) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form
      onSubmit={onSubmit}
      className="sticky bottom-16 flex flex-col gap-1.5 bg-bg pb-2 pt-2 keyboard:bottom-(--keyboard-inset) sm:bottom-0"
    >
      {context === undefined ? null : <div className="flex min-w-0 items-center">{context}</div>}
      <div className="flex items-end gap-2">
        <Textarea
          id="chat-message"
          aria-label="Message"
          placeholder="Message Sage"
          rows={2}
          enterKeyHint="enter"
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
      </div>
    </form>
  );
}
