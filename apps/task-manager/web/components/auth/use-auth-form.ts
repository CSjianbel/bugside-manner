"use client";

import { ApiAuthResponse } from "@task-manager/shared/contracts";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { ApiError, apiFetch } from "@/lib/api/client";
import { describeError } from "@/lib/api/describe-error";
import { safeNextPath } from "@/lib/session/next-path";

// The address bar only changes through navigation, which remounts the form.
const noSubscription = () => () => {};
const currentSearch = () => window.location.search;
const nextFrom = (search: string) => new URLSearchParams(search).get("next");

/**
 * Login and register differ only in their fields and endpoint.
 *
 * `?next=` is read from the address bar rather than `useSearchParams`, which
 * would force a Suspense fallback and leave the first HTML without a form.
 */
export function useAuthForm(path: string, fields: readonly string[]) {
  const router = useRouter();
  // "" on the server and during hydration, so the form renders in the first HTML.
  const search = useSyncExternalStore(noSubscription, currentSearch, () => "");
  const formRef = useRef<HTMLFormElement>(null);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string>();

  // Move to the first field that needs fixing.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [fieldErrors]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A ref, not state: a second submit can arrive before the next render.
    if (busy.current) return;
    busy.current = true;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setFieldErrors({});
    setFormError(undefined);

    try {
      await apiFetch(path, { method: "POST", body, schema: ApiAuthResponse });
      // Stay pending while the next screen loads.
      router.replace(safeNextPath(nextFrom(window.location.search)));
    } catch (error) {
      const errors = error instanceof ApiError ? error.fieldErrors : {};
      if (fields.some((field) => errors[field]?.length)) setFieldErrors(errors);
      else setFormError(describeError(error));
      busy.current = false;
      setPending(false);
    }
  }

  /** Carries `next` across to the other auth screen. */
  const linkTo = (page: "/login" | "/register") => {
    const next = nextFrom(search);
    return next ? `${page}?next=${encodeURIComponent(safeNextPath(next))}` : page;
  };

  return { formRef, onSubmit, pending, fieldErrors, formError, linkTo };
}
