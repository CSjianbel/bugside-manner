import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  // LoginForm reads ?next=, which needs a Suspense boundary on a static page.
  return (
    <Suspense fallback={<p role="status">Loading</p>}>
      <LoginForm />
    </Suspense>
  );
}
