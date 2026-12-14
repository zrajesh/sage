"use client";
/**
 * GitHub repositories and recent events (PRD GH-1, GH-3, GH-4; ADR-057), shown while GitHub is
 * connected. Sage reads only the repositories chosen here; Write lets it propose issues, branches
 * and pull requests, each still approved. A readable repository opens "Ask about code" on itself
 * (ENG). Event titles come from GitHub and are shown as text only. Long lists show a page at a
 * time with a find field (ADR-127).
 * Public: GithubRepositories.
 */
import { useCallback, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import { Field, TextInput } from "@/components/ui/field";
import { Card, EmptyState } from "@/components/ui/surface";
import type { GithubEventKind, RepositoryAccessChoice, RepositoryChoice } from "@/contracts/github";
import { LoadView } from "@/features/shell/load-view";
import { useOverlays } from "@/features/shell/overlay-context";
import { useLoad } from "@/features/shell/use-load";
import { fetchGithubEvents, fetchRepositories, saveRepositoryAccess } from "./api";
import { REPOSITORY_PAGE, repositoryWindow } from "./repository-window";
import { useRowSaves, useSaveFailureToast } from "./use-row-saves";

const ACCESS_OPTIONS = [
  { value: "none", label: "Off" },
  { value: "read", label: "Read" },
  { value: "write", label: "Write" },
] as const satisfies readonly { value: RepositoryAccessChoice; label: string }[];

const EVENT_LABELS: Record<GithubEventKind, string> = {
  pull_request_opened: "Pull request opened",
  issue_opened: "Issue opened",
  check_failed: "Check failed",
};

function RepositoryRow(props: {
  repository: RepositoryChoice;
  pendingAccess: RepositoryAccessChoice | undefined;
  onChange: (access: RepositoryAccessChoice) => void;
  onAsk: () => void;
}) {
  const { repository, pendingAccess, onChange, onAsk } = props;
  const { fullName, description, isPrivate, access } = repository;
  // Offered once the choice is saved: Sage can read only a chosen repository.
  const isReadable = access !== "none" && pendingAccess === undefined;
  return (
    <li className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium break-all">{fullName}</span>
          {isPrivate ? <Badge tone="neutral">Private</Badge> : null}
        </div>
        {description === "" ? null : (
          <p className="text-sm break-words text-muted">
            <span className="text-xs">From external content: </span>
            {description}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {isReadable ? (
          <Button size="sm" onClick={onAsk} aria-label={`Ask about code in ${fullName}`}>
            Ask about code
          </Button>
        ) : null}
        <SegmentedControl
          label={`Access to ${fullName}`}
          options={ACCESS_OPTIONS}
          value={pendingAccess ?? access}
          onChange={onChange}
          activation="manual"
        />
        <span role="status" className="text-xs text-muted">
          {pendingAccess === undefined ? "" : "Saving…"}
        </span>
      </div>
    </li>
  );
}

function RepositoryList(props: {
  repositories: RepositoryChoice[];
  pending: ReadonlyMap<string, RepositoryAccessChoice>;
  onChange: (fullName: string, access: RepositoryAccessChoice) => void;
  onAsk: (fullName: string) => () => void;
}) {
  const { repositories, pending, onChange, onAsk } = props;
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(REPOSITORY_PAGE);
  const { shown, matches, hidden } = repositoryWindow(repositories, query, limit);
  return (
    <div className="flex flex-col gap-3">
      {repositories.length > REPOSITORY_PAGE ? (
        <Field id="repository-find" label="Find a repository">
          <TextInput
            id="repository-find"
            type="search"
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(REPOSITORY_PAGE);
            }}
          />
        </Field>
      ) : null}
      {matches === 0 ? (
        <p className="text-sm text-muted">No repository name contains “{query.trim()}”.</p>
      ) : (
        <ul aria-label="Repositories">
          {shown.map((repository) => (
            <RepositoryRow
              key={repository.fullName}
              repository={repository}
              pendingAccess={pending.get(repository.fullName)}
              onChange={(access) => {
                onChange(repository.fullName, access);
              }}
              onAsk={onAsk(repository.fullName)}
            />
          ))}
        </ul>
      )}
      {hidden > 0 ? (
        <Button
          size="sm"
          className="self-start"
          onClick={() => {
            setLimit((current) => current + REPOSITORY_PAGE);
          }}
        >
          Show {Math.min(hidden, REPOSITORY_PAGE)} more of {hidden}
        </Button>
      ) : null}
    </div>
  );
}

function RecentEvents() {
  const load = useCallback(() => fetchGithubEvents(), []);
  const { view, reload } = useLoad(load);
  return (
    <LoadView view={view} what="GitHub activity" onRetry={() => void reload()}>
      {({ events }) =>
        events.length === 0 ? (
          <p className="text-sm text-muted">
            No events yet. New pull requests, new issues and failed checks in chosen repositories
            appear here.
          </p>
        ) : (
          <>
            <p className="text-xs text-muted">From external content</p>
            <ul className="flex flex-col gap-2 text-sm" aria-label="Recent GitHub events">
              {events.slice(0, 5).map(({ id, kind, repository, number, title }) => (
                <li key={id} className="flex flex-wrap items-center gap-2">
                  <Badge tone={kind === "check_failed" ? "warning" : "info"}>
                    {EVENT_LABELS[kind]}
                  </Badge>
                  <span className="text-muted">
                    {repository}
                    {number === null ? "" : ` #${String(number)}`}
                  </span>
                  <span className="break-words">{title}</span>
                </li>
              ))}
            </ul>
          </>
        )
      }
    </LoadView>
  );
}

export function GithubRepositories() {
  const load = useCallback(() => fetchRepositories(), []);
  const { view, reload } = useLoad(load);
  const onFailure = useSaveFailureToast();
  const { pending, change } = useRowSaves({ save: saveRepositoryAccess, reload, onFailure });
  const { askAboutCode } = useOverlays();
  return (
    <Card
      title="GitHub repositories"
      description="Sage reads only the repositories you choose. Write lets it propose issues, branches and pull requests; each still needs your approval."
    >
      <div className="flex flex-col gap-4">
        <LoadView view={view} what="repositories" onRetry={() => void reload()}>
          {({ repositories }) =>
            repositories.length === 0 ? (
              <EmptyState
                level={3}
                title="No repositories"
                description="This GitHub account has no repositories Sage can see."
              />
            ) : (
              <RepositoryList
                repositories={repositories}
                pending={pending}
                onChange={change}
                onAsk={askAboutCode}
              />
            )
          }
        </LoadView>
        <section aria-labelledby="github-events-heading" className="flex flex-col gap-2">
          <h3 id="github-events-heading" className="text-sm font-semibold">
            Recent activity
          </h3>
          <RecentEvents />
        </section>
      </div>
    </Card>
  );
}
