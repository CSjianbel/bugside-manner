"use client";

import { useLayoutEffect, useRef } from "react";

interface TitleFieldProps {
  value: string;
  errors?: string[];
  maxLength: number;
  onChange: (value: string) => void;
  onBlur: () => void;
}

/**
 * The task's title, set as the sheet's heading. A title is one line of text, but
 * a long one must wrap to be read, so this is a textarea that grows to fit and
 * never holds a line break.
 */
export function TitleField({ value, errors, maxLength, onChange, onBlur }: TitleFieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const invalid = Boolean(errors?.length);

  // For browsers without `field-sizing: content`.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element || (typeof CSS !== "undefined" && CSS.supports("field-sizing", "content"))) return;
    element.style.height = "auto";
    // scrollHeight leaves out the border.
    element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
  }, [value, invalid]);

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="task-title" className="sr-only">
        Title
      </label>
      <textarea
        ref={field}
        id="task-title"
        rows={1}
        maxLength={maxLength}
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? "task-title-error" : undefined}
        onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, " "))}
        onBlur={onBlur}
        onKeyDown={(event) => {
          // Enter saves, except while an input method is still composing.
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        className="field-sizing-content w-full resize-none overflow-hidden rounded-field border border-transparent bg-paper py-1 font-display text-sheet break-words text-ink hover:border-b-control aria-invalid:border-2 aria-invalid:border-brick"
      />
      {invalid && (
        <p id="task-title-error" className="text-meta font-medium text-brick">
          {errors!.join(". ")}
        </p>
      )}
    </div>
  );
}
