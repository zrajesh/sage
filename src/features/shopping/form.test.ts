import { describe, expect, it } from "vitest";
import { bodyOf, EMPTY_FORM, hostOf } from "./form";

describe("the purchase form", () => {
  it("builds a request with a rupee budget, must-haves and store hosts", () => {
    const { body, errors } = bodyOf({
      ...EMPTY_FORM,
      request: "  noise-cancelling earbuds ",
      budget: "₹10,000",
      mustHaves: "long battery, ANC",
      stores: "https://Shopverse.example.test/deals, bazaarly.example.test",
    });
    expect(errors).toEqual({});
    expect(body).toEqual({
      request: "noise-cancelling earbuds",
      budget: { max: 10_000, currency: "INR" },
      mustHaves: ["long battery", "ANC"],
      stores: ["shopverse.example.test", "bazaarly.example.test"],
    });
  });

  it("names every field that cannot be used", () => {
    const { body, errors } = bodyOf({
      ...EMPTY_FORM,
      request: "x",
      budget: "lots",
      stores: "not a store!",
    });
    expect(body).toBeUndefined();
    expect(Object.keys(errors).sort()).toEqual(["budget", "request", "stores"]);
  });

  it("reduces an address to its host", () => {
    expect(hostOf("HTTP://www.Shop.example/x?y=1")).toBe("www.shop.example");
  });
});
