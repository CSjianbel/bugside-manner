"use client";

import type { CaseView } from "@triage/server/contracts";
import { useCallback, useEffect, useState } from "react";
import { ApiError, describeError, followCase, loadCase, retryCase } from "./api";

type Problem = { message: string; canTryAgain: boolean };

let handedOver: CaseView | undefined;

/**
 * Gives the page of a new case what the form already has, so it can show the
 * case at once. That is also what lets the form turn into the case: a page that
 * is still loading has nothing to turn into.
 */
export function handOver(view: CaseView) {
  handedOver = view;
}

/** Loads a case and follows it live for as long as it is running. */
export function useCase(id: string) {
  const [opened] = useState(() => (handedOver?.id === id ? handedOver : undefined));
  const [view, setView] = useState(opened);
  const [problem, setProblem] = useState<Problem>();
  const [attempt, setAttempt] = useState(0);
  const [connected, setConnected] = useState(true);
  const [retry, setRetry] = useState<{ pending: boolean; error?: string }>({ pending: false });

  // Only for the page it was meant for: later the case will have moved on.
  useEffect(() => {
    handedOver = undefined;
  }, []);

  useEffect(() => {
    // Already here. Loading it again could bring back an older state than the live one.
    if (opened && attempt === 0) return;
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
  }, [id, attempt, opened]);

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
