import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForm } from "@/components/auth/register-form";

export const metadata: Metadata = { title: "Create your account" };

export default function RegisterPage() {
  // RegisterForm reads ?next=, which needs a Suspense boundary on a static page.
  return (
    <Suspense fallback={<p role="status">Loading</p>}>
      <RegisterForm />
    </Suspense>
  );
}
