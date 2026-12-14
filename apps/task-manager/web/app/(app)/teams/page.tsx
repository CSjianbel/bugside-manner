import type { Metadata } from "next";

export const metadata: Metadata = { title: "Teams" };

export default function TeamsPage() {
  return (
    <>
      <h1 className="font-display text-4xl font-bold tracking-tight">Your teams</h1>
      <p className="mt-3 max-w-prose text-graphite">
        Your teams and their task boards will live here.
      </p>
    </>
  );
}
