import type { Metadata } from "next";
import { IBM_Plex_Mono, Mona_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const mona = Mona_Sans({ subsets: ["latin"], axes: ["wdth"], variable: "--font-mona" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: "400", variable: "--font-plex-mono" });

export const metadata: Metadata = {
  title: { default: "Bugside Manner", template: "%s | Bugside Manner" },
  description: "Bugside Manner investigates a client's message and reports the likely cause.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${mona.variable} ${plexMono.variable}`}>
      <body>
        <main className="flex min-h-dvh flex-col">{children}</main>
      </body>
    </html>
  );
}
