/**
 * Home sections whose data arrives with later work (ADR-037): Daily briefing (task 6.3) and
 * Suggestions (task 7.2). Until then each says plainly that there is nothing yet, and offers no
 * action that cannot work. Public: BriefingSection, SuggestionsSection.
 */
import { CardLink, HomeCard } from "./home-card";
import { CardEmpty } from "./sections";

export function BriefingSection() {
  return (
    <HomeCard id="briefing" title="Daily briefing" isWide>
      <CardEmpty>
        No briefing yet. Daily briefings with your schedule, due tasks, mail and repository activity
        are not set up in this version.
      </CardEmpty>
      <p className="mt-2 text-sm">
        <CardLink href="/tasks">See what is due in Tasks</CardLink>
      </p>
    </HomeCard>
  );
}

export function SuggestionsSection() {
  return (
    <HomeCard id="suggestions" title="Suggestions">
      <CardEmpty>
        No suggestions yet. Sage will suggest next steps here, with the evidence for each.
      </CardEmpty>
    </HomeCard>
  );
}
