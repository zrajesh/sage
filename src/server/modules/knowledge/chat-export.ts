/**
 * WhatsApp chat export reading (MSG-2). Responsibility: recognise an exported chat (`.txt` from
 * "Export chat", Android or iPhone layout) and split it into messages with sender, time as written
 * and text, joining continuation lines. Nothing here trusts the content: senders and text are kept
 * as data for the caller to treat as untrusted and sensitive. Dates stay as written, because an
 * export does not say whether it is day-first or month-first.
 * Public: parseChatExport, isChatExport, type ChatMessage.
 */

export type ChatMessage = {
  /** Date and time exactly as the export wrote them. */
  sentAt: string;
  /** Empty for system lines such as "Messages are end-to-end encrypted". */
  sender: string;
  text: string;
};

// Android: "31/12/2023, 21:15 - Name: text"; iPhone: "[31/12/2023, 21:15:03] Name: text".
// Both allow 12-hour times ("9:15 PM", with a normal or narrow no-break space).
const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:[\s\u202f]?[APap]\.?[Mm]\.?)?`;
const DATE = String.raw`\d{1,4}[./-]\d{1,2}[./-]\d{1,4}`;
const ANDROID = new RegExp(String.raw`^(${DATE},? ${TIME}) - (.*)$`);
const IPHONE = new RegExp(String.raw`^\u200e?\[(${DATE},? ${TIME})\] (.*)$`);
// A sender name is short and has no colon; anything else is a system line.
const SENDER = /^([^:\n]{1,80}?): ([\s\S]*)$/;

/** Most messages read from one export; the rest is ignored and reported by the count. */
export const MAX_CHAT_MESSAGES = 20000;

function header(line: string): { sentAt: string; rest: string } | undefined {
  const match = ANDROID.exec(line) ?? IPHONE.exec(line);
  if (match === null) return undefined;
  const [, sentAt = "", rest = ""] = match;
  return { sentAt, rest };
}

function toMessage(sentAt: string, rest: string): ChatMessage {
  const named = SENDER.exec(rest);
  if (named === null) return { sentAt, sender: "", text: rest.replace(/^\u200e/, "") };
  const [, sender = "", text = ""] = named;
  return {
    sentAt,
    sender: sender.replace(/^\u200e/, "").trim(),
    text: text.replace(/^\u200e/, ""),
  };
}

export function parseChatExport(source: string): { messages: ChatMessage[]; skipped: number } {
  const messages: ChatMessage[] = [];
  let skipped = 0;
  const lines = source
    .replace(/^\ufeff/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  for (const line of lines) {
    const start = header(line);
    const last = messages.at(-1);
    if (start !== undefined) {
      if (messages.length >= MAX_CHAT_MESSAGES) {
        skipped += 1;
        continue;
      }
      const { sentAt, rest } = start;
      messages.push(toMessage(sentAt, rest));
    } else if (last !== undefined && skipped === 0) {
      last.text = `${last.text}\n${line}`;
    }
  }
  for (const message of messages) message.text = message.text.trimEnd();
  return { messages, skipped };
}

/** True when most of the first lines that start a message look like an export's. */
export function isChatExport(source: string): boolean {
  const sample = source
    .replace(/^\ufeff/, "")
    .split(/\r\n?|\n/)
    .filter((line) => line.trim() !== "")
    .slice(0, 20);
  if (sample.length === 0) return false;
  const headed = sample.filter((line) => header(line) !== undefined).length;
  return headed >= Math.ceil(sample.length / 2);
}
