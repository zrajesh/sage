"use client";
/**
 * Settings Data (ACC-5; design 04 section 21): "Export data" downloads every record Sage holds
 * for the owner as a ZIP archive. Export needs a recent sign-in; when it is older, the card says
 * so and offers "Sign in again", which comes back here (ADR-097). "Download backup" saves the newest
 * daily backup, sealed with the backup key (ADR-151). Public: DataCard, BackupCard.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/surface";
import { useToast, type ToastInput } from "@/components/ui/toast";
import { REAUTH_URL } from "@/contracts/reauth";
import { downloadBackup, exportData, type BackupOutcome } from "./data-api";

export function ReauthNotice(props: { action: string }) {
  const { action } = props;
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-md border border-border bg-surface-2 p-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm">For your security, sign in again before you {action}.</p>
      <Button
        size="sm"
        variant="secondary"
        className="self-start sm:self-center"
        onClick={() => {
          window.location.assign(REAUTH_URL);
        }}
      >
        Sign in again
      </Button>
    </div>
  );
}

export function DataCard() {
  const [isExporting, setIsExporting] = useState(false);
  const [needsReauth, setNeedsReauth] = useState(false);
  const toast = useToast();
  const start = async () => {
    setIsExporting(true);
    const outcome = await exportData();
    setIsExporting(false);
    setNeedsReauth(outcome === "reauth");
    if (outcome === "downloaded") {
      toast({ tone: "success", title: "Export downloaded" });
    } else if (outcome === "failed") {
      toast({ tone: "danger", title: "Could not export. Try again." });
    }
  };
  return (
    <Card
      title="Export data"
      description="Download everything Sage holds about you as a ZIP archive: one JSON file per kind of record, plus the original files you uploaded. Access tokens for connected accounts are left out."
      actions={
        <Button
          className="shrink-0 whitespace-nowrap"
          loading={isExporting}
          onClick={() => void start()}
        >
          Export data
        </Button>
      }
    >
      {needsReauth ? <ReauthNotice action="export your data" /> : undefined}
    </Card>
  );
}

const BACKUP_TOASTS: Record<Exclude<BackupOutcome, "reauth">, ToastInput> = {
  downloaded: { tone: "success", title: "Backup downloaded" },
  missing: { tone: "neutral", title: "No backup yet. Sage takes one every day." },
  failed: { tone: "danger", title: "Could not download the backup. Try again." },
};

export function BackupCard() {
  const [isDownloading, setIsDownloading] = useState(false);
  const [needsReauth, setNeedsReauth] = useState(false);
  const toast = useToast();
  const start = async () => {
    setIsDownloading(true);
    const outcome = await downloadBackup();
    setIsDownloading(false);
    setNeedsReauth(outcome === "reauth");
    if (outcome !== "reauth") toast(BACKUP_TOASTS[outcome]);
  };
  return (
    <Card
      title="Backups"
      description="Sage takes an encrypted backup of the whole database every day and keeps the last 7 days and 4 weeks. Keep a copy outside the hosting account too: the file opens only with your backup key, and the backup runbook explains how to restore it."
      actions={
        <Button
          variant="secondary"
          className="shrink-0 whitespace-nowrap"
          loading={isDownloading}
          onClick={() => void start()}
        >
          Download backup
        </Button>
      }
    >
      {needsReauth ? <ReauthNotice action="download a backup" /> : undefined}
    </Card>
  );
}
