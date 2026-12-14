import { describe, expect, it } from "vitest";
import { mysqlAs } from "./helpers.js";

// Same defaults as docker-compose.yml.
const logins = [
  {
    login: "users_svc",
    schema: "users_db",
    password: process.env.USERS_DB_PASSWORD ?? "users_dev_pw",
  },
  {
    login: "tasks_svc",
    schema: "tasks_db",
    password: process.env.TASKS_DB_PASSWORD ?? "tasks_dev_pw",
  },
  {
    login: "notify_svc",
    schema: "notify_db",
    password: process.env.NOTIFY_DB_PASSWORD ?? "notify_dev_pw",
  },
];

describe("database isolation", () => {
  for (const { login, schema, password } of logins) {
    it(`${login} can use ${schema}`, async () => {
      await expect(mysqlAs(login, password, `USE ${schema}; SELECT 1;`)).resolves.toBeDefined();
    });

    for (const other of logins.filter((l) => l.schema !== schema)) {
      it(`${login} is denied access to ${other.schema}`, async () => {
        await expect(mysqlAs(login, password, `USE ${other.schema};`)).rejects.toMatchObject({
          stderr: expect.stringContaining("Access denied"),
        });
      });
    }
  }
});
