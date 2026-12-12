"use client";
/**
 * Settings Data, deletion (ACC-6; design 04 section 21): a `destructive-ghost` Delete per data
 * category behind a confirmation, and the danger-zone card that deletes the account after a
 * recent sign-in and typing "delete my account" (ADR-098). Public: DeleteCategoriesCard,
 * DeleteAccountCard.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, TextInput } from "@/components/ui/field";
import { Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { DATA_CATEGORIES, DELETE_ACCOUNT_PHRASE, type DataCategory } from "@/contracts/data";
import { signOut } from "@/features/shell/sign-out";
import { ReauthNotice } from "./data-card";
import { deleteDataCategory, deleteWholeAccount } from "./data-api";

type Category = (typeof DATA_CATEGORIES)[number];

function CategoryRow(props: { category: Category; onDelete: (category: Category) => void }) {
  const { category, onDelete } = props;
  const { label, description } = category;
  return (
    <li className="flex min-w-0 flex-col gap-2 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-sm break-words text-muted">{description}</p>
      </div>
      <Button
        size="sm"
        variant="destructive-ghost"
        className="self-start sm:self-center"
        aria-label={`Delete all ${label.toLowerCase()}`}
        onClick={() => {
          onDelete(category);
        }}
      >
        Delete
      </Button>
    </li>
  );
}

export function DeleteCategoriesCard() {
  const [pending, setPending] = useState<Category | undefined>(undefined);
  const [isDeleting, setIsDeleting] = useState(false);
  const [needsReauth, setNeedsReauth] = useState(false);
  const toast = useToast();
  const { label: pendingLabel = "", description: pendingDescription = "" } = pending ?? {};
  const confirm = async (value: DataCategory, label: string) => {
    setIsDeleting(true);
    const outcome = await deleteDataCategory(value);
    setIsDeleting(false);
    setPending(undefined);
    setNeedsReauth(outcome.kind === "reauth");
    if (outcome.kind === "deleted") {
      toast({ tone: "success", title: `${label} deleted` });
    } else if (outcome.kind === "failed") {
      toast({ tone: "danger", title: `Could not delete ${label.toLowerCase()}. Try again.` });
    }
  };
  return (
    <Card
      title="Delete a category"
      description="Permanently deletes every record of one kind. Deleted data no longer appears in search or answers. This cannot be undone."
    >
      {needsReauth ? <ReauthNotice action="delete data" /> : null}
      <ul aria-label="Data categories" className="flex flex-col">
        {DATA_CATEGORIES.map((category) => (
          <CategoryRow key={category.value} category={category} onDelete={setPending} />
        ))}
      </ul>
      <ConfirmDialog
        open={pending !== undefined}
        title={`Delete all ${pendingLabel.toLowerCase()}?`}
        description={`${pendingDescription} They are deleted permanently and cannot be recovered.`}
        confirmLabel={`Delete ${pendingLabel.toLowerCase()}`}
        pending={isDeleting}
        onClose={() => {
          setPending(undefined);
        }}
        onConfirm={() => {
          if (pending !== undefined) void confirm(pending.value, pendingLabel);
        }}
      />
    </Card>
  );
}

export function DeleteAccountCard() {
  const [typed, setTyped] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [needsReauth, setNeedsReauth] = useState(false);
  const toast = useToast();
  const isConfirmed = typed.trim().toLowerCase() === DELETE_ACCOUNT_PHRASE;
  const remove = async () => {
    setIsDeleting(true);
    const outcome = await deleteWholeAccount();
    if (outcome === "deleted") {
      await signOut();
      return;
    }
    setIsDeleting(false);
    setNeedsReauth(outcome === "reauth");
    if (outcome === "failed") toast({ tone: "danger", title: "Could not delete the account." });
  };
  return (
    <section
      aria-labelledby="delete-account-title"
      className="rounded-md border border-danger p-4 sm:p-5"
    >
      <h2 id="delete-account-title" className="text-base font-semibold text-danger">
        Delete account
      </h2>
      <p className="text-sm break-words text-muted">
        Permanently deletes your account and everything in it: conversations, memories, documents,
        projects, tasks, automations, reports, activity and connected accounts. Export your data
        first if you want a copy. This cannot be undone.
      </p>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (isConfirmed && !isDeleting) void remove();
        }}
      >
        {needsReauth ? <ReauthNotice action="delete your account" /> : null}
        <Field id="delete-account-confirm" label={`Type "${DELETE_ACCOUNT_PHRASE}" to confirm`}>
          <TextInput
            id="delete-account-confirm"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
        </Field>
        <Button
          type="submit"
          variant="destructive"
          className="self-start"
          disabled={!isConfirmed}
          loading={isDeleting}
        >
          Delete account
        </Button>
      </form>
    </section>
  );
}
