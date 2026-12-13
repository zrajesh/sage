/**
 * Engineering module's surface (ENG, ADR-070). Responsibility: answer one engineering task about a
 * chosen repository: read the files it needs within the budget (only through the GitHub module, so
 * an unchosen repository answers not found), ask the model once, and return the checked answer.
 * Public: answerEngineeringTask(deps, input), type EngineeringDeps, type EngineeringOutcome,
 * type EngineeringTask, type EngineeringAnswer.
 * Provider failures of GitHub reads propagate as API errors (a revoked credential marks the
 * connection through `onRevoked`). A model answer in the wrong shape is asked for once more.
 */
import { readChosen, type GithubDeps } from "@/server/modules/github/service";
import type { ChatModel } from "@/server/platform/llm/chat-model";
import type { GithubApi } from "@/server/platform/github/types";
import { engineeringRequest, parseEngineeringAnswer, type EngineeringAnswer } from "./answer";
import { gatherContext, type EngineeringTask, type RepositoryReader } from "./context";

export type { EngineeringAnswer } from "./answer";
export type { EngineeringTask } from "./context";

export type EngineeringDeps = {
  github: GithubDeps;
  model: Pick<ChatModel, "generate">;
  lane: "interactive" | "background";
};

export type EngineeringOutcome =
  | { status: "ok"; answer: EngineeringAnswer }
  | { status: "waiting"; resetAt: Date }
  | { status: "failed"; code: "no_model" | "bad_model_output" };

const ATTEMPTS = 2;

function readerFor(api: GithubApi, { token, repository }: { token: string; repository: string }) {
  const reader: RepositoryReader = {
    listEntries: (path) => api.listEntries({ token, repository, path }),
    readFile: (path) => api.readFile({ token, repository, path }),
    listPullRequestFiles: (number) => api.listPullRequestFiles({ token, repository, number }),
    listOpenIssues: () => api.listIssues({ token, repository, state: "open" }),
  };
  return reader;
}

export async function answerEngineeringTask(
  deps: EngineeringDeps,
  { repository, task }: { repository: string; task: EngineeringTask },
): Promise<EngineeringOutcome> {
  const { github, model, lane } = deps;
  const context = await readChosen(github, repository, (token) =>
    gatherContext(readerFor(github.api, { token, repository }), task),
  );
  const request = engineeringRequest(task, context);
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const outcome = await model.generate(request, lane);
    const { status } = outcome;
    if (status === "quota_exhausted") {
      const { resetAt } = outcome;
      return { status: "waiting", resetAt };
    }
    if (status === "no_route") return { status: "failed", code: "no_model" };
    if (status === "failed") {
      const { lastError } = outcome;
      throw lastError;
    }
    const { result } = outcome;
    const answer = parseEngineeringAnswer(result.text, context, task.kind);
    if (answer !== undefined) return { status: "ok", answer };
  }
  return { status: "failed", code: "bad_model_output" };
}
