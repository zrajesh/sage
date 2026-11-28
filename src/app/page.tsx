/** Placeholder home route until the app shell (task 1.3) lands. */
import { Logo } from "@/components/logo";

export default function HomePage() {
  return (
    <main className="flex min-h-dvh items-center justify-center gap-3 text-accent">
      <Logo size={32} />
      <h1 className="text-2xl font-semibold text-text">Sage</h1>
    </main>
  );
}
