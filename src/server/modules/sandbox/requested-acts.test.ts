import { describe, expect, it } from "vitest";
import { BROWSER_SUBMIT_FORM_TOOL_ID } from "./browser-tools";
import { asksToSubmitForm, requestedActs } from "./requested-acts";

describe("acting tools the owner's message asks for", () => {
  it.each([
    "Please fill in the sign-up form on example.test with my synthetic name",
    "Fill out the contact form at events.example.test",
    "Sign me up for the newsletter on news.example.test",
    "Register us for the workshop",
    "Submit the feedback form",
    "RSVP yes to the synthetic party page",
    "Apply for the waiting list there",
  ])("asks for a form submission: %s", (text) => {
    expect(asksToSubmitForm(text)).toBe(true);
    expect(requestedActs(text)).toEqual([BROWSER_SUBMIT_FORM_TOOL_ID]);
  });

  it.each([
    "Read the page at example.test and summarise it",
    "Which forms does the page have?",
    "Compare the two synthetic plans",
    "What does the registration page say about prices?",
    "Fill me in on the news",
  ])("asks for no action: %s", (text) => {
    expect(requestedActs(text)).toEqual([]);
  });
});
