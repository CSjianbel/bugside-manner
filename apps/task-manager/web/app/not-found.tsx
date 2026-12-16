import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/ui/logo";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <Logo />
      <h1 className="mt-12 font-display text-page">We can&apos;t find that page</h1>
      <Link href="/teams" className="link mt-6 inline-block rounded-field">
        Go to your teams
      </Link>
    </main>
  );
}
