import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next, Literata } from "next/font/google";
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
  title: { default: "Bugside Manner", template: "%s | Bugside Manner" },
  description: "Bugside Manner investigates a client's message and reports the likely cause.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${atkinson.variable} ${literata.variable}`}>
      <body>{children}</body>
    </html>
  );
}
