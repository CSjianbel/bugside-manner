import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";

// One shell for all signed-in routes, so it isn't reloaded between pages.
export default function SignedInLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
