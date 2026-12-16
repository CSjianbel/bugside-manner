import { Router, type RequestHandler } from "express";
import {
  AddMemberBody,
  CreateTeamBody,
  TeamListResponse,
  TeamMemberListResponse,
  TeamMemberResponse,
  TeamParams,
  TeamResponse,
  type ApiTeamListResponse,
  type ApiTeamMemberListResponse,
  type ApiTeamMemberResponse,
  type ApiTeamResponse,
  type Logger,
  type ServiceClient,
} from "@task-manager/shared";
import { parseUpstream } from "../upstream-errors.js";
import { parseInput } from "../validate.js";

export type TeamRouteDeps = {
  log: Logger;
  users: ServiceClient;
  requireSession: RequestHandler[];
};

export function teamRoutes({ log, users, requireSession }: TeamRouteDeps): Router {
  const router = Router();

  router.get("/api/teams", ...requireSession, async (_req, res) => {
    // No query string is forwarded: the list is always the caller's own teams.
    const path = "/teams";
    const teams = parseUpstream(TeamListResponse, await users.get(path), {
      service: "users",
      method: "GET",
      path,
    });
    res.json(teams satisfies ApiTeamListResponse);
  });

  router.post("/api/teams", ...requireSession, async (req, res) => {
    const input = parseInput(CreateTeamBody, req.body);
    const path = "/teams";
    const team = parseUpstream(TeamResponse, await users.post(path, input), {
      service: "users",
      method: "POST",
      path,
    });
    log.info({ teamId: team.id }, "team created");
    res.status(201).json(team satisfies ApiTeamResponse);
  });

  router.get("/api/teams/:teamId/members", ...requireSession, async (req, res) => {
    // Validated before it goes into the upstream path.
    const { teamId } = parseInput(TeamParams, req.params);
    const path = `/teams/${teamId}/members`;
    const members = parseUpstream(TeamMemberListResponse, await users.get(path), {
      service: "users",
      method: "GET",
      path,
    });
    res.json(members satisfies ApiTeamMemberListResponse);
  });

  router.post("/api/teams/:teamId/members", ...requireSession, async (req, res) => {
    const { teamId } = parseInput(TeamParams, req.params);
    const input = parseInput(AddMemberBody, req.body);
    const path = `/teams/${teamId}/members`;
    const member = parseUpstream(TeamMemberResponse, await users.post(path, input), {
      service: "users",
      method: "POST",
      path,
    });
    log.info({ teamId, userId: member.userId }, "member added");
    res.status(201).json(member satisfies ApiTeamMemberResponse);
  });

  return router;
}
