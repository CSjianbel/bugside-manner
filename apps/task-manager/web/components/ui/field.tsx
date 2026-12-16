import { useId, type InputHTMLAttributes } from "react";

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  errors?: string[];
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim();

/** A labelled input whose hint and errors are announced with it. */
export function TextField({ label, hint, errors, ...props }: TextFieldProps) {
  const id = useId();
  const invalid = Boolean(errors?.length);
  // "At least 8 characters" under "Use at least 8 characters" says it twice.
  const showHint = hint && !errors?.some((error) => plain(error).includes(plain(hint)));
  const hintId = showHint ? `${id}-hint` : undefined;
  const errorId = invalid ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-display text-ui font-semibold">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="h-11 w-full rounded-field border border-control bg-paper px-3 text-body text-ink aria-invalid:border-2 aria-invalid:border-brick"
        {...props}
      />
      {invalid && (
        <p id={errorId} className="text-meta font-medium text-brick">
          {errors!.join(". ")}
        </p>
      )}
      {showHint && (
        <p id={hintId} className="text-meta text-graphite">
          {hint}
        </p>
      )}
    </div>
  );
}
