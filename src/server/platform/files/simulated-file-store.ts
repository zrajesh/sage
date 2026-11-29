/**
 * Simulated private file store on local disk, used until the hosted store is configured.
 * Public: createSimulatedFileStore(directory). Keys are random UUIDs checked by pattern before any
 * path is built, so a stored key can never escape the directory.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { uuidv7 } from "@/server/platform/db/ids";
import type { FileStore } from "./types";

const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export function createSimulatedFileStore(directory: string): FileStore {
  const fileOf = (key: string): string | undefined =>
    KEY_PATTERN.test(key) ? path.join(directory, key) : undefined;
  return {
    id: "simulated-files",
    async put(bytes) {
      const key = uuidv7();
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, key), bytes, { flag: "wx" });
      return key;
    },
    async get(key) {
      const file = fileOf(key);
      if (file === undefined) {
        return undefined;
      }
      try {
        return new Uint8Array(await readFile(file));
      } catch (error) {
        if (isMissing(error)) {
          return undefined;
        }
        throw error;
      }
    },
    async remove(key) {
      const file = fileOf(key);
      if (file !== undefined) {
        await rm(file, { force: true });
      }
    },
  };
}
