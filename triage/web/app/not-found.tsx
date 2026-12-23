import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <>
      <h1 className="pt-6 text-title font-semibold">There is nothing at this address</h1>
      <Link href="/" className="mt-4 inline-block underline underline-offset-4">
        Paste a client&apos;s message
      </Link>
    </>
  );
}
