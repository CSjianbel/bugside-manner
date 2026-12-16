"use client";

import { loadTeams } from "@/lib/api/teams";
import { useResource } from "@/lib/hooks/use-resource";

/**
 * The team's name: undefined while loading, null on failure or if it isn't one
 * of mine. It only labels the page, so there is nothing to retry or report.
 */
export function useTeamName(teamId: string): string | null | undefined {
  const teams = useResource(loadTeams);
  if (teams.status === "loading") return undefined;
  if (teams.status === "error") return null;
  return teams.data.items.find((team) => team.id === teamId)?.name ?? null;
}
