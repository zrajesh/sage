import { describe, expect, it } from "vitest";
import { clientAddress } from "./client-address";

const request = (headers: Record<string, string>) =>
  new Request("https://sage.example/api/v1/auth/github/start", { headers });

describe("clientAddress", () => {
  it("prefers x-real-ip, then the first x-forwarded-for entry", () => {
    expect(clientAddress(request({ "x-real-ip": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientAddress(request({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" }))).toBe(
      "198.51.100.2",
    );
    expect(clientAddress(request({ "x-forwarded-for": "2001:DB8::1" }))).toBe("2001:db8::1");
  });

  it("falls back to one shared key without an address or with a malformed one", () => {
    expect(clientAddress(request({}))).toBe("unknown");
    expect(clientAddress(request({ "x-real-ip": "not an address; drop table" }))).toBe("unknown");
    expect(clientAddress(request({ "x-real-ip": "1".repeat(200) }))).toBe("1".repeat(64));
  });
});
