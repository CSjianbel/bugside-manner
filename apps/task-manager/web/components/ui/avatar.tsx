import { clsx } from "clsx";

// All dark enough for white text (AA), and none of them marigold or brick,
// which carry meaning elsewhere.
const TONES = ["bg-ink", "bg-pine", "bg-slate", "bg-plum"];

export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** Initials on a colour that stays the same for the same name. Decorative: name the person nearby. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const hash = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return (
    <span
      aria-hidden="true"
      className={clsx(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full font-display text-xs font-semibold text-white",
        TONES[hash % TONES.length],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
