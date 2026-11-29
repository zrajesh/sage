/** Home route. The dashboard content arrives with task 3.5; the shell is real. */
import Link from "next/link";
import { EmptyState } from "@/components/ui/surface";

export const metadata = { title: "Home" };

export default function HomePage() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Home</h1>
      <EmptyState
        title="Nothing here yet"
        description="Your day will appear here once Sage has work to show."
        action={
          <Link
            href="/onboarding"
            className="mt-2 inline-flex min-h-[44px] items-center rounded-md border border-border-strong px-3 text-sm font-medium hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-8"
          >
            Set up Sage
          </Link>
        }
      />
    </>
  );
}
