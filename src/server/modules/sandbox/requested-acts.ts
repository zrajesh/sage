/**
 * Acting tools an owner's own message asks for (ACT-1, ACT-2; ADR-089). A run started from the
 * owner's message gets an explicit request for each tool named here and for no other: asking to
 * "fill in the sign-up form" lets that run propose `browser.submit_form`, never send an email.
 * Read from the owner's words only, never from the model or a page. Approval is still asked every
 * time (ACT-3). Public: requestedActs(ownerText), asksToSubmitForm(ownerText).
 */
import { BROWSER_SUBMIT_FORM_TOOL_ID } from "./browser-tools";

/** Words with which an owner asks Sage to send a form on a web page. Matched on their message only. */
const FORM_REQUEST =
  /\b(submit|fill (it |this |that |the [\p{L}-]+ )?(in|out)|sign (me |us )?up|register( me| us)?|enrol+( me| us)?|apply|rsvp|send the form)\b/iu;

/** True when the owner's message asks Sage to fill in or send a form. */
export function asksToSubmitForm(ownerText: string): boolean {
  return FORM_REQUEST.test(ownerText);
}

/** The acting tools the owner's message asks for by name, for a run started from it. */
export function requestedActs(ownerText: string): string[] {
  return asksToSubmitForm(ownerText) ? [BROWSER_SUBMIT_FORM_TOOL_ID] : [];
}
