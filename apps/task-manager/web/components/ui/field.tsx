import { useId, type InputHTMLAttributes } from "react";

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  errors?: string[];
}

/** A labelled input whose hint and errors are announced with it. */
export function TextField({ label, hint, errors, ...props }: TextFieldProps) {
  const id = useId();
  const invalid = Boolean(errors?.length);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = invalid ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-display text-[0.9375rem] font-semibold">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="h-11 w-full rounded-field border border-control bg-paper px-3 text-base text-ink aria-invalid:border-2 aria-invalid:border-brick"
        {...props}
      />
      {invalid && (
        <p id={errorId} className="text-sm font-medium text-brick">
          {errors!.join(". ")}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-sm text-graphite">
          {hint}
        </p>
      )}
    </div>
  );
}
