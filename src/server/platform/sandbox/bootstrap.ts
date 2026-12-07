/**
 * Code that runs first inside the simulated sandbox's child process, before the agent's code. It
 * reads `{ code, allowedHosts }` as JSON from stdin, closes every network path the permission model
 * leaves open (TCP and TLS through net.Socket, DNS, UDP) except connections to an allowed host
 * name, then runs the code. Node's permission model already refuses file access outside the
 * sandbox folder, child processes, workers, native add-ons and process.binding, so the agent's code
 * cannot reach the original functions this replaces. Kept as plain CommonJS text because it runs
 * through `node -e`. Public: SANDBOX_BOOTSTRAP, SANDBOX_DENIED_CODE.
 */

export const SANDBOX_DENIED_CODE = "SANDBOX_NETWORK_DENIED";

export const SANDBOX_BOOTSTRAP = String.raw`"use strict";
const net = require("node:net");
const dns = require("node:dns");
const dgram = require("node:dgram");
const vm = require("node:vm");

function guardNetwork(allowedHosts) {
  const allowed = new Set(allowedHosts);
  const denied = (target) => {
    const error = new Error("Network access to " + target + " is not allowed in the sandbox.");
    error.code = "${SANDBOX_DENIED_CODE}";
    return error;
  };
  // An allowed name must not resolve to this machine or a private network (DNS rebinding).
  const isPrivate = (address) => {
    const text = String(address).toLowerCase();
    const mapped = text.startsWith("::ffff:") ? text.slice(7) : text;
    const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(mapped);
    if (v4) {
      const [a, b] = [Number(v4[1]), Number(v4[2])];
      return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) ||
        (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
    }
    return mapped === "::" || mapped === "::1" || /^(fc|fd|fe8|fe9|fea|feb|64:ff9b|2002)/.test(mapped) ||
      mapped.includes(".");
  };
  const publicOnly = (host, found) => {
    for (const { address } of [found].flat()) {
      if (isPrivate(address)) throw denied(host + " at a private address");
    }
  };
  const check = (host) => {
    const name = String(host ?? "").toLowerCase().replace(/\.$/, "");
    if (!allowed.has(name)) throw denied(name === "" ? "localhost" : name);
  };
  // Read once and pinned, so a getter cannot show the guard one host and Node another.
  const pin = (options, key, value) => {
    try {
      Object.defineProperty(options, key, { value, writable: false, configurable: false });
    } catch {
      throw denied("a changing address");
    }
  };
  // Every replaced function is locked, so the code cannot put its own lookup or connect in place.
  const lock = (target, name, value) => {
    Object.defineProperty(target, name, { value, writable: false, configurable: false });
  };
  const connect = net.Socket.prototype.connect;
  lock(net.Socket.prototype, "connect", function (...args) {
    const [first] = args;
    const inner = Array.isArray(first) ? first[0] : first;
    if (typeof inner !== "object" || inner === null) {
      check(typeof args[1] === "string" ? args[1] : "localhost");
      return Reflect.apply(connect, this, args);
    }
    const { host = "localhost", path } = inner;
    if (path !== undefined) throw denied("a local socket");
    check(host);
    pin(inner, "host", String(host));
    // A custom lookup could map an allowed name to any address; the guarded default is used.
    pin(inner, "lookup", undefined);
    return Reflect.apply(connect, this, args);
  });
  lock(net.Server.prototype, "listen", () => { throw denied("listening for connections"); });
  const named = ["lookup", "resolve", "resolve4", "resolve6", "resolveAny", "resolveCaa",
    "resolveCname", "resolveMx", "resolveNaptr", "resolveNs", "resolvePtr", "resolveSoa",
    "resolveSrv", "resolveTxt"];
  const byAddress = ["reverse", "lookupService"];
  const targets = [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype];
  for (const target of targets) {
    for (const name of named) {
      const original = target[name];
      if (typeof original !== "function") continue;
      lock(target, name, function (host, ...rest) {
        check(host);
        if (name !== "lookup") throw denied("DNS queries other than an address lookup");
        const callback = rest.at(-1);
        if (typeof callback !== "function") {
          return Reflect.apply(original, this, [host, ...rest]).then((found) => {
            publicOnly(host, found);
            return found;
          });
        }
        const guarded = (error, address, family) => {
          if (error) return callback(error);
          try {
            publicOnly(host, typeof address === "string" ? [{ address }] : address);
          } catch (refused) {
            return callback(refused);
          }
          return callback(null, address, family);
        };
        return Reflect.apply(original, this, [host, ...rest.slice(0, -1), guarded]);
      });
    }
    for (const name of byAddress) {
      if (typeof target[name] !== "function") continue;
      lock(target, name, () => { throw denied("a reverse lookup"); });
    }
  }
  // No UDP at all: refuse creating the socket, so its raw handle never exists.
  function noUdp() { throw denied("UDP"); }
  lock(dgram, "createSocket", noUdp);
  lock(dgram, "Socket", noUdp);
  // The code may stop only itself, never the application or another process.
  const kill = process.kill;
  lock(process, "kill", (pid, signal) => {
    if (pid !== process.pid) throw denied("signalling another process");
    return Reflect.apply(kill, process, [pid, signal]);
  });
}

const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", () => {
  const { code, allowedHosts } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  guardNetwork(allowedHosts);
  const script = new vm.Script("(async () => {\n" + code + "\n})()", {
    filename: "main.js",
    lineOffset: -1,
  });
  Promise.resolve(script.runInThisContext()).catch((error) => {
    process.stderr.write(String(error && error.stack ? error.stack : error) + "\n");
    process.exitCode = 1;
  });
});
`;
