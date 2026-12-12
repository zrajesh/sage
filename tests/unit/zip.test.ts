import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { safeFileName } from "@/server/modules/access/data-export";
import { zipFiles } from "@/server/platform/files/zip";
import { readZip } from "../helpers/read-zip";

const encoder = new TextEncoder();

function hasUnzip(): boolean {
  try {
    execFileSync("unzip", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("zip writer", () => {
  const entries = [
    { name: "manifest.json", bytes: encoder.encode('{"a":1}\n') },
    { name: "files/über notes.md", bytes: encoder.encode("# Notes\n") },
    { name: "empty.json", bytes: new Uint8Array() },
  ];
  const archive = zipFiles(entries, new Date("2026-12-12T10:20:30Z"));

  it("round-trips names (UTF-8) and bytes with valid checksums", () => {
    const files = readZip(archive);
    expect([...files.keys()]).toEqual(entries.map(({ name }) => name));
    expect(new TextDecoder().decode(files.get("files/über notes.md"))).toBe("# Notes\n");
    expect(files.get("empty.json")?.length).toBe(0);
  });

  it.runIf(hasUnzip())("is accepted by the standard unzip tool", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "zip-")), "a.zip");
    writeFileSync(file, archive);
    expect(execFileSync("unzip", ["-t", file]).toString()).toContain("No errors detected");
  });
});

describe("archive file names", () => {
  it("keeps ordinary names and removes folders, control characters and leading dots", () => {
    expect(safeFileName("Report 2026.pdf")).toBe("Report 2026.pdf");
    expect(safeFileName("../../etc/passwd")).toBe("__.._etc_passwd");
    expect(safeFileName("a\u0000b\nc.txt")).toBe("a_b_c.txt");
    expect(safeFileName("   ")).toBe("file");
    expect(safeFileName("x".repeat(300))).toHaveLength(120);
  });
});
