"use client";

import type { ApiMeResponse } from "@task-manager/shared/contracts";
import { createContext, useContext } from "react";

export const MeContext = createContext<ApiMeResponse | null>(null);

/** The signed-in user. Only for components rendered inside `AppShell`. */
export function useMe(): ApiMeResponse {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe() must be used inside AppShell");
  return me;
}
