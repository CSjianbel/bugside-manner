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
          <p className="max-w-lg font-display text-5xl leading-[1.08] font-semibold tracking-tight text-balance">
            Hand it over, and know it landed.
          </p>
          <HandoffScene />
        </div>
        <p className="max-w-sm text-[0.9375rem] text-paper/75">
          Assign a task to a teammate and they hear about it straight away.
        </p>
      </aside>

      <div className="flex flex-col bg-paper px-5 py-6 sm:px-12">
        <div className="lg:hidden">
          <Logo />
        </div>
        <main className="my-auto w-full max-w-sm py-10 sm:mx-auto">{children}</main>
      </div>
    </div>
  );
}
