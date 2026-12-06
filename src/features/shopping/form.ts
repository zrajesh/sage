/**
 * The "Research a purchase" form read into a start request (SHOP-1): budget in rupees, comma lists
 * for must-haves and stores, store addresses reduced to their host. Public: bodyOf, hostOf,
 * DEFAULT_COLLECTION, EMPTY_FORM, type Form, type Errors.
 */
import {
  DEFAULT_CURRENCY,
  MAX_MUST_HAVES,
  MAX_STORES,
  type StartShoppingInput,
} from "@/contracts/shopping";
import { parseBudget, splitList } from "./format";

export type Form = {
  request: string;
  budget: string;
  mustHaves: string;
  stores: string;
  collection: string;
};
export type Errors = Partial<Record<"request" | "budget" | "mustHaves" | "stores", string>>;

export const DEFAULT_COLLECTION = "";
export const EMPTY_FORM: Form = {
  request: "",
  budget: "",
  mustHaves: "",
  stores: "",
  collection: DEFAULT_COLLECTION,
};
const MIN_REQUEST = 3;
const MAX_LABEL = 80;

/** A store address as its host: "https://www.Shop.example/x" becomes "www.shop.example". */
export function hostOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#].*$/, "");
}

function errorsOf(form: Form): Errors {
  const { request, budget, mustHaves, stores } = form;
  const errors: Errors = {};
  if (request.trim().length < MIN_REQUEST) {
    errors.request = "Say what you want to buy in a few words.";
  }
  if (parseBudget(budget) === undefined) errors.budget = "Enter an amount in rupees, like 10,000.";
  const wanted = splitList(mustHaves);
  if (wanted.length > MAX_MUST_HAVES || wanted.some((item) => item.length > MAX_LABEL)) {
    errors.mustHaves = `Up to ${String(MAX_MUST_HAVES)} must-haves, each under 80 characters.`;
  }
  const hosts = splitList(stores).map(hostOf);
  if (hosts.length > MAX_STORES || hosts.some((host) => !/^[a-z0-9.-]{3,253}$/.test(host))) {
    errors.stores = `Up to ${String(MAX_STORES)} store addresses, like shop.example.`;
  }
  return errors;
}

/** The request body, or the errors to show instead. */
export function bodyOf(form: Form): { body?: StartShoppingInput; errors: Errors } {
  const errors = errorsOf(form);
  if (Object.keys(errors).length > 0) return { errors };
  const { request, budget, mustHaves, stores, collection } = form;
  const amount = parseBudget(budget) ?? null;
  const body: StartShoppingInput = {
    request: request.trim(),
    mustHaves: splitList(mustHaves),
    stores: [...new Set(splitList(stores).map(hostOf))],
    ...(amount === null ? {} : { budget: { ...amount, currency: DEFAULT_CURRENCY } }),
    ...(collection === DEFAULT_COLLECTION ? {} : { collectionId: collection }),
  };
  return { body, errors };
}
