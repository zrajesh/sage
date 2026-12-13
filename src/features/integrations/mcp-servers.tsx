"use client";
/**
 * MCP servers on the Integrations page (design 04 section 16; PRD MCP; ADR-060): an "Add MCP
 * server" card, then one card per server with its health and the review list of its tools.
 * Check again discovers the tools anew (changed tools switch off until reviewed); Remove asks first.
 * Public: McpServers.
 */
import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { McpServerSummary, ReviewMcpToolInput } from "@/contracts/mcp";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { AddMcpServerDialog } from "./add-mcp-server-dialog";
import {
  fetchMcpServers,
  refreshMcpServer,
  removeMcpServer,
  reviewMcpTool,
  type McpWrite,
} from "./mcp-api";
import { McpToolRow } from "./mcp-tool-row";

const PROBLEMS: Record<string, string> = {
  unreachable: "Sage could not reach it.",
  credential_refused: "It refused the access token.",
  invalid_answer: "Its answer was not a valid tool list.",
  credential_unreadable:
    "Sage can no longer read its saved access token. Remove it and add it again.",
};

function healthText(server: McpServerSummary): string {
  const { status, lastErrorCode } = server;
  if (status === "active") return "";
  return PROBLEMS[lastErrorCode ?? ""] ?? "It needs attention.";
}

/** Says how many offered tools Sage left out (malformed or over the limits), if any. */
export function withSkipped(done: string, skippedTools: number): string {
  if (skippedTools === 0) return done;
  const what = skippedTools === 1 ? "1 tool was" : `${String(skippedTools)} tools were`;
  return `${done}. ${what} left out: malformed or over the limits.`;
}

function reviewCount(server: McpServerSummary): number {
  return server.tools.filter(
    ({ reviewState }) => reviewState === "new" || reviewState === "changed",
  ).length;
}

type ServerActions = {
  /** Keys of the writes still running: a server id (Check again) or `id:tool` (a review). */
  busy: ReadonlySet<string>;
  onCheck: () => void;
  onRemove: () => void;
  onReview: (name: string, review: ReviewMcpToolInput) => void;
};

function ServerCard(props: { server: McpServerSummary } & ServerActions) {
  const { server, busy, onCheck, onRemove, onReview } = props;
  const { id, name, url, status, tools } = server;
  const toReview = reviewCount(server);
  return (
    <Card title={name} description={url}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {status === "active" ? (
            <Badge tone="success">Active</Badge>
          ) : (
            <Badge tone="warning">Needs attention</Badge>
          )}
          <span className="text-muted">{healthText(server)}</span>
          {toReview === 0 ? null : (
            <span className="text-muted">
              {toReview === 1 ? "1 tool to review" : `${String(toReview)} tools to review`}
            </span>
          )}
        </div>
        {tools.length === 0 ? (
          <p className="text-sm text-muted">This server offers no tools.</p>
        ) : (
          <ul aria-label={`Tools of ${name}`}>
            {tools.map((tool) => {
              const { name: toolName, fingerprint } = tool;
              return (
                <McpToolRow
                  // A new version (after Check again) starts from its own declared effect.
                  key={`${toolName}:${fingerprint}`}
                  tool={tool}
                  isBusy={busy.has(`${id}:${toolName}`)}
                  onReview={(input) => {
                    onReview(toolName, input);
                  }}
                />
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" loading={busy.has(id)} onClick={onCheck}>
            Check again
          </Button>
          <Button variant="destructive-ghost" size="sm" onClick={onRemove}>
            Remove
          </Button>
        </div>
      </div>
    </Card>
  );
}

function useServerActions(reload: () => Promise<void>) {
  const toast = useToast();
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const run = async (key: string, write: () => Promise<McpWrite>, done: string) => {
    setBusy((keys) => new Set(keys).add(key));
    const result = await write();
    setBusy((keys) => new Set([...keys].filter((running) => running !== key)));
    if (result.kind === "failed") {
      const { message } = result;
      toast({
        tone: "danger",
        title: message,
        action: { label: "Retry", run: () => void run(key, write, done) },
      });
    } else {
      const { skippedTools } = result;
      toast({ tone: "success", title: withSkipped(done, skippedTools) });
    }
    await reload();
  };
  const check = (id: string) => run(id, () => refreshMcpServer(id), "Tools checked");
  const review = (id: string, name: string, input: ReviewMcpToolInput) =>
    run(
      `${id}:${name}`,
      () => reviewMcpTool(id, name, input),
      input.decision === "off" ? "Tool turned off" : "Tool turned on",
    );
  const remove = async (id: string) => {
    const isRemoved = await removeMcpServer(id);
    toast(
      isRemoved
        ? { tone: "success", title: "Server removed" }
        : {
            tone: "danger",
            title: "Could not remove.",
            action: { label: "Retry", run: () => void remove(id) },
          },
    );
    await reload();
  };
  const added = (_server: McpServerSummary, skippedTools: number) => {
    toast({ tone: "success", title: withSkipped("Server added", skippedTools) });
    void reload();
  };
  return { busy, check, review, remove, added };
}

export function McpServers() {
  const load = useCallback(() => fetchMcpServers(), []);
  const { view, reload } = useLoad(load);
  const { busy, check, review, remove, added } = useServerActions(reload);
  const [isAdding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState<McpServerSummary | null>(null);
  const [isLeavingPending, setLeavingPending] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { id: leavingId, name: leavingName } = leaving ?? { id: null, name: "" };
  // Progress stays in the dialog until the server is removed; its card (the trigger) is gone
  // then, so focus moves to the section heading once the dialog has closed.
  const confirmRemove = async () => {
    if (leavingId === null) return;
    setLeavingPending(true);
    await remove(leavingId);
    flushSync(() => {
      setLeavingPending(false);
      setLeaving(null);
    });
    headingRef.current?.focus();
  };
  return (
    <section aria-labelledby="mcp-heading" className="flex flex-col gap-3">
      <h2 ref={headingRef} id="mcp-heading" tabIndex={-1} className="text-lg font-semibold">
        MCP servers
      </h2>
      <Card
        title="Add MCP server"
        description="Connect a remote tool server over HTTPS. Its tools start off, and you review each one before Sage can use it."
      >
        <div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setAdding(true);
            }}
          >
            Add MCP server
          </Button>
        </div>
      </Card>
      <LoadView view={view} what="MCP servers" onRetry={() => void reload()}>
        {({ servers }) => (
          <>
            {servers.map((server) => (
              <ServerCard
                key={server.id}
                server={server}
                busy={busy}
                onCheck={() => void check(server.id)}
                onRemove={() => {
                  setLeaving(server);
                }}
                onReview={(name, input) => void review(server.id, name, input)}
              />
            ))}
          </>
        )}
      </LoadView>
      <AddMcpServerDialog
        open={isAdding}
        onClose={() => {
          setAdding(false);
        }}
        onAdded={added}
      />
      <ConfirmDialog
        open={leaving !== null}
        onClose={() => {
          setLeaving(null);
        }}
        title={`Remove ${leavingName}?`}
        description="Sage deletes the stored access token and the review list. Its tools stop working at once."
        confirmLabel="Remove"
        destructive
        pending={isLeavingPending}
        onConfirm={() => void confirmRemove()}
      />
    </section>
  );
}
