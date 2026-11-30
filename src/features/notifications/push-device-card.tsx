"use client";
/**
 * "Get notified on this device" (design 04 section 20): an inline card with `primary sm` "Turn on".
 * The browser's permission prompt appears only after that click, never on page load. When push is
 * on for this device the card says so and offers "Turn off". Public: PushDeviceCard.
 */
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { usePushDevice, type PushDeviceState } from "./use-push-device";

const TEXT: Record<Exclude<PushDeviceState, "checking">, string> = {
  off: "Push sends the short title of each notification your rules allow to this device.",
  on: "This device gets push notifications.",
  blocked:
    "Notifications are blocked for Sage in this browser. Allow them in the browser's site settings, then come back.",
  unsupported:
    "This browser can't get push notifications here. On iPhone and iPad, add Sage to your Home Screen first, then open it from there.",
};

export function PushDeviceCard({
  publicKey,
  onChanged,
}: {
  publicKey: string;
  onChanged: () => void;
}) {
  const { state, isBusy, turnOn, turnOff } = usePushDevice({ publicKey, onChanged });
  const toast = useToast();
  if (state === "checking") return null;
  const failed = (title: string) => (isDone: boolean) => {
    if (!isDone) toast({ tone: "danger", title });
  };
  const action =
    state === "off" ? (
      <Button
        variant="primary"
        size="sm"
        loading={isBusy}
        onClick={() => void turnOn().then(failed("Could not turn on push. Try again."))}
      >
        Turn on
      </Button>
    ) : state === "on" ? (
      <Button
        size="sm"
        loading={isBusy}
        onClick={() => void turnOff().then(failed("Could not turn off push. Try again."))}
      >
        Turn off
      </Button>
    ) : undefined;
  return (
    <Card title="Get notified on this device" actions={action}>
      <p className="text-sm text-muted">{TEXT[state]}</p>
    </Card>
  );
}
