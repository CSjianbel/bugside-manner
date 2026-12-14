"use client";

import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { useAuthForm } from "./use-auth-form";

const FIELDS = ["name", "email", "password"] as const;

export function RegisterForm() {
  const { formRef, onSubmit, pending, fieldErrors, formError, linkTo } = useAuthForm(
    "/api/auth/register",
    FIELDS,
  );

  return (
    <>
      <h1 className="font-display text-4xl font-bold tracking-tight">Create your account</h1>
      <p className="mt-2 text-graphite">Then set up a team and start handing out work.</p>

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
          label="Your name"
          name="name"
          autoComplete="name"
          hint="Teammates see this on the tasks you share."
          errors={fieldErrors.name}
        />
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
          autoComplete="new-password"
          hint="At least 8 characters."
          errors={fieldErrors.password}
        />
        <Button type="submit" pending={pending} className="mt-1">
          {pending ? "Creating account" : "Create account"}
        </Button>
      </form>

      <p className="mt-6 text-[0.9375rem] text-graphite">
        Already have an account?{" "}
        <Link href={linkTo("/login")} className="link">
          Log in
        </Link>
      </p>
    </>
  );
}
