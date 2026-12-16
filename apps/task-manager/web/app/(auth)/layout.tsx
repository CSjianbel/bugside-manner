import type { ReactNode } from "react";
import { HandoffScene } from "@/components/auth/handoff-scene";
import { Logo } from "@/components/ui/logo";

// The layout persists between login and register, so the handoff plays once.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <aside className="hidden flex-col justify-between gap-12 overflow-hidden bg-ink p-12 text-paper lg:flex xl:p-16">
        <Logo />
        <div className="flex flex-col gap-12">
          <p className="max-w-lg font-display text-hero text-balance">
            Hand it over. They&apos;ll see it arrive.
          </p>
          <HandoffScene />
        </div>
        <p className="max-w-sm text-ui font-normal text-paper/75">
          Assign a task to a teammate and they hear about it straight away.
        </p>
      </aside>

      <div className="bg-paper px-5 py-6 sm:px-12">
        {/* One column for logo and form, so they line up between sm and lg. */}
        <div className="mx-auto flex min-h-full w-full max-w-sm flex-col">
          <div className="lg:hidden">
            <Logo />
          </div>
          <main className="my-auto py-10">{children}</main>
        </div>
      </div>
    </div>
  );
}
