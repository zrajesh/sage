"use client";
/**
 * MCP servers on the Integrations page (design 04 section 16; PRD MCP; ADR-060): an "Add MCP
 * server" card, then one card per server with its health and the review list of its tools.
 * Check again discovers the tools anew (changed tools switch off until reviewed); Remove asks first.
 * Public: McpServers.
 */
import { useCallback, useState } from "react";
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
};

function healthText(server: McpServerSummary): string {
  const { status, lastErrorCode } = server;
  if (status === "active") return "";
  return PROBLEMS[lastErrorCode ?? ""] ?? "It needs attention.";
}

function reviewCount(server: McpServerSummary): number {
  return server.tools.filter(
    ({ reviewState }) => reviewState === "new" || reviewState === "changed",
  ).length;
}

type ServerActions = {
  busy: string | null;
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
            {tools.map((tool) => (
              <McpToolRow
                key={tool.name}
                tool={tool}
                isBusy={busy === `${id}:${tool.name}`}
                onReview={(input) => {
                  onReview(tool.name, input);
                }}
              />
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" loading={busy === id} onClick={onCheck}>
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
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, write: () => Promise<McpWrite>, done: string) => {
    setBusy(key);
    const result = await write();
    setBusy(null);
    if (result.kind === "failed") {
      const { message } = result;
      toast({ tone: "danger", title: message });
    } else {
      toast({ tone: "success", title: done });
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
        : { tone: "danger", title: "Could not remove. Try again." },
    );
    await reload();
  };
  return { busy, check, review, remove };
}

export function McpServers() {
  const load = useCallback(() => fetchMcpServers(), []);
  const { view, reload } = useLoad(load);
  const { busy, check, review, remove } = useServerActions(reload);
  const [isAdding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState<McpServerSummary | null>(null);
  const { id: leavingId, name: leavingName } = leaving ?? { id: null, name: "" };
  return (
    <section aria-labelledby="mcp-heading" className="flex flex-col gap-3">
      <h2 id="mcp-heading" className="text-lg font-semibold">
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
        onAdded={() => void reload()}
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
        onConfirm={() => {
          if (leavingId !== null) void remove(leavingId);
          setLeaving(null);
        }}
      />
    </section>
  );
}
