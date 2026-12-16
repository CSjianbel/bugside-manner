import type { Metadata } from "next";
import { Suspense } from "react";
import { TeamBoard } from "@/components/board/team-board";

export const metadata: Metadata = { title: "Team board" };

export default async function TeamBoardPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  return (
    // The board reads ?task= from the URL, which needs a boundary.
    <Suspense>
      <TeamBoard key={teamId} teamId={teamId} />
    </Suspense>
  );
}
