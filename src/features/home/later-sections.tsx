/**
 * Home sections whose data arrives with later work (ADR-037): Suggestions (task 7.2). Until then
 * it says plainly that there is nothing yet, and offers no action that cannot work.
 * Public: SuggestionsSection.
 */
import { HomeCard } from "./home-card";
import { CardEmpty } from "./sections";

export function SuggestionsSection() {
  return (
    <HomeCard id="suggestions" title="Suggestions">
      <CardEmpty>
        No suggestions yet. Sage will suggest next steps here, with the evidence for each.
      </CardEmpty>
    </HomeCard>
  );
}
