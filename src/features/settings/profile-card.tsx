"use client";
/**
 * Settings Profile section (ACC-4; design 04 section 21): name, role, time zone, working hours and
 * answer style. Text fields save when left, choices save at once; each field shows its own "Saved"
 * (design 05, fades after 2 s) or the reason it was not saved. Public: ProfileCard.
 */
import * as z from "zod/mini";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { SegmentedControl } from "@/components/ui/controls";
import { Field, Select, TextInput } from "@/components/ui/field";
import { Card } from "@/components/ui/surface";
import { ANSWER_LENGTHS, TONES } from "@/contracts/onboarding";
import {
  ownerProfileSchema,
  type OwnerProfile,
  type UpdateOwnerProfileBody,
} from "@/contracts/profile";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { fetchOwnerProfile, saveOwnerProfile, type SaveOutcome } from "./profile-api";
import { ProfileSkeleton } from "./profile-skeleton";

type FieldKey = keyof OwnerProfile;
type Status = { kind: "saving" | "saved" } | { kind: "error"; message: string };
/** Saves one field; `revert` undoes an optimistic change when the save does not go through. */
type Save = (key: FieldKey, body: UpdateOwnerProfileBody, revert?: () => void) => void;

const SAVED_MS = 2000;
const LENGTH_OPTIONS = ANSWER_LENGTHS.map((value) => ({
  value,
  label: value.charAt(0).toUpperCase() + value.slice(1),
}));

function timeZones(current: string): { value: string; label: string }[] {
  const zones = Intl.supportedValuesOf("timeZone");
  const all = zones.includes(current) ? zones : [current, ...zones];
  return all.map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") }));
}

function messageOf({ message }: { message: string }): string {
  return message;
}

/** One status per field; "Saved" clears itself after two seconds. */
function useFieldSaves(onSaved: (profile: OwnerProfile) => void) {
  const [statuses, setStatuses] = useState<Partial<Record<FieldKey, Status>>>({});
  const timers = useRef(new Map<FieldKey, number>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
    };
  }, []);
  const set = useCallback((key: FieldKey, status: Status | undefined) => {
    setStatuses((current) => ({ ...current, [key]: status }));
  }, []);
  const settle = useCallback(
    (key: FieldKey, outcome: SaveOutcome, revert: (() => void) | undefined) => {
      if (outcome.kind !== "saved") {
        revert?.();
        const message =
          outcome.kind === "invalid" ? messageOf(outcome) : "Could not save. Try again.";
        set(key, { kind: "error", message });
        return;
      }
      const { profile } = outcome;
      onSaved(profile);
      set(key, { kind: "saved" });
      const timer = window.setTimeout(() => {
        set(key, undefined);
      }, SAVED_MS);
      timers.current.set(key, timer);
    },
    [onSaved, set],
  );
  const save: Save = useCallback(
    (key, body, revert) => {
      window.clearTimeout(timers.current.get(key));
      const { success: isValid, error } = z.partial(ownerProfileSchema).safeParse(body);
      if (!isValid) {
        revert?.();
        set(key, { kind: "error", message: error.issues[0]?.message ?? "Not saved." });
        return;
      }
      set(key, { kind: "saving" });
      void saveOwnerProfile(body).then((outcome) => {
        settle(key, outcome, revert);
      });
    },
    [set, settle],
  );
  return { statuses, save };
}

const NOTE_TEXT = { saving: "Saving…", saved: "✓ Saved", error: "" } as const;

function SaveNote({ status }: { status: Status | undefined }) {
  const text = status === undefined ? "" : NOTE_TEXT[status.kind];
  return (
    <span role="status" className="min-h-5 text-xs text-muted">
      {text}
    </span>
  );
}

function errorOf(status: Status | undefined): string | undefined {
  if (status === undefined) return undefined;
  const { kind } = status;
  return kind === "error" ? status.message : undefined;
}

/** The reason a choice was not saved, for controls without a Field around them. */
function FieldError({ status }: { status: Status | undefined }) {
  const message = errorOf(status);
  return message === undefined ? null : (
    <p role="alert" className="text-sm text-danger-soft-fg">
      {message}
    </p>
  );
}

type Row = { field: FieldKey; label: string; status: Status | undefined; children: ReactNode };

function ProfileField({ field, label, status, children }: Row) {
  const error = errorOf(status);
  return (
    <div className="flex flex-col gap-0.5">
      <Field id={`profile-${field}`} label={label} {...(error === undefined ? {} : { error })}>
        {children}
      </Field>
      <SaveNote status={status} />
    </div>
  );
}

function TextRow(props: {
  field: "displayName" | "role";
  label: string;
  value: string;
  status: Status | undefined;
  save: Save;
}) {
  const { field, label, value, status, save } = props;
  return (
    <ProfileField field={field} label={label} status={status}>
      <TextInput
        id={`profile-${field}`}
        maxLength={120}
        defaultValue={value}
        invalid={errorOf(status) !== undefined}
        {...(field === "displayName" ? { autoComplete: "name" } : {})}
        onBlur={({ target }) => {
          if (target.value.trim() !== value) save(field, { [field]: target.value.trim() });
        }}
      />
    </ProfileField>
  );
}

function TimeRow(props: {
  field: "workStart" | "workEnd";
  label: string;
  value: string;
  status: Status | undefined;
  save: Save;
}) {
  const { field, label, value, status, save } = props;
  return (
    <ProfileField field={field} label={label} status={status}>
      <TextInput
        id={`profile-${field}`}
        type="time"
        defaultValue={value}
        invalid={errorOf(status) !== undefined}
        onBlur={({ target }) => {
          if (target.value !== value) save(field, { [field]: target.value });
        }}
      />
    </ProfileField>
  );
}

function ToneChips(props: {
  tones: OwnerProfile["tones"];
  status: Status | undefined;
  save: Save;
}) {
  const { tones, status, save } = props;
  return (
    <div className="flex flex-col gap-1">
      <span id="profile-tones-label" className="text-sm font-medium">
        Tone
      </span>
      <div role="group" aria-labelledby="profile-tones-label" className="flex flex-wrap gap-2">
        {TONES.map((tone) => {
          const isSelected = tones.includes(tone);
          return (
            <button
              key={tone}
              type="button"
              aria-pressed={isSelected}
              onClick={() => {
                save("tones", {
                  tones: isSelected ? tones.filter((item) => item !== tone) : [...tones, tone],
                });
              }}
              className={`min-h-8 coarse:min-h-tap rounded-full border px-4 text-sm font-medium focus-ring ${
                isSelected
                  ? "border-accent bg-accent-soft text-accent-soft-fg"
                  : "border-border-strong text-text hover:bg-surface-2"
              }`}
            >
              {tone}
            </button>
          );
        })}
      </div>
      <FieldError status={status} />
      <SaveNote status={status} />
    </div>
  );
}

function ProfileFields(props: { profile: OwnerProfile; onSaved: (profile: OwnerProfile) => void }) {
  const { profile, onSaved } = props;
  const { displayName, role, timeZone, workStart, workEnd, answerLength, tones } = profile;
  const { statuses, save } = useFieldSaves(onSaved);
  const { timeZone: zoneStatus, answerLength: lengthStatus, tones: toneStatus } = statuses;
  const row = (field: FieldKey) => ({ field, status: statuses[field], save });
  return (
    <div className="flex flex-col gap-3">
      <TextRow {...row("displayName")} field="displayName" label="Name" value={displayName} />
      <TextRow {...row("role")} field="role" label="Role" value={role} />
      <ProfileField field="timeZone" label="Time zone" status={zoneStatus}>
        <Select
          id="profile-timeZone"
          className="w-full sm:w-80"
          value={timeZone}
          options={timeZones(timeZone)}
          onChange={(zone) => {
            onSaved({ ...profile, timeZone: zone });
            save("timeZone", { timeZone: zone }, () => {
              onSaved(profile);
            });
          }}
        />
      </ProfileField>
      <div className="grid grid-cols-2 gap-3 sm:max-w-80">
        <TimeRow {...row("workStart")} field="workStart" label="Work starts" value={workStart} />
        <TimeRow {...row("workEnd")} field="workEnd" label="Work ends" value={workEnd} />
      </div>
      <div className="flex flex-col gap-1">
        <span aria-hidden="true" className="text-sm font-medium">
          Answer length
        </span>
        <SegmentedControl
          label="Answer length"
          options={LENGTH_OPTIONS}
          value={answerLength}
          onChange={(next) => {
            if (next === answerLength) return;
            onSaved({ ...profile, answerLength: next });
            save("answerLength", { answerLength: next }, () => {
              onSaved(profile);
            });
          }}
        />
        <FieldError status={lengthStatus} />
        <SaveNote status={lengthStatus} />
      </div>
      <ToneChips tones={tones} status={toneStatus} save={save} />
    </div>
  );
}

export function ProfileCard() {
  const load = useCallback(() => fetchOwnerProfile(), []);
  const { view, reload, update } = useLoad(load);
  const onSaved = useCallback(
    (profile: OwnerProfile) => {
      update(() => profile);
    },
    [update],
  );
  return (
    <Card title="Profile" description="Sage uses these in every answer. Changes save on their own.">
      <LoadView
        view={view}
        what="your profile"
        onRetry={() => void reload()}
        placeholder={<ProfileSkeleton />}
      >
        {(profile) => <ProfileFields profile={profile} onSaved={onSaved} />}
      </LoadView>
    </Card>
  );
}
