import type { Metadata } from "next";
import { TeamMembersView } from "@/components/teams/team-members-view";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  // Keyed so another team never shows this one's list or half-typed email.
  return <TeamMembersView key={teamId} teamId={teamId} />;
}
