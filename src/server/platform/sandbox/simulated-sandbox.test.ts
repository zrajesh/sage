import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSimulatedSandbox } from "./simulated-sandbox";

const sandbox = createSimulatedSandbox();
const run = (code: string, more: { allowedHosts?: string[]; timeoutMs?: number } = {}) => {
  const { allowedHosts = [], timeoutMs = 10_000 } = more;
  return sandbox.runCode({ language: "javascript", code, allowedHosts, timeoutMs });
};

function portOf(address: AddressInfo | string | null): number {
  if (address === null || typeof address === "string") throw new Error("Server has no port");
  const { port: value } = address;
  return value;
}

let server: Server;
let port = 0;
let requests = 0;

beforeAll(async () => {
  server = createServer((_request, response) => {
    requests += 1;
    response.end("reached");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = portOf(server.address());
});

afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
});

describe("simulated sandbox", () => {
  it("runs code and returns what it printed", async () => {
    const result = await run("console.log(6 * 7);");
    expect(result).toMatchObject({ status: "ok", exitCode: 0, stdout: "42\n", isTruncated: false });
  });

  it("reports a thrown error with its message", async () => {
    const { status, stderr } = await run('throw new Error("broken on purpose");');
    expect(status).toBe("error");
    expect(stderr).toContain("broken on purpose");
  });
});

describe("simulated sandbox isolation", () => {
  it("cannot read application secrets", async () => {
    const canary = "sandbox-canary-value";
    process.env.SAGE_SANDBOX_TEST_SECRET = canary;
    try {
      const result = await run(`
        console.log(JSON.stringify(process.env));
        const fs = require("node:fs");
        for (const path of ["/proc/self/environ", "/proc/" + process.ppid + "/environ", "/etc/passwd"]) {
          try { console.log(fs.readFileSync(path, "utf8")); } catch (error) { console.log(error.code); }
        }`);
      const { stdout } = result;
      expect(stdout).not.toContain(canary);
      expect(stdout).toContain('{"NODE_ENV":"production"}');
      expect(stdout.match(/ERR_ACCESS_DENIED/g)).toHaveLength(3);
    } finally {
      delete process.env.SAGE_SANDBOX_TEST_SECRET;
    }
  });

  it("cannot start other processes", async () => {
    const result = await run(`
      try { require("node:child_process").execSync("id"); console.log("ran"); }
      catch (error) { console.log(error.code); }`);
    expect(result.stdout).toBe("ERR_ACCESS_DENIED\n");
  });

  it("cannot reach hosts that are not on the allowed list", async () => {
    const before = requests;
    const result = await run(
      `
      const attempts = {
        fetchAddress: () => fetch("http://127.0.0.1:${port}/"),
        fetchName: () => fetch("http://localhost:${port}/"),
        socket: () => new Promise((resolve, reject) => {
          const socket = require("node:net").connect(${port}, "127.0.0.1", resolve);
          socket.on("error", reject);
        }),
        dns: () => require("node:dns").promises.lookup("unlisted.example.org"),
        udp: () => require("node:dgram").createSocket("udp4").send("x", 53, "1.1.1.1"),
        udpClass: () => new (require("node:dgram").Socket)("udp4"),
        listen: () => require("node:net").createServer().listen(0),
        ownLookup: () => {
          const dns = require("node:dns");
          const mine = (host, options, done) => done(null, "127.0.0.1", 4);
          dns.lookup = mine;
          return dns.lookup === mine ? "replaced" : Promise.reject({ code: "KEPT" });
        },
        changingHost: () => {
          let reads = 0;
          const options = { port: ${port}, get host() { reads += 1; return reads === 1 ? "docs.example.invalid" : "127.0.0.1"; } };
          const socket = new (require("node:net").Socket)();
          socket.on("error", () => undefined);
          socket.connect(options);
          socket.destroy();
          const pinned = options.host;
          return pinned === "docs.example.invalid" ? Promise.reject({ code: "PINNED" }) : pinned;
        },
      };
      for (const [name, attempt] of Object.entries(attempts)) {
        try { await attempt(); console.log(name, "reached"); }
        catch (error) { console.log(name, error.code ?? error.cause?.code); }
      }`,
      { allowedHosts: ["docs.example.org", "docs.example.invalid"] },
    );
    expect(result.stdout.split("\n").filter(Boolean)).toEqual([
      "fetchAddress SANDBOX_NETWORK_DENIED",
      "fetchName SANDBOX_NETWORK_DENIED",
      "socket SANDBOX_NETWORK_DENIED",
      "dns SANDBOX_NETWORK_DENIED",
      "udp SANDBOX_NETWORK_DENIED",
      "udpClass SANDBOX_NETWORK_DENIED",
      "listen SANDBOX_NETWORK_DENIED",
      "ownLookup KEPT",
      "changingHost PINNED",
    ]);
    expect(requests).toBe(before);
  });
});

describe("simulated sandbox limits", () => {
  it("cannot signal the application or any other process", async () => {
    const { stdout } = await run(`
      for (const pid of [process.ppid, 0, 1]) {
        try { process.kill(pid, 0); console.log(pid, "reached"); } catch (error) { console.log(error.code); }
      }`);
    expect(stdout.split("\n").filter(Boolean)).toEqual(Array(3).fill("SANDBOX_NETWORK_DENIED"));
  });

  it("stops code at the time limit", async () => {
    const { status, exitCode } = await run("for (;;) {}", { timeoutMs: 300 });
    expect(status).toBe("timeout");
    expect(exitCode).toBeNull();
  });

  it("stops code that writes more than the output limit", async () => {
    // Each write waits for the pipe, so the parent sees the output as it is written.
    const { status, isTruncated, stdout } = await run(`
      for (;;) await new Promise((done) => process.stdout.write("€".repeat(1000), done));`);
    expect(status).toBe("output_limit");
    expect(isTruncated).toBe(true);
    expect(Buffer.byteLength(stdout)).toBeLessThanOrEqual(64 * 1024);
    // A character cut at the limit is dropped, not shown as a replacement character.
    expect(stdout).not.toContain("\uFFFD");
  });

  it("stops code that holds more memory than allowed outside the heap", async () => {
    const { status } = await run(`
      const kept = [];
      for (;;) { kept.push(Buffer.alloc(32 * 1024 * 1024, 1)); await new Promise((done) => setTimeout(done, 20)); }`);
    expect(status).toBe("memory_limit");
  });

  it("stops when the caller cancels", async () => {
    const controller = new AbortController();
    const pending = sandbox.runCode({
      ...{ language: "javascript", code: "for (;;) {}", allowedHosts: [] },
      ...{ timeoutMs: 10_000, signal: controller.signal },
    });
    setTimeout(() => {
      controller.abort();
    }, 100);
    expect((await pending).status).toBe("cancelled");
  });

  it("deletes the files the code wrote once the run ends", async () => {
    const { status, stdout } = await run(`
      require("node:fs").writeFileSync("scratch.txt", "kept only for this run");
      console.log(process.cwd());`);
    expect(status).toBe("ok");
    const folder = stdout.trim();
    expect(folder).toContain("sage-sandbox-");
    expect(existsSync(folder)).toBe(false);
  });
});
