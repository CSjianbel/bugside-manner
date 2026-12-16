/** Edge cases for slice 2. All data is made up. */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CreateTeamForm } from "@/components/teams/create-team-form";
import { TeamsScreen } from "@/components/teams/teams-screen";
import { initials } from "@/components/ui/avatar";
import { deferred, fakeGateway, json } from "./helpers/api";
import { team, TEAM_ID } from "./helpers/teams";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

const OTHER_ID = "7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3928";
const nameInput = () => screen.getByRole("textbox", { name: /team name/i });
const createButton = () => screen.getByRole("button", { name: /creat(e|ing).*team/i });
const politeText = () => document.querySelector('[aria-live="polite"]')?.textContent;

describe("initials with unicode names", () => {
  it.each([
    ["Zoë Ångström", "ZÅ"],
    ["李 雷", "李雷"],
    ["Bo 🚀", "B🚀"],
    ["𝒜da Fixture", "𝒜F"],
  ])("never splits a character in %s", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});

describe("creating teams", () => {
  it("sends one request for two submits in the same tick", async () => {
    const pending = deferred();
    const gateway = fakeGateway({ "POST /api/teams": () => pending.promise });
    render(<CreateTeamForm onCreated={vi.fn()} />);
    await userEvent.setup().type(nameInput(), "Night owls");
    const form = nameInput().closest("form")!;

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(gateway.callsTo("POST /api/teams")).toHaveLength(1);
    pending.resolve(json(201, team(TEAM_ID, "Night owls")));
    await waitFor(() => expect(politeText()).toContain("Night owls"));
  });

  it("keeps the note and focus through the first team, then shows only the latest", async () => {
    const gateway = fakeGateway({
      "GET /api/teams": () => json(200, { items: [] }),
      "POST /api/teams": () => json(201, team(TEAM_ID, "Équipe 🚀")),
    });
    render(<TeamsScreen />);
    const user = userEvent.setup();
    await screen.findByText(/first team/i);

    await user.type(nameInput(), "Équipe 🚀");
    await user.click(createButton());
    await screen.findByRole("link", { name: "Équipe 🚀" });
    expect(politeText()).toContain("Équipe 🚀");
    await waitFor(() => expect(nameInput()).toHaveFocus());

    gateway.routes["POST /api/teams"] = () => json(201, team(OTHER_ID, "Night owls"));
    await user.type(nameInput(), "Night owls");
    await user.click(createButton());

    await waitFor(() => expect(politeText()).toContain("Night owls"));
    expect(politeText()).not.toContain("Équipe");
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute(
      "href",
      `/teams/${OTHER_ID}`,
    );
  });
});
