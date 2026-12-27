"use client";
/** Gallery section for the shared table: a sortable, wide table and its loading rows. */
import { useState } from "react";
import {
  Cell,
  HeaderCell,
  LoadingRows,
  Row,
  RowHeader,
  SortableHeader,
  Table,
  type SortDirection,
} from "@/components/ui/table";

const RUNS = [
  { name: "Weekly review", steps: 12, tokens: 18_400 },
  { name: "Inbox triage", steps: 4, tokens: 2_150 },
  { name: "Price watch", steps: 7, tokens: 9_870 },
];

export function GalleryTable() {
  const [direction, setDirection] = useState<SortDirection>("none");
  const sign = direction === "descending" ? -1 : 1;
  const rows = direction === "none" ? RUNS : [...RUNS].sort((a, b) => sign * (a.tokens - b.tokens));
  return (
    <div className="flex flex-col gap-3">
      <Table
        caption="Sample runs"
        isCaptionShown
        head={
          <>
            <HeaderCell>Run</HeaderCell>
            <HeaderCell align="end">Steps</HeaderCell>
            <SortableHeader align="end" direction={direction} onSort={setDirection}>
              Tokens
            </SortableHeader>
            <HeaderCell>A long column that makes the table wider than a phone screen</HeaderCell>
          </>
        }
      >
        {rows.map(({ name, steps, tokens }) => (
          <Row key={name}>
            <RowHeader>{name}</RowHeader>
            <Cell align="end">{steps}</Cell>
            <Cell align="end">{tokens.toLocaleString("en")}</Cell>
            <Cell isMuted>Finished without errors in the sample workspace</Cell>
          </Row>
        ))}
      </Table>
      <Table
        caption="Loading runs"
        head={
          <>
            <HeaderCell>Run</HeaderCell>
            <HeaderCell align="end">Steps</HeaderCell>
          </>
        }
      >
        <LoadingRows columns={2} />
      </Table>
    </div>
  );
}
