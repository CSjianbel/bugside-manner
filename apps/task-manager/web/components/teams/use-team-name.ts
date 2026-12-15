"use client";

import { loadTeams } from "@/lib/api/teams";
import { useResource } from "@/lib/hooks/use-resource";

/**
 * The team's name, or undefined while loading, on failure or if it isn't one of
 * mine. It only labels the page, so there is nothing to retry or report.
 */
export function useTeamName(teamId: string): string | undefined {
  const teams = useResource(loadTeams);
  if (teams.status !== "ready") return undefined;
  return teams.data.items.find((team) => team.id === teamId)?.name;
}
