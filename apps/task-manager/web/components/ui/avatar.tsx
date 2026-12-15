import { clsx } from "clsx";

// All dark enough for white text (AA). Pine, marigold and brick are left out on
// purpose: they mean done, attention and error, and a person isn't any of those.
const TONES = ["bg-ink", "bg-slate", "bg-plum", "bg-cocoa"];

const SIZES = {
  sm: "size-7 text-meta",
  md: "size-8 text-meta",
  lg: "size-10 text-ui",
} as const;

export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  // By code point: indexing a string would cut an emoji or "𝒜" in half.
  const letter = (word = "") => [...word][0] ?? "";
  const first = letter(words[0]);
  const last = words.length > 1 ? letter(words.at(-1)) : "";
  return (first + last).toUpperCase();
}

interface AvatarProps {
  name: string;
  size?: keyof typeof SIZES;
  className?: string;
}

/** Initials on a colour that stays the same for the same name. Decorative: name the person nearby. */
export function Avatar({ name, size = "md", className }: AvatarProps) {
  const hash = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return (
    <span
      aria-hidden="true"
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-display font-semibold text-white",
        SIZES[size],
        TONES[hash % TONES.length],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
