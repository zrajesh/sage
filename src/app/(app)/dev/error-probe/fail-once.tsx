"use client";
/**
 * Test-only (see page): "Fail now" makes the next render throw, so the error boundary shows.
 * Try again mounts this part afresh, which then renders normally.
 */
import { useState } from "react";

export function FailOnce() {
  const [isFailing, setFailing] = useState(false);
  if (isFailing) throw new Error("Probe failure with private detail");
  return (
    <div className="flex flex-col gap-2">
      <p>Probe ready</p>
      <button
        type="button"
        onClick={() => {
          setFailing(true);
        }}
      >
        Fail now
      </button>
    </div>
  );
}
