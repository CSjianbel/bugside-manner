/** What the page calls the values of a report. The types make sure that none is forgotten. */
import {
  OTHER_AREA,
  type Category,
  type Confidence,
  type Evidence,
  type Report,
  type Severity,
} from "@triage/server/contracts";

const CATEGORY: Record<Category, string> = {
  code_bug: "Bug in the code",
  data_issue: "Wrong data",
  restore: "Something to restore",
  client_environment: "Client's device or network",
  infrastructure: "Outage",
  expected_behavior: "Works as designed",
  needs_info: "Needs more information",
};
const CONFIDENCE: Record<Confidence, string> = {
  confirmed: "Confirmed",
  likely: "Likely",
  unknown: "Unknown",
};
const SEVERITY: Record<Severity, string> = { low: "Low", medium: "Medium", high: "High" };

/** What looking up a piece of evidence showed. Never "verified": it may still not prove the cause. */
export const CHECK: Record<Evidence["kind"], { found: string; missing: string }> = {
  code: { found: "This line exists", missing: "There is no such line" },
  request: { found: "Seen in this run", missing: "Never seen in this run" },
  query: { found: "Ran in this run", missing: "Never ran in this run" },
};

/** Where an engineer can look it up, and the name of the button that copies it. */
export function referenceOf(item: Evidence): { text: string; label?: string } {
  switch (item.kind) {
    case "code":
      return { text: `${item.file}:${item.line}` };
    case "request":
      return { text: item.requestId };
    case "query":
      return { text: item.sql, label: "Copy the query" };
  }
}

/** The report in a few words, for the top of the case. Older reports miss some. */
export function reportFacts({ category, area, confidence, severity }: Report) {
  const facts: [name: string, value: string][] = [
    ["Category", category ? CATEGORY[category] : "Not recorded"],
  ];
  if (area) facts.push(["Area", area === OTHER_AREA ? "Other" : area]);
  facts.push(["Confidence", confidence ? CONFIDENCE[confidence] : "Not recorded"]);
  if (severity) facts.push(["Severity", SEVERITY[severity]]);
  return facts;
}
