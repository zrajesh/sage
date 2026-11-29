/** Onboarding route (design 04, section 2): signed in, outside the app shell. */
import { OnboardingScreen } from "@/features/onboarding/onboarding-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up Sage" };

export default async function OnboardingPage() {
  await requirePageSession();
  return <OnboardingScreen />;
}
