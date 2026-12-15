"use client";

import Link from "next/link";
import { useTeamName } from "./use-team-name";

/** Stands in for the team board until slice 3 replaces it. */
export function TeamBoardPlaceholder({ teamId }: { teamId: string }) {
  const name = useTeamName(teamId);

  return (
    <>
      <Link href="/teams" className="link inline-block rounded-field text-ui font-normal">
        Back to teams
      </Link>
      <h1 className="mt-6 font-display text-page break-words">{name ?? "Team board"}</h1>
      <p className="mt-3 max-w-prose text-body text-graphite">
        The task board for this team is on its way. You can already see who is on the team.
      </p>
      <Link
        href={`/teams/${encodeURIComponent(teamId)}/members`}
        className="link mt-6 inline-block rounded-field"
      >
        See members
      </Link>
    </>
  );
}
