import type { Metadata } from "next";
import { TeamBoardPlaceholder } from "@/components/teams/team-board-placeholder";

export const metadata: Metadata = { title: "Team board" };

/** Placeholder: slice 3 replaces this page with the team board. */
export default async function TeamBoardPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  return <TeamBoardPlaceholder key={teamId} teamId={teamId} />;
}
