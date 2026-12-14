import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { UserListResponse, UserResponse } from "@task-manager/shared";
import { buildTestApp, expectError, expectValidationFailed } from "./helpers/app.js";
import { createTestPrisma, resetDb } from "./helpers/db.js";

const prisma = createTestPrisma();
const { app } = buildTestApp(prisma);

beforeEach(() => resetDb(prisma));
afterAll(() => prisma.$disconnect());

/** Lookups never check passwords, so rows are inserted directly with a fake hash. */
const FAKE_HASH = "not-a-real-password-hash";

/** Inserts a user and returns it in the shape the API should answer with. */
async function createUser(name: string): Promise<UserResponse> {
  const user = await prisma.user.create({
    data: {
      email: `${name.toLowerCase().replaceAll(" ", ".")}@example.test`,
      name,
      passwordHash: FAKE_HASH,
    },
  });
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  };
}

/** A request as the gateway would forward it for a signed-in caller. */
function get(path: string, callerId: string = randomUUID()) {
  return request(app).get(path).set("x-user-id", callerId);
}

/** The batch items, checked against the strict contract and sorted (order isn't guaranteed). */
function itemsById(res: request.Response): UserResponse[] {
  expect(res.status, res.text).toBe(200);
  expect(Object.keys(res.body as object)).toEqual(["items"]);
  return sortById(UserListResponse.parse(res.body).items);
}

function sortById(users: UserResponse[]): UserResponse[] {
  return [...users].sort((a, b) => a.id.localeCompare(b.id));
}

describe("GET /users/:id", () => {
  it("returns any user to any caller, without the password hash", async () => {
    const caller = await createUser("Robin Vale");
    const other = await createUser("Sam Okafor");

    const res = await get(`/users/${other.id}`, caller.id);

    expect(res.status, res.text).toBe(200);
    expect(UserResponse.parse(res.body)).toEqual(other);
    expect(res.text).not.toContain(FAKE_HASH);
  });

  it("answers 401 without x-user-id", async () => {
    const user = await createUser("Robin Vale");

    const res = await request(app).get(`/users/${user.id}`);

    expectError(res, 401, "UNAUTHENTICATED");
  });

  it("answers 400 for an id that is not a UUID", async () => {
    const res = await get("/users/not-a-uuid");

    expectValidationFailed(res, ["id"]);
  });

  // Authentication comes first, so an unidentified caller learns nothing about the input.
  it("answers 401, not 400, without x-user-id for an id that is not a UUID", async () => {
    const res = await request(app).get("/users/not-a-uuid");

    expectError(res, 401, "UNAUTHENTICATED");
  });

  it("answers 401 for an empty x-user-id", async () => {
    const user = await createUser("Robin Vale");

    const res = await get(`/users/${user.id}`, "");

    expectError(res, 401, "UNAUTHENTICATED");
  });

  it("answers 404 for a user that does not exist", async () => {
    const user = await createUser("Robin Vale");
    // Proves the route exists, so the 404 below isn't just the unknown-route one.
    expect((await get(`/users/${user.id}`)).status).toBe(200);

    const res = await get(`/users/${randomUUID()}`);

    expectError(res, 404, "NOT_FOUND");
  });
});

describe("GET /users?ids=", () => {
  it("returns exactly the requested users, without password hashes", async () => {
    const robin = await createUser("Robin Vale");
    const sam = await createUser("Sam Okafor");
    await createUser("Kit Moreno"); // not requested

    const res = await get(`/users?ids=${robin.id},${sam.id}`);

    expect(itemsById(res)).toEqual(sortById([robin, sam]));
    expect(res.text).not.toContain(FAKE_HASH);
  });

  it("leaves out unknown ids", async () => {
    const robin = await createUser("Robin Vale");

    const res = await get(`/users?ids=${randomUUID()},${robin.id}`);

    expect(itemsById(res)).toEqual([robin]);
  });

  it("returns an empty list when no id is known", async () => {
    await createUser("Robin Vale");

    const res = await get(`/users?ids=${randomUUID()}`);

    expect(itemsById(res)).toEqual([]);
  });

  it("returns a repeated id only once", async () => {
    const robin = await createUser("Robin Vale");

    const res = await get(`/users?ids=${robin.id},${robin.id}`);

    expect(itemsById(res)).toEqual([robin]);
  });

  it("accepts encoded commas and spaces around ids, and ignores other parameters", async () => {
    const robin = await createUser("Robin Vale");
    const sam = await createUser("Sam Okafor");

    const res = await get(`/users?ids=%20${robin.id}%20%2C%20${sam.id}&other=1`);

    expect(itemsById(res)).toEqual(sortById([robin, sam]));
  });

  it("answers 401, not 400, without x-user-id and without ids", async () => {
    const res = await request(app).get("/users");

    expectError(res, 401, "UNAUTHENTICATED");
  });

  it("applies the limit of 100 after removing duplicates", async () => {
    const ids = Array.from({ length: 100 }, () => randomUUID());
    await prisma.user.createMany({
      data: ids.map((id, i) => ({
        id,
        email: `member${i}@example.test`,
        name: `Member ${i}`,
        passwordHash: FAKE_HASH,
      })),
    });

    // 101 entries, 100 distinct.
    const res = await get(`/users?ids=${[...ids, ids[0]].join(",")}`);

    expect(
      itemsById(res)
        .map((u) => u.id)
        .sort(),
    ).toEqual([...ids].sort());
  });

  it("answers 400 for more than 100 distinct ids", async () => {
    const ids = Array.from({ length: 101 }, () => randomUUID());

    const res = await get(`/users?ids=${ids.join(",")}`);

    expectValidationFailed(res, ["ids"]);
  });

  const id = randomUUID();
  it.each([
    ["ids is missing", "/users"],
    ["ids is empty", "/users?ids="],
    ["one id is not a UUID", `/users?ids=${id},not-a-uuid`],
    ["there is a trailing comma", `/users?ids=${id},`],
    ["ids is repeated instead of comma-separated", `/users?ids=${id}&ids=${id}`],
  ])("answers 400 when %s", async (_case, path) => {
    const res = await get(path);

    expectValidationFailed(res, ["ids"]);
  });

  it("answers 401 without x-user-id", async () => {
    const user = await createUser("Robin Vale");

    const res = await request(app).get(`/users?ids=${user.id}`);

    expectError(res, 401, "UNAUTHENTICATED");
  });
});
