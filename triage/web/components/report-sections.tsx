"use client";

import type { Report } from "@triage/server/contracts";
import { useEffect, useState } from "react";
import { Row } from "./row";

/** Returns the parts side by side, not in one element, so each can appear in turn. */
export const ReportSections = ({ report }: { report: Report }) => (
  <>
    <div className="pb-8">
      <h2 className="sr-only">Report</h2>
      <p className="text-summary font-semibold text-pretty break-words font-stretch-106%">
        {report.summary}
      </p>
    </div>
    <Row title="Cause">
      <p>{report.cause}</p>
    </Row>
    {report.evidence.length > 0 && (
      <Row title="Evidence">
        <ul className="space-y-3.5">
          {report.evidence.map(({ file, line, finding }, i) => (
            <li key={i}>
              <p>{finding}</p>
              <CopyPath path={`${file}:${line}`} />
            </li>
          ))}
        </ul>
      </Row>
    )}
    {report.nextSteps.length > 0 && (
      <Row title="Next steps">
        <ol className="space-y-2">
          {report.nextSteps.map((text, i) => (
            <li key={i} className="flex gap-3">
              <span
                aria-hidden="true"
                className="grid size-6.5 shrink-0 place-items-center rounded-lg bg-tint text-sm font-semibold"
              >
                {i + 1}
              </span>
              <span className="min-w-0">{text}</span>
            </li>
          ))}
        </ol>
      </Row>
    )}
  </>
);

const SHOW_RESULT_MS = 1_500;

/** A place in the code. Pressing it copies it, to paste in an editor's "go to file". */
function CopyPath({ path }: { path: string }) {
  const [result, setResult] = useState<"Copied" | "Couldn't copy">();
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(undefined), SHOW_RESULT_MS);
    return () => clearTimeout(timer);
  }, [result]);

  return (
    <p className="text-small">
      <button
        type="button"
        aria-label={`Copy ${path}`}
        title="Copy"
        onClick={() =>
          navigator.clipboard.writeText(path).then(
            () => setResult("Copied"),
            () => setResult("Couldn't copy"),
          )
        }
        className="cursor-pointer border-b border-dashed border-control py-0.5 text-left font-mono break-all text-ink-soft transition-colors hover:border-action hover:text-action"
      >
        {path}
      </button>
      <span aria-live="polite" className="ml-3 font-semibold">
        {result}
      </span>
    </p>
  );
}
