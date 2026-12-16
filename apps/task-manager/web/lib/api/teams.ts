import { ApiTeamListResponse } from "@task-manager/shared/contracts";
import { apiFetch } from "./client";

/** The caller's teams. There is no single-team endpoint, so one team is found in this list. */
export const loadTeams = () => apiFetch("/api/teams", { schema: ApiTeamListResponse });
