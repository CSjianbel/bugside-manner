import type { Metadata } from "next";
import { Shell } from "@/components/shell";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <Shell title="There is nothing at this address" newCase>
      <p className="text-lg text-mist">Check the link, or start a new case.</p>
    </Shell>
  );
}
