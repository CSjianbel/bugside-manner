"use client";

import Link from "next/link";
import { MembersPanel } from "./members-panel";
import { useTeamName } from "./use-team-name";

/** The members page: the panel, labelled with the team it belongs to. */
export function TeamMembersView({ teamId }: { teamId: string }) {
  const name = useTeamName(teamId);

  return (
    <MembersPanel
      teamId={teamId}
      teamName={name}
      nav={
        name && (
          <nav aria-label="Team" className="flex flex-wrap gap-x-6 gap-y-2 text-ui">
            <Link href={`/teams/${encodeURIComponent(teamId)}`} className="link rounded-field">
              Back to {name}
            </Link>
            <Link href="/teams" className="link rounded-field font-normal">
              All teams
            </Link>
          </nav>
        )
      }
    />
  );
}
