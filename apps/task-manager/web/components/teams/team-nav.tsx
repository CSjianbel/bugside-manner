import { clsx } from "clsx";
import Link from "next/link";

/** The way around one team, the same on each of its pages. */
export function TeamNav({ teamId, current }: { teamId: string; current: "board" | "members" }) {
  const team = `/teams/${encodeURIComponent(teamId)}`;
  const links = [
    { key: "teams", label: "All teams", href: "/teams" },
    { key: "board", label: "Board", href: team },
    { key: "members", label: "Members", href: `${team}/members` },
  ];

  return (
    <nav aria-label="Team" className="flex flex-wrap gap-x-6 gap-y-2 text-ui">
      {links.map((link) => (
        <Link
          key={link.key}
          href={link.href}
          aria-current={link.key === current ? "page" : undefined}
          // Where you are is plain heavy text; the places you can go are underlined.
          className={clsx("link rounded-field", link.key === current && "no-underline")}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
