/**
 * Structured JSON logger. One line per meaningful event, with the request ID, never personal
 * content or secrets: fields whose names look sensitive are redacted.
 * Public: log(level, event, fields), createLogger(sink), type LogSink.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogSink = (line: string) => void;

const SENSITIVE_KEY = /secret|token|password|authorization|cookie|key|content|body|email/i;

function redact(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([name, value]) => [
      name,
      SENSITIVE_KEY.test(name) ? "[redacted]" : value,
    ]),
  );
}

const stdoutSink: LogSink = (line) => {
  process.stdout.write(`${line}\n`);
};

export function createLogger(sink: LogSink) {
  return (level: LogLevel, event: string, fields: Record<string, unknown> = {}): void => {
    sink(JSON.stringify({ level, event, time: new Date().toISOString(), ...redact(fields) }));
  };
}

export const log = createLogger(stdoutSink);
