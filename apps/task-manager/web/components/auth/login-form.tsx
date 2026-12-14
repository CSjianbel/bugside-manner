"use client";

import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { useAuthForm } from "./use-auth-form";

const FIELDS = ["email", "password"] as const;

export function LoginForm() {
  const { formRef, onSubmit, pending, fieldErrors, formError, linkTo } = useAuthForm(
    "/api/auth/login",
    FIELDS,
  );

  return (
    <>
      <h1 className="font-display text-4xl font-bold tracking-tight">Log in</h1>
      <p className="mt-2 text-graphite">See what your team has passed to you.</p>

      {/* method="post" keeps the password out of the URL if submitted before hydration. */}
      <form
        ref={formRef}
        method="post"
        onSubmit={onSubmit}
        noValidate
        className="mt-8 flex flex-col gap-5"
      >
        {formError && <Alert>{formError}</Alert>}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          errors={fieldErrors.email}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          errors={fieldErrors.password}
        />
        <Button type="submit" pending={pending} className="mt-1">
          {pending ? "Logging in" : "Log in"}
        </Button>
      </form>

      <p className="mt-6 text-[0.9375rem] text-graphite">
        New here?{" "}
        <Link href={linkTo("/register")} className="link">
          Create an account
        </Link>
      </p>
    </>
  );
}
