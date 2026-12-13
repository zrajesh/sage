"use client";
/**
 * Add MCP server dialog (design 04 section 16; ADR-060): address, name and an optional bearer
 * credential. Sage discovers the server's tools before saving anything, so a refusal is shown here
 * and nothing is added. The credential is sent once, sealed on the server and never shown again.
 * Public: AddMcpServerDialog.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, TextInput } from "@/components/ui/field";
import { mcpServerUrlSchema, type McpServerSummary } from "@/contracts/mcp";
import { addMcpServer } from "./mcp-api";

type Draft = { url: string; name: string; credential: string };
type Problems = { url?: string; name?: string };

const EMPTY: Draft = { url: "", name: "", credential: "" };

function problemsOf(draft: Draft): Problems {
  const { url, name } = draft;
  return {
    ...(mcpServerUrlSchema.safeParse(url).success
      ? {}
      : { url: "Use an https:// address without a password in it." }),
    ...(name.trim() === "" ? { name: "Give the server a name." } : {}),
  };
}

/** Field's `error` is optional, so it is passed only when there is one. */
const errorOf = (message: string | undefined) => (message === undefined ? {} : { error: message });

type OnAdded = (server: McpServerSummary, skippedTools: number) => void;

function useAddServer(onClose: () => void, onAdded: OnAdded) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [isShowingProblems, setShowingProblems] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const close = () => {
    setDraft(EMPTY);
    setShowingProblems(false);
    setFailure(undefined);
    onClose();
  };
  const submit = async () => {
    setShowingProblems(true);
    setFailure(undefined);
    if (Object.keys(problemsOf(draft)).length > 0) return;
    const { url, name, credential } = draft;
    setSaving(true);
    const result = await addMcpServer({
      url: url.trim(),
      name: name.trim(),
      ...(credential === "" ? {} : { credential }),
    });
    setSaving(false);
    if (result.kind === "failed") {
      const { message } = result;
      setFailure(message);
      return;
    }
    const { server, skippedTools } = result;
    close();
    onAdded(server, skippedTools);
  };
  const problems = isShowingProblems ? problemsOf(draft) : {};
  return { draft, setDraft, problems, isSaving, failure, close, submit };
}

function ServerFields(props: { draft: Draft; problems: Problems; onChange: (d: Draft) => void }) {
  const { draft, problems, onChange } = props;
  const { url, name, credential } = draft;
  const { url: urlProblem, name: nameProblem } = problems;
  return (
    <>
      <Field id="mcp-url" label="Server address" {...errorOf(urlProblem)}>
        <TextInput
          id="mcp-url"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://"
          maxLength={2000}
          invalid={urlProblem !== undefined}
          value={url}
          onChange={(event) => {
            onChange({ ...draft, url: event.target.value });
          }}
        />
      </Field>
      <Field id="mcp-name" label="Name" {...errorOf(nameProblem)}>
        <TextInput
          id="mcp-name"
          maxLength={80}
          invalid={nameProblem !== undefined}
          value={name}
          onChange={(event) => {
            onChange({ ...draft, name: event.target.value });
          }}
        />
      </Field>
      <Field
        id="mcp-credential"
        label="Access token"
        optional
        help="Sent as a bearer token. Stored encrypted and never shown again."
      >
        <TextInput
          id="mcp-credential"
          type="password"
          autoComplete="off"
          maxLength={4000}
          value={credential}
          onChange={(event) => {
            onChange({ ...draft, credential: event.target.value });
          }}
        />
      </Field>
    </>
  );
}

export function AddMcpServerDialog(props: {
  open: boolean;
  onClose: () => void;
  onAdded: OnAdded;
}) {
  const { open, onClose, onAdded } = props;
  const { draft, setDraft, problems, isSaving, failure, close, submit } = useAddServer(
    onClose,
    onAdded,
  );
  return (
    <Dialog
      open={open}
      onClose={close}
      isDismissible={!isSaving}
      title="Add MCP server"
      description="Sage lists the server's tools first. Every tool starts off until you review it."
      footer={
        <>
          <Button variant="secondary" disabled={isSaving} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="add-mcp-form" loading={isSaving}>
            Connect
          </Button>
        </>
      }
    >
      <form
        id="add-mcp-form"
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <ServerFields draft={draft} problems={problems} onChange={setDraft} />
        {failure === undefined ? null : (
          <p role="alert" className="text-sm text-danger-soft-fg">
            {failure}
          </p>
        )}
      </form>
    </Dialog>
  );
}
