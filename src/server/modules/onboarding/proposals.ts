/**
 * Onboarding proposals (ONB-1, ONB-3). Responsibility: turn the interview answers into proposed
 * memories. Nothing is saved here; the owner confirms every item first. Public: answersToProposals.
 */
import type { OnboardingAnswers, Proposal } from "@/contracts/onboarding";

const SOURCE = "You";
const LENGTH_TEXT: Record<OnboardingAnswers["answerLength"], string> = {
  short: "prefers short answers",
  balanced: "prefers balanced answers, neither too short nor too long",
  detailed: "prefers detailed answers",
};

/** Strips line breaks so an answer cannot smuggle extra lines into a stored memory. */
function plain(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function answersToProposals(answers: OnboardingAnswers): Proposal[] {
  const { name, role, timeZone, workStart, workEnd, answerLength, tones, projects } = answers;
  const items: Proposal[] = [
    { content: `The owner's name is ${plain(name)}.`, memoryType: "profile", source: SOURCE },
  ];
  if (plain(role) !== "") {
    items.push({
      content: `The owner works as ${plain(role)}.`,
      memoryType: "profile",
      source: SOURCE,
    });
  }
  items.push(
    {
      content: `The owner's time zone is ${plain(timeZone)}; working hours are ${workStart} to ${workEnd}.`,
      memoryType: "profile",
      source: SOURCE,
    },
    {
      content: `The owner ${LENGTH_TEXT[answerLength]}.`,
      memoryType: "procedural",
      source: SOURCE,
    },
  );
  if (tones.length > 0) {
    items.push({
      content: `The owner likes a ${tones.join(", ").toLowerCase()} tone.`,
      memoryType: "procedural",
      source: SOURCE,
    });
  }
  for (const { name: projectName, goal, status } of projects) {
    const goalText = plain(goal) === "" ? "" : ` Goal: ${plain(goal)}.`;
    items.push({
      content: `Project "${plain(projectName)}" (${status.toLowerCase()}).${goalText}`,
      memoryType: "project",
      source: SOURCE,
      project: { name: plain(projectName), goal: plain(goal), status },
    });
  }
  return items;
}
