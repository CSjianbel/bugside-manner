import { setTimeout as sleep } from "node:timers/promises";
import type { Investigator } from "./investigator.js";

/**
 * Stands in for the agent until it exists. It follows the real order of work
 * (docs/plan.md section 8) but looks at nothing, and its report says so.
 */
export function createScriptedInvestigator({ stepMs }: { stepMs: number }): Investigator {
  return async (ticket, { step }) => {
    await step("Read the client's message");
    await sleep(stepMs);
    await step(
      ticket.senderEmail
        ? "Would look up the sender by email"
        : "Would work out who sent this, since no email was given",
    );
    await sleep(stepMs);
    await step("Would test several explanations against the evidence");
    await sleep(stepMs);
    await step("Wrote the report");
    return {
      summary: "This is a practice run. Nothing was investigated.",
      cause: "Unknown. A script stands in for the agent, which isn't built yet.",
      nextSteps: ["Investigate this message by hand for now."],
    };
  };
}
