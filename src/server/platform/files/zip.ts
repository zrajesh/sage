/**
 * Minimal ZIP writer (stored entries, no compression) for downloadable archives such as the data
 * export (ACC-5). Kept in-house because the format needed is small and fixed: local headers, a
 * central directory and an end record, with CRC-32 from node:zlib. Names are UTF-8 (flag bit 11).
 * Public: zipFiles(entries, modifiedAt). Limits: under 65,535 entries and 4 GB in total (no ZIP64).
 */
import { crc32 } from "node:zlib";

export type ZipEntry = { name: string; bytes: Uint8Array };

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const UTF8_FLAG = 0x0800;
const VERSION = 20;
const MAX_ENTRIES = 0xffff;
const MAX_BYTES = 0xffffffff;

/** MS-DOS date and time fields, in UTC so archives do not depend on the server's zone. */
function dosStamp(date: Date): { time: number; day: number } {
  const year = Math.max(date.getUTCFullYear(), 1980);
  const time =
    (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
  const day = ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  return { time, day };
}

type Header = { name: Uint8Array; crc: number; size: number; time: number; day: number };

function writeCommon(view: DataView, at: number, header: Header): void {
  const { name, crc, size, time, day } = header;
  view.setUint16(at, UTF8_FLAG, true);
  view.setUint16(at + 2, 0, true); // stored, no compression
  view.setUint16(at + 4, time, true);
  view.setUint16(at + 6, day, true);
  view.setUint32(at + 8, crc, true);
  view.setUint32(at + 12, size, true);
  view.setUint32(at + 16, size, true);
  view.setUint16(at + 20, name.length, true);
}

function localHeader(header: Header): Uint8Array {
  const { name } = header;
  const bytes = new Uint8Array(30 + name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, LOCAL_SIGNATURE, true);
  view.setUint16(4, VERSION, true);
  writeCommon(view, 6, header);
  bytes.set(name, 30);
  return bytes;
}

function centralHeader(header: Header, offset: number): Uint8Array {
  const { name } = header;
  const bytes = new Uint8Array(46 + name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, CENTRAL_SIGNATURE, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, VERSION, true);
  writeCommon(view, 8, header);
  view.setUint32(42, offset, true);
  bytes.set(name, 46);
  return bytes;
}

function endRecord(input: { count: number; size: number; offset: number }): Uint8Array {
  const { count, size, offset } = input;
  const bytes = new Uint8Array(22);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, END_SIGNATURE, true);
  view.setUint16(8, count, true);
  view.setUint16(10, count, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);
  return bytes;
}

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function zipFiles(entries: readonly ZipEntry[], modifiedAt: Date): Uint8Array<ArrayBuffer> {
  if (entries.length > MAX_ENTRIES) throw new RangeError("Too many entries for a ZIP archive.");
  const { time, day } = dosStamp(modifiedAt);
  const encoder = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const { name, bytes } of entries) {
    const header = { name: encoder.encode(name), crc: crc32(bytes), size: bytes.length, time, day };
    const head = localHeader(header);
    central.push(centralHeader(header, offset));
    local.push(head, bytes);
    offset += head.length + bytes.length;
  }
  const directory = concat(central);
  if (offset + directory.length > MAX_BYTES) throw new RangeError("Archive is too large.");
  return concat([
    ...local,
    directory,
    endRecord({ count: entries.length, size: directory.length, offset }),
  ]);
}
