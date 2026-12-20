import { describe, expect, it } from "vitest";
import { BackupUnreadableError, openBackup, sealBackup } from "./archive";
import { orderTables } from "./catalog";
import { sortForSelfReferences } from "./create";

const key = "synthetic-backup-key-for-tests-only-0123456789";
const plaintext = Buffer.from('{"format":"sage-backup"}\nrow one\nrow two\n');

describe("backup archive", () => {
  it("opens what it sealed, with a fresh salt and nonce each time", () => {
    const first = sealBackup({ key, plaintext });
    const second = sealBackup({ key, plaintext });
    expect(openBackup({ key, sealed: first })).toEqual(plaintext);
    expect(first.equals(second)).toBe(false);
    expect(first.includes(Buffer.from("row one"))).toBe(false);
  });

  it("refuses a wrong key, a changed byte, a cut file, another file and a short key", () => {
    const sealed = sealBackup({ key, plaintext });
    const changed = Buffer.from(sealed);
    changed.writeUInt8((changed.readUInt8(10) + 1) % 256, 10);
    const cases = [
      { key: `${key}x`, sealed },
      { key, sealed: changed },
      { key, sealed: sealed.subarray(0, sealed.length - 1) },
      { key, sealed: Buffer.from("PK\u0003\u0004 not a backup at all, just a zip") },
      { key: "short", sealed },
    ];
    for (const input of cases) {
      expect(() => openBackup(input)).toThrow(BackupUnreadableError);
    }
  });
});

describe("restore order", () => {
  it("puts referenced tables first and refuses a cycle", () => {
    const tables = ["tasks", "users", "projects"].map((name) => ({ name }));
    const edges = [
      { from: "tasks", to: "projects" },
      { from: "projects", to: "users" },
      { from: "tasks", to: "tasks" },
    ];
    expect(orderTables(tables, edges).map(({ name }) => name)).toEqual([
      "users",
      "projects",
      "tasks",
    ]);
    expect(() => orderTables(tables, [...edges, { from: "users", to: "tasks" }])).toThrow(/cycle/u);
  });

  it("writes a parent row before the rows that refer to it", () => {
    const rows = [
      { id: "c", parent_id: "b" },
      { id: "b", parent_id: "a" },
      { id: "a", parent_id: null },
    ];
    const ordered = sortForSelfReferences(rows, [["parent_id", "id"]]);
    expect(ordered.map(({ id }) => id)).toEqual(["a", "b", "c"]);
    expect(() =>
      sortForSelfReferences(
        [
          { id: "x", parent_id: "y" },
          { id: "y", parent_id: "x" },
        ],
        [["parent_id", "id"]],
      ),
    ).toThrow(/cycle/u);
  });
});
