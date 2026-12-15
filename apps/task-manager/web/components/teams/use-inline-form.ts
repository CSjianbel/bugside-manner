"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ApiError } from "@/lib/api/client";
import { describeError } from "@/lib/api/describe-error";

type Checked<Body> = { ok: true; body: Body } | { ok: false; message: string };

interface InlineFormOptions<Body, Result> {
  /** Name of the one input, as the API names it in `details.fieldErrors`. */
  field: string;
  /** Checks what was typed before anything is sent. */
  check: (value: string) => Checked<Body>;
  /** A new attempt has begun, valid or not: drop what was said about the last one. */
  onStart: () => void;
  send: (body: Body) => Promise<Result>;
  onDone: (result: Result) => void;
}

/**
 * A one-field form that posts and reports the result: the team name and the
 * member email forms differ only in what they check and where they send it.
 * Mistakes in the field show on the field; anything else shows for the form.
 */
export function useInlineForm<Body, Result>({
  field,
  check,
  onStart,
  send,
  onDone,
}: InlineFormOptions<Body, Result>) {
  const formRef = useRef<HTMLFormElement>(null);
  const busy = useRef(false);
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [formError, setFormError] = useState<string>();

  // Move to the field when it needs fixing.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [fieldErrors]);

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    setValue(event.target.value);
    setFieldErrors([]);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A ref, not state: a second submit can arrive before the next render.
    if (busy.current) return;
    onStart();
    setFormError(undefined);

    const checked = check(value);
    if (!checked.ok) {
      setFieldErrors([checked.message]);
      return;
    }

    busy.current = true;
    setPending(true);
    setFieldErrors([]);
    try {
      const result = await send(checked.body);
      setValue("");
      onDone(result);
      // Ready for the next one; the button has just stopped being busy.
      formRef.current?.querySelector("input")?.focus();
    } catch (error) {
      const own = error instanceof ApiError ? error.fieldErrors[field] : undefined;
      if (own?.length) setFieldErrors(own);
      else setFormError(describeError(error));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return { formRef, value, onChange, onSubmit, pending, fieldErrors, formError };
}
