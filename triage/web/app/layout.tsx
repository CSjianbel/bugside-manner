import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next, Literata } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-atkinson",
  // Next has no metrics for this font, so it can't size a fallback to match.
  adjustFontFallback: false,
});
const literata = Literata({ subsets: ["latin"], variable: "--font-literata" });

export const metadata: Metadata = {
  title: { default: "Support triage", template: "%s | Support triage" },
  description: "Paste a client's message and get a first investigation.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${atkinson.variable} ${literata.variable}`}>
      <body className="mx-auto max-w-6xl px-5 pb-20 sm:px-8">
        <header className="py-6">
          <Link href="/" className="font-semibold underline-offset-4 hover:underline">
            Support triage
          </Link>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
