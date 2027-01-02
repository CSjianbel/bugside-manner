import { useEffect, useState } from "react";

const SHOW_RESULT_MS = 1_500;

/** Copies a text, and says for a moment how that went. */
export function useCopy(text: string) {
  const [result, setResult] = useState<"Copied" | "Couldn't copy">();
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(undefined), SHOW_RESULT_MS);
    return () => clearTimeout(timer);
  }, [result]);

  const copy = () =>
    void navigator.clipboard.writeText(text).then(
      () => setResult("Copied"),
      () => setResult("Couldn't copy"),
    );
  return { copy, result };
}
