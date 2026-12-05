"use client";
/**
 * One tool of an MCP server in the review list (design 04 section 16; ADR-060). The name,
 * description and schema come from the server and are untrusted: they are shown as plain text for
 * review only. New and changed tools are off until the owner turns on the exact version shown,
 * choosing whether it only reads or acts outside Sage (acting asks every time).
 * Public: McpToolRow.
 */
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import type { MCP_TOOL_EFFECTS, McpToolSummary, ReviewMcpToolInput } from "@/contracts/mcp";

type Effect = (typeof MCP_TOOL_EFFECTS)[number];

const EFFECT_OPTIONS = [
  { value: "act", label: "Acts outside Sage" },
  { value: "none", label: "Reads only" },
] as const satisfies readonly { value: Effect; label: string }[];

const EFFECT_LABELS: Record<Effect, string> = {
  act: "Acts outside Sage: asks every time",
  none: "Reads only: still asks first",
};

function stateBadge(tool: McpToolSummary) {
  const { reviewState, isEnabled } = tool;
  switch (reviewState) {
    case "changed":
      return <Badge tone="warning">Changed — review needed</Badge>;
    case "removed":
      return <Badge tone="neutral">No longer offered</Badge>;
    case "new":
      return <Badge tone="info">New — review needed</Badge>;
    case "approved":
      return isEnabled ? <Badge tone="success">On</Badge> : <Badge tone="neutral">Off</Badge>;
    default: {
      const unexpected: never = reviewState;
      return unexpected;
    }
  }
}

function schemaText(inputSchema: unknown): string {
  return JSON.stringify(inputSchema ?? {}, null, 2);
}

function ToolControls(props: {
  tool: McpToolSummary;
  isBusy: boolean;
  onReview: (review: ReviewMcpToolInput) => void;
}) {
  const { tool, isBusy, onReview } = props;
  const { name, fingerprint, reviewState, isEnabled, effect } = tool;
  const [chosen, setChosen] = useState<Effect>(effect);
  if (reviewState === "removed") return null;
  if (isEnabled) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">{EFFECT_LABELS[effect]}</span>
        <Button
          size="sm"
          loading={isBusy}
          onClick={() => {
            onReview({ decision: "off" });
          }}
        >
          Turn off
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedControl
        label={`What ${name} does`}
        options={EFFECT_OPTIONS}
        value={chosen}
        onChange={setChosen}
      />
      <Button
        variant="primary"
        size="sm"
        loading={isBusy}
        onClick={() => {
          onReview({ decision: "approve", fingerprint, effect: chosen });
        }}
      >
        Turn on
      </Button>
    </div>
  );
}

export function McpToolRow(props: {
  tool: McpToolSummary;
  isBusy: boolean;
  onReview: (review: ReviewMcpToolInput) => void;
}) {
  const { tool } = props;
  const { name, description, inputSchema, reviewState } = tool;
  return (
    <li className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-medium break-all">{name}</span>
        {stateBadge(tool)}
      </div>
      {description === "" ? null : (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted">From external content</p>
          <blockquote className="border-l-2 border-border pl-3 text-sm break-words whitespace-pre-wrap text-muted">
            {description}
          </blockquote>
        </div>
      )}
      <details className="text-sm" open={reviewState === "changed"}>
        <summary className="min-h-[44px] cursor-pointer content-center text-muted hover:text-text sm:min-h-0">
          Input it accepts
        </summary>
        <pre className="mt-2 max-h-64 overflow-auto rounded-sm bg-surface-2 p-3 font-mono text-xs">
          {schemaText(inputSchema)}
        </pre>
      </details>
      <ToolControls {...props} />
    </li>
  );
}
