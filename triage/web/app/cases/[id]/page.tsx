import type { Metadata } from "next";
import { CasePage } from "@/components/case-page";

export const metadata: Metadata = { title: "Case" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The key starts afresh when moving from one case to another.
  return <CasePage key={id} id={id} />;
}
