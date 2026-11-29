/** Home route. The dashboard content arrives with task 3.5; the shell is real. */
import { EmptyState } from "@/components/ui/surface";

export const metadata = { title: "Home" };

export default function HomePage() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Home</h1>
      <EmptyState
        title="Nothing here yet"
        description="Your day will appear here once Sage has work to show."
      />
    </>
  );
}
