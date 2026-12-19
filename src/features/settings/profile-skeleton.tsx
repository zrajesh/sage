/**
 * Loading placeholder for the Profile card (design 05: layout-matched skeleton). Responsibility:
 * reserve the height of the loaded form, row by row, so the cards below do not jump when the
 * profile arrives (CLS budget, PRD 04). Public: ProfileSkeleton.
 */
import { Skeleton } from "@/components/ui/surface";

const LABEL = "h-5 w-24";
const NOTE = "h-[18px] w-0";

function TextRowSkeleton() {
  return (
    <div className="flex flex-col coarse:gap-1">
      <Skeleton className={LABEL} />
      <Skeleton className="h-8 w-full coarse:h-tap sm:w-80" />
      <Skeleton className={NOTE} />
    </div>
  );
}

function ChoiceRowSkeleton({ control }: { control: string }) {
  return (
    <div className="flex flex-col gap-1">
      <Skeleton className={LABEL} />
      <Skeleton className={control} />
      <Skeleton className={NOTE} />
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      <TextRowSkeleton />
      <TextRowSkeleton />
      <TextRowSkeleton />
      <div className="grid grid-cols-2 gap-3 sm:max-w-80">
        <TextRowSkeleton />
        <TextRowSkeleton />
      </div>
      <ChoiceRowSkeleton control="h-7 w-full coarse:h-12 sm:w-72" />
      <ChoiceRowSkeleton control="h-7 w-full coarse:h-tap sm:w-96" />
    </div>
  );
}
