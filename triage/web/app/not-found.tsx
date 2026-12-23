import type { Metadata } from "next";
import { Split } from "@/components/split";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <Split title="There is nothing at this address" newCase>
      <p className="text-lead font-semibold">Check the link, or start a new case.</p>
    </Split>
  );
}
