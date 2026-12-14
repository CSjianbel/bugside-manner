/** Sanity check: the test setup itself works, independent of app code. */
import { LoginBody } from "@task-manager/shared/contracts";
import { describe, expect, it } from "vitest";
import { ada, fakeGateway, json } from "./helpers/api";

describe("test setup", () => {
  it("has a DOM, jest-dom matchers, the shared contracts and the fake gateway", async () => {
    document.body.innerHTML = "<button disabled>Hello</button>";
    expect(document.querySelector("button")).toBeDisabled();

    expect(LoginBody.parse({ email: " ADA@example.test ", password: "x" }).email).toBe(ada.email);

    const gateway = fakeGateway({ "GET /api/me": () => json(200, ada) });
    const response = await fetch("http://localhost:4000/api/me");
    await expect(response.json()).resolves.toEqual(ada);
    expect(gateway.callsTo("GET /api/me")).toHaveLength(1);
    document.body.innerHTML = "";
  });
});
