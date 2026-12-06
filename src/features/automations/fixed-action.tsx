/**
 * Actions the automation editor shows but does not edit (ADR-069, ADR-078): a research monitor is
 * made from the research dialog and a price watch from a shopping comparison, so only their name
 * and schedule change in the editor. Public: FixedThen.
 */
import Link from "next/link";
import type { PriceWatchAction } from "@/contracts/automations";
import { formatPrice } from "@/contracts/shopping-words";
import type { FixedAction, ResearchAction } from "./editor-form";

const DEPTH_LABEL: Record<ResearchAction["depth"], string> = {
  quick: "Quick",
  standard: "Standard",
  deep: "Deep",
};

/** A research monitor's action is shown, not edited: its topic and depth come from the research dialog. */
function ResearchThen({ action }: { action: ResearchAction }) {
  const { topic, depth } = action;
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
      <dt className="text-muted">Action</dt>
      <dd>Research a topic</dd>
      <dt className="text-muted">Topic</dt>
      <dd className="font-medium [overflow-wrap:anywhere]">{topic}</dd>
      <dt className="text-muted">Depth</dt>
      <dd>{DEPTH_LABEL[depth]}</dd>
      <dd className="col-span-2 text-muted">
        Each run files a new report in Knowledge. To change the topic or depth, start a new research
        and choose to monitor it weekly.
      </dd>
    </dl>
  );
}

/** A price watch is shown, not edited: it is made from a shopping comparison (ADR-078). */
function PriceWatchThen({ action }: { action: PriceWatchAction }) {
  const { product, price, pages, shoppingRunId } = action;
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
      <dt className="text-muted">Action</dt>
      <dd>Watch a price</dd>
      <dt className="text-muted">Product</dt>
      <dd className="font-medium [overflow-wrap:anywhere]">
        {product}
        <span className="block text-xs font-normal text-muted">From external content</span>
      </dd>
      <dt className="text-muted">Price when watched</dt>
      <dd className="tabular-nums">{formatPrice(price)}</dd>
      <dt className="text-muted">Stores</dt>
      <dd className="[overflow-wrap:anywhere]">
        {pages.map(({ url }) => new URL(url).hostname).join(", ")}
      </dd>
      <dd className="col-span-2 text-muted">
        Each run reads these store pages and tells you when the lowest price drops. Sage never buys.{" "}
        <Link href={`/knowledge/shopping/${shoppingRunId}`} className="text-accent underline">
          Open the comparison
        </Link>
      </dd>
    </dl>
  );
}

export function FixedThen({ action }: { action: FixedAction }) {
  return action.type === "research" ? (
    <ResearchThen action={action} />
  ) : (
    <PriceWatchThen action={action} />
  );
}
