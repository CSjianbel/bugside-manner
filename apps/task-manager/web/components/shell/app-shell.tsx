"use client";

import { ApiMeResponse } from "@task-manager/shared/contracts";
import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { MotionConfig } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { ApiError, apiFetch } from "@/lib/api/client";
import { describeError } from "@/lib/api/describe-error";
import { useResource } from "@/lib/hooks/use-resource";
import { loginPath } from "@/lib/session/next-path";
import { onSessionExpired } from "@/lib/session/session-events";
import { MeContext } from "./me-context";
import { UserMenu } from "./user-menu";

const loadMe = () => apiFetch("/api/me", { schema: ApiMeResponse });

/**
 * The frame around every signed-in screen. Shows nothing private until the
 * gateway confirms who the user is, and sends them to login if it stops doing so.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  /** Set once we're on the way to /login, so later 401s don't redirect again. */
  const leaving = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logOutError, setLogOutError] = useState<string>();

  // Declared before the load below so that its 401 is heard too.
  useEffect(() => {
    leaving.current = false;
    return onSessionExpired(() => {
      if (leaving.current) return;
      leaving.current = true;
      router.replace(loginPath(window.location.pathname + window.location.search));
    });
  }, [router]);

  const me = useResource(loadMe);

  async function logOut() {
    setLoggingOut(true);
    setLogOutError(undefined);
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
      leaving.current = true;
      router.replace("/login");
    } catch (error) {
      setLogOutError(describeError(error));
      setLoggingOut(false);
    }
  }

  // A 401 is already redirecting; don't flash an error on the way out.
  const signedOut =
    me.status === "error" && me.error instanceof ApiError && me.error.status === 401;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-30 focus:rounded-control focus:bg-paper focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        <header className="border-b border-line bg-paper">
          <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
            <Link href="/teams" className="rounded-field">
              <Logo />
            </Link>
            {me.status === "ready" && (
              <div className="flex items-center gap-2">
                <NotificationBell />
                <UserMenu user={me.data} loggingOut={loggingOut} onLogOut={logOut} />
              </div>
            )}
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
          {logOutError && (
            <Alert
              className="mb-8"
              action={
                <Button variant="quiet" onClick={() => setLogOutError(undefined)}>
                  Dismiss
                </Button>
              }
            >
              You&apos;re still logged in. {logOutError}
            </Alert>
          )}

          {me.status === "ready" ? (
            <MeContext value={me.data}>{children}</MeContext>
          ) : me.status === "error" && !signedOut ? (
            <Alert
              className="max-w-xl"
              action={
                <Button variant="quiet" onClick={me.reload}>
                  Try again
                </Button>
              }
            >
              We couldn&apos;t load your account. {describeError(me.error)}
            </Alert>
          ) : (
            <p role="status" className="flex items-center gap-2.5 text-graphite">
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              Loading your workspace
            </p>
          )}
        </main>
      </div>
    </MotionConfig>
  );
}
