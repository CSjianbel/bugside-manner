/**
 * Shared fakes and fixtures for the tasks service tests. Nothing here touches the
 * network: users and notify are fake `ServiceClient`s that record their calls.
 * All names and emails are made up.
 */
import { randomUUID } from "node:crypto";
import {
  createLogger,
  ServiceCallError,
  type ServiceClient,
  type TeamMemberResponse,
} from "@task-manager/shared";
import { createApp } from "../src/app.js";
import { createPrisma, type PrismaClient } from "../src/db.js";

export type RecordedCall = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  body?: unknown;
};

export type FakeClient = { client: ServiceClient; calls: RecordedCall[] };

type Handler = (call: RecordedCall) => unknown;

/** A `ServiceClient` that records every call and answers with `handler` (which may throw). */
export function fakeClient(handler: Handler): FakeClient {
  const calls: RecordedCall[] = [];
  async function run<T>(call: RecordedCall): Promise<T> {
    calls.push(call);
    return (await handler(call)) as T;
  }
  return {
    calls,
    client: {
      get: (path) => run({ method: "GET", path }),
      post: (path, body) => run({ method: "POST", path, body }),
      patch: (path, body) => run({ method: "PATCH", path, body }),
      delete: (path) => run({ method: "DELETE", path }),
    },
  };
}

export function memberFixture(
  teamId: string,
  userId: string,
  overrides: Partial<TeamMemberResponse> = {},
): TeamMemberResponse {
  return {
    teamId,
    userId,
    name: "Robin Fictional",
    email: "robin.fictional@example.test",
    role: "MEMBER",
    joinedAt: "2026-01-05T08:00:00.000Z",
    ...overrides,
  };
}

const MEMBERSHIP_PATH = /^\/teams\/([^/?]+)\/members\/([^/?]+)$/;

export function membershipPath(teamId: string, userId: string) {
  return `/teams/${teamId}/members/${userId}`;
}

/** The users service: knows exactly the given members and answers 404 for anyone else. */
export function fakeUsers(members: TeamMemberResponse[] = []): FakeClient {
  return fakeClient(({ method, path }) => {
    const match = MEMBERSHIP_PATH.exec(path);
    const member =
      method === "GET" && match
        ? members.find((m) => m.teamId === match[1] && m.userId === match[2])
        : undefined;
    if (member) return member;
    throw new ServiceCallError("users", method, path, 404, {
      error: { code: "NOT_FOUND", message: "Member not found" },
    });
  });
}

/** A users service that fails every call. `undefined` status means a timeout or network error. */
export function brokenUsers(status: number | undefined): FakeClient {
  return fakeClient(({ method, path }) => {
    const body = status ? { error: { code: "INTERNAL", message: "boom" } } : undefined;
    throw new ServiceCallError("users", method, path, status, body);
  });
}

/** A notify service that accepts everything. */
export function fakeNotify(): FakeClient {
  return fakeClient(() => ({}));
}

let prisma: PrismaClient | undefined;

/** One client per test file, on the test database. */
export function testPrisma(): PrismaClient {
  prisma ??= createPrisma(process.env.DATABASE_URL ?? "");
  return prisma;
}

const teamIds: string[] = [];

/** A random team ID that `cleanUp` will remove the tasks of. */
export function newTeamId() {
  const id = randomUUID();
  teamIds.push(id);
  return id;
}

/** Deletes only the tasks of teams made by `newTeamId`, and their history, then disconnects. */
export async function cleanUp() {
  if (!prisma) return;
  await prisma.taskHistory.deleteMany({ where: { task: { teamId: { in: teamIds } } } });
  await prisma.task.deleteMany({ where: { teamId: { in: teamIds } } });
  await prisma.$disconnect();
  prisma = undefined;
}

export function buildApp(
  options: {
    users?: ServiceClient;
    notify?: ServiceClient;
    log?: ReturnType<typeof createLogger>;
  } = {},
) {
  const db = testPrisma();
  return createApp({
    log: options.log ?? createLogger("tasks"),
    checkDb: async () => {},
    prisma: db,
    users: options.users ?? fakeUsers().client,
    notify: options.notify ?? fakeNotify().client,
  });
}

/** A team with one member (the caller), an app that knows about it, and the fakes. */
export function setupTeam() {
  const teamId = newTeamId();
  const callerId = randomUUID();
  const users = fakeUsers([memberFixture(teamId, callerId)]);
  const notify = fakeNotify();
  const app = buildApp({ users: users.client, notify: notify.client });
  return { app, teamId, callerId, users, notify };
}
