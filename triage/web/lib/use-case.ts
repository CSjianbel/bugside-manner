"use client";

import type { CaseView } from "@triage/server/contracts";
import { useCallback, useEffect, useState } from "react";
import { ApiError, describeError, followCase, loadCase, retryCase } from "./api";

type Problem = { message: string; canTryAgain: boolean };

/** Loads a case and follows it live for as long as it is running. */
export function useCase(id: string) {
  const [view, setView] = useState<CaseView>();
  const [problem, setProblem] = useState<Problem>();
  const [attempt, setAttempt] = useState(0);
  const [connected, setConnected] = useState(true);
  const [retry, setRetry] = useState<{ pending: boolean; error?: string }>({ pending: false });

  useEffect(() => {
    let stale = false;
    loadCase(id).then(
      (loaded) => {
        if (!stale) setView(loaded);
      },
      (error: unknown) => {
        if (stale) return;
        const missing = error instanceof ApiError && error.status === 404;
        setProblem({ message: describeError(error), canTryAgain: !missing });
      },
    );
    return () => {
      stale = true;
    };
  }, [id, attempt]);

  const running = view?.status === "running";
  useEffect(() => {
    if (!running) return;
    return followCase(id, {
      onChange: setView,
      onConnection: setConnected,
      onLost: () => setProblem({ message: "Live updates stopped.", canTryAgain: true }),
    });
    // `attempt` reopens the stream when the engineer tries again.
  }, [id, running, attempt]);

  const reload = useCallback(() => {
    setProblem(undefined);
    setConnected(true);
    setAttempt((n) => n + 1);
  }, []);

  const startRetry = useCallback(async () => {
    setRetry({ pending: true });
    try {
      setView(await retryCase(id));
      setConnected(true);
      setRetry({ pending: false });
    } catch (error) {
      setRetry({ pending: false, error: describeError(error) });
    }
  }, [id]);

  return { view, problem, reload, connected, retry: { ...retry, start: startRetry } };
}
