"use client";
/**
 * Activity line (design 03 section 3, design 01 section 6, ADR-184). Responsibility: while runs
 * are working, a 2 px accent sweep along the top bar's lower edge (static with reduced motion)
 * and a button beside it naming how many. On wide screens the button opens a popover of running
 * work (read when it opens: each unfinished run's name, status and time, linking to its detail);
 * phones have no room for a popover, so there it leads to Activity. Public: ActivityLine.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusPill } from "@/components/ui/badge";
import { Popover } from "@/components/ui/popover";
import { runPageSchema } from "@/contracts/activity";
import { runTitle } from "@/features/activity/run-format";
import { runPill } from "@/features/activity/run-status";
import { ElapsedTime } from "./elapsed";
import { Icon } from "./icon";
import { loadJson, type LoadResult } from "./load-result";

const TRIGGER =
  "focus-ring inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent tabular-nums hover:bg-surface-2 coarse:h-tap coarse:min-w-tap justify-center";

const LINK =
  "focus-ring rounded-sm text-accent underline-offset-2 hover:underline coarse:inline-flex coarse:min-h-tap coarse:items-center";

function nameOf(count: number): string {
  return `Running work, ${String(count)} working`;
}

function Sweep() {
  return (
    <span
      aria-hidden="true"
      data-testid="activity-line"
      className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 overflow-hidden"
    >
      <span className="block h-full w-2/5 animate-activity-sweep bg-linear-to-r from-transparent via-accent to-transparent motion-reduce:w-full motion-reduce:animate-none motion-reduce:bg-accent" />
    </span>
  );
}

type RunPage = ReturnType<typeof runPageSchema.parse>;

/** Unfinished runs, newest first: the same read as Home's Running work card. */
const RUNNING_PATH = "/api/v1/activity?filter=running&limit=5";

function RunningList({ onDone }: { onDone: () => void }) {
  const [state, setState] = useState<LoadResult<RunPage> | null>(null);
  useEffect(() => {
    let isCurrent = true;
    void loadJson(RUNNING_PATH, runPageSchema).then((result) => {
      if (isCurrent) setState(result);
    });
    return () => {
      isCurrent = false;
    };
  }, []);
  if (state === null) return <p className="text-sm text-muted">Loading…</p>;
  if (state.kind === "failed") {
    return <p className="text-sm text-muted">Running work could not be loaded.</p>;
  }
  const {
    value: { items },
  } = state;
  if (items.length === 0) return <p className="text-sm text-muted">Nothing is running now.</p>;
  return (
    <ul aria-label="Running work" className="flex max-h-[min(20rem,60vh)] flex-col overflow-y-auto">
      {items.map((run) => {
        const { id, status, createdAt } = run;
        return (
          <li
            key={id}
            className="flex min-w-0 items-center justify-between gap-2 border-b border-border py-2 last:border-b-0"
          >
            <div className="min-w-0">
              <Link href={`/activity/runs/${id}`} onClick={onDone} className={`text-sm ${LINK}`}>
                {runTitle(run)}
              </Link>
              <p className="text-xs text-muted">
                Running for <ElapsedTime since={createdAt} />
              </p>
            </div>
            <span className="shrink-0 whitespace-nowrap">
              <StatusPill status={runPill(status)} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Count({ count }: { count: number }) {
  return (
    <>
      <Icon name="activity" size={16} />
      <span aria-hidden="true">{count}</span>
    </>
  );
}

export function ActivityLine(props: { count: number; isWide: boolean }) {
  const { count, isWide } = props;
  const name = nameOf(count);
  return (
    <>
      {isWide ? (
        <Popover
          title="Running work"
          align="end"
          triggerLabel={name}
          trigger={<Count count={count} />}
          triggerClassName={TRIGGER}
        >
          {(close) => (
            <div className="flex flex-col gap-2 p-2">
              <p className="text-sm font-medium">Running work</p>
              <RunningList onDone={close} />
              <Link href="/activity" onClick={close} className={`self-start text-sm ${LINK}`}>
                Open activity
              </Link>
            </div>
          )}
        </Popover>
      ) : (
        <Link href="/activity" aria-label={name} className={TRIGGER}>
          <Count count={count} />
        </Link>
      )}
      <Sweep />
    </>
  );
}
