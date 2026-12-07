/**
 * Form fields for the page reader (ADV-3). Responsibility: turn one form control's tag into a
 * field the agent may fill, or a value the page fixes itself (hidden and read-only), with the
 * page's own pre-filled value. Values longer than a submission may send are left out; a form whose
 * fixed data a submission cannot restate is blocked.
 * Public: Tag, FormDraft, addField(form, tag), keepValue(field, value).
 */
import { BROWSER_LIMITS, type BrowserForm, type BrowserFormField } from "./browser-types";

const NOT_FILLED = new Set(["submit", "button", "image", "reset", "hidden"]);
const BLOCKING = new Set(["password", "file"]);
/** Input types whose read-only value is always sent (a check box or radio is sent only when on). */
const isText = (type: string) =>
  !NOT_FILLED.has(type) && !BLOCKING.has(type) && type !== "checkbox" && type !== "radio";
const isToggle = (type: string) => type === "checkbox" || type === "radio";

export type Tag = { name: string; isClosing: boolean; attributes: Map<string, string> };

export type FormDraft = BrowserForm & { ids: Map<string, BrowserFormField> };
const { maxFieldsPerForm, maxFieldValueChars, maxFieldNameChars } = BROWSER_LIMITS;

function fieldTypeOf(tag: Tag): string {
  const { name, attributes } = tag;
  return name === "input" ? (attributes.get("type") ?? "text").toLowerCase() : name;
}

/** Keeps a value the page sets itself; a form with more than a submission can restate is blocked. */
function addFixed(form: FormDraft, name: string, value: string): void {
  const { fixedValues } = form;
  const isFull = Object.keys(fixedValues).length >= maxFieldsPerForm;
  if (isFull || value.length > maxFieldValueChars || name.length > maxFieldNameChars) {
    form.isBlocked = true;
    return;
  }
  Object.defineProperty(fixedValues, name, { value, enumerable: true, writable: true });
}

/** Hidden fields, and read-only inputs whose value is always sent, keep the page's value. */
function isFixed(tag: Tag, type: string): boolean {
  const { name, attributes } = tag;
  return type === "hidden" || (name === "input" && attributes.has("readonly") && isText(type));
}

/** Keeps a value the page sets; a value longer than a submission may send is left out. */
export function keepValue(field: BrowserFormField, value: string | undefined): void {
  if (value !== undefined && value !== "" && value.length <= maxFieldValueChars) {
    field.value = value;
  }
}

function setPageValue(field: BrowserFormField, tag: Tag): void {
  const { type } = field;
  const { attributes } = tag;
  if (isToggle(type)) {
    // A check box or radio without a value attribute sends "on".
    keepValue(field, attributes.get("value") ?? "on");
    field.isChecked = attributes.has("checked");
  } else if (tag.name === "input") {
    keepValue(field, attributes.get("value"));
  }
}

export function addField(form: FormDraft, tag: Tag): BrowserFormField | undefined {
  const { fields, ids } = form;
  const { attributes } = tag;
  const name = attributes.get("name") ?? "";
  const type = fieldTypeOf(tag);
  if (name === "") return undefined;
  if (BLOCKING.has(type)) form.isBlocked = true;
  if (isFixed(tag, type)) {
    addFixed(form, name, attributes.get("value") ?? "");
    return undefined;
  }
  if (NOT_FILLED.has(type) || BLOCKING.has(type) || fields.length >= maxFieldsPerForm) {
    return undefined;
  }
  const label = attributes.get("aria-label") ?? attributes.get("placeholder") ?? "";
  const field: BrowserFormField = { name, type, label, isRequired: attributes.has("required") };
  if (type === "select") field.options = [];
  setPageValue(field, tag);
  fields.push(field);
  const id = attributes.get("id");
  if (id !== undefined) ids.set(id, field);
  return field;
}
