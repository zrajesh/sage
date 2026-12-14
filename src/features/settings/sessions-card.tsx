"use client";
/**
 * Settings Sessions and security (ACC-3; design 04 section 21): the owner's active sessions with the
 * current one marked, "Revoke" on each other session and "Sign out other sessions". A revoked session
 * fails on its next request. Passkeys are not built yet (see Blockers). Public: SessionsCard.
 */
import { useCallback, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import {
  revokedCountSchema,
  sessionListSchema,
  type SessionItem,
  type SessionList,
} from "@/contracts/sessions";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";

const BASE = "/api/v1/settings/sessions";
const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

async function fetchSessions(): Promise<LoadResult<SessionList>> {
  return await loadJson(BASE, sessionListSchema);
}

async function revoke(id: string): Promise<boolean> {
  const response = await apiFetch(`${BASE}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  }).catch(() => undefined);
  return response?.ok === true;
}

async function revokeOthers(): Promise<number | undefined> {
  const response = await apiFetch(`${BASE}/revoke-others`, { method: "POST" }).catch(
    () => undefined,
  );
  if (response?.ok !== true) return undefined;
  const { success, data } = revokedCountSchema.safeParse(await response.json().catch(() => null));
  return success ? data.revoked : undefined;
}

function SessionRow(props: { session: SessionItem; onRevoke: (id: string) => Promise<void> }) {
  const { session, onRevoke } = props;
  const { id, device, createdAt, lastSeenAt, isCurrent } = session;
  const [isBusy, setIsBusy] = useState(false);
  return (
    <li className="flex min-w-0 flex-col gap-2 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium break-words">
          {device}
          {isCurrent ? <Badge tone="accent">This device</Badge> : null}
        </p>
        <p className="text-sm text-muted">
          Last active <time dateTime={lastSeenAt}>{WHEN.format(new Date(lastSeenAt))}</time> ·
          Signed in <time dateTime={createdAt}>{WHEN.format(new Date(createdAt))}</time>
        </p>
      </div>
      {isCurrent ? null : (
        <Button
          size="sm"
          variant="ghost"
          className="self-start sm:self-center"
          loading={isBusy}
          aria-label={`Revoke ${device}, last active ${WHEN.format(new Date(lastSeenAt))}`}
          onClick={() => {
            setIsBusy(true);
            void onRevoke(id).finally(() => {
              setIsBusy(false);
            });
          }}
        >
          Revoke
        </Button>
      )}
    </li>
  );
}

export function SessionsCard() {
  const load = useCallback(() => fetchSessions(), []);
  const { view, reload } = useLoad(load);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const toast = useToast();
  const onRevoke = async (id: string) => {
    const isDone = await revoke(id);
    toast(
      isDone
        ? { tone: "success", title: "Session revoked" }
        : { tone: "danger", title: "Could not revoke. Showing the latest." },
    );
    await reload();
  };
  const signOutOthers = async () => {
    setIsSigningOut(true);
    const revoked = await revokeOthers();
    setIsSigningOut(false);
    toast(
      revoked === undefined
        ? { tone: "danger", title: "Could not sign out other sessions. Try again." }
        : {
            tone: "success",
            title:
              revoked === 1 ? "Signed out 1 session" : `Signed out ${String(revoked)} sessions`,
          },
    );
    await reload();
  };
  return (
    <Card
      title="Sessions and security"
      description="Where you are signed in. Revoking a session signs that device out."
    >
      <LoadView view={view} what="your sessions" onRetry={() => void reload()}>
        {({ items }) => (
          <div className="flex flex-col gap-4">
            <ul aria-label="Active sessions" className="flex flex-col">
              {items.map((session) => (
                <SessionRow key={session.id} session={session} onRevoke={onRevoke} />
              ))}
            </ul>
            <Button
              variant="secondary"
              className="self-start"
              loading={isSigningOut}
              disabled={items.every(({ isCurrent }) => isCurrent)}
              onClick={() => void signOutOthers()}
            >
              Sign out other sessions
            </Button>
          </div>
        )}
      </LoadView>
    </Card>
  );
}
