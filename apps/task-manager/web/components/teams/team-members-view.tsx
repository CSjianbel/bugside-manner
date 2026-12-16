"use client";

import { usePageTitle } from "@/lib/hooks/use-page-title";
import { MembersPanel } from "./members-panel";
import { useTeamName } from "./use-team-name";

/** The members page: the panel, labelled with the team it belongs to. */
export function TeamMembersView({ teamId }: { teamId: string }) {
  const name = useTeamName(teamId);
  usePageTitle(name && `Members of ${name}`);

  return <MembersPanel teamId={teamId} teamName={name ?? undefined} />;
}
