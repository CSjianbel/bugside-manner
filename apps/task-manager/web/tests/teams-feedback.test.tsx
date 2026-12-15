/**
 * Success feedback after creating a team or adding a member, and the members
 * page naming its team. All data is made up.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MeContext } from "@/components/shell/me-context";
import { AddMemberForm } from "@/components/teams/add-member-form";
import { CreateTeamForm } from "@/components/teams/create-team-form";
import { TeamMembersView } from "@/components/teams/team-members-view";
import { ada, apiError, fakeGateway, json } from "./helpers/api";
import { bo, member, memberList, team, TEAM_ID } from "./helpers/teams";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

const politeText = () => document.querySelector('[aria-live="polite"]')?.textContent;

describe("success announcements", () => {
  it("says which team was created, links to it and returns focus to the name", async () => {
    fakeGateway({ "POST /api/teams": () => json(201, team(TEAM_ID, "Night owls")) });
    render(<CreateTeamForm onCreated={vi.fn()} />);
    const user = userEvent.setup();
    const input = screen.getByRole("textbox", { name: /team name/i });
    expect(politeText()).toBe("");

    await user.type(input, "Night owls");
    await user.click(screen.getByRole("button", { name: /create team/i }));

    const link = await screen.findByRole("link", { name: "Open it" });
    expect(link).toHaveAttribute("href", `/teams/${TEAM_ID}`);
    expect(politeText()).toContain("Night owls");
    await waitFor(() => expect(input).toHaveFocus());
  });

  it("says who was added, and drops the message when the next try fails", async () => {
    const route = `POST /api/teams/${TEAM_ID}/members`;
    const gateway = fakeGateway({ [route]: () => json(201, member(bo, "MEMBER")) });
    render(<AddMemberForm teamId={TEAM_ID} onAdded={vi.fn()} />);
    const user = userEvent.setup();
    const input = screen.getByLabelText(/email/i, { selector: "input" });

    await user.type(input, bo.email);
    await user.click(screen.getByRole("button", { name: /add member/i }));

    await waitFor(() => expect(politeText()).toBe(`Added ${bo.name} to the team.`));
    expect(input).toHaveFocus();

    gateway.routes[route] = () => apiError(500, "INTERNAL", "Something went wrong");
    await user.type(input, "cy@example.test");
    await user.click(screen.getByRole("button", { name: /add member/i }));

    await screen.findByRole("alert");
    expect(politeText()).toBe("");
  });
});

describe("members page", () => {
  const members = `GET /api/teams/${TEAM_ID}/members`;
  const renderView = () =>
    render(
      <MeContext.Provider value={ada}>
        <TeamMembersView teamId={TEAM_ID} />
      </MeContext.Provider>,
    );

  it("names the team in the heading and links back to it", async () => {
    fakeGateway({
      "GET /api/teams": () => json(200, { items: [team(TEAM_ID, "Night owls")] }),
      [members]: () => json(200, memberList(member(ada, "OWNER"))),
    });
    renderView();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Members of Night owls" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Night owls" })).toHaveAttribute(
      "href",
      `/teams/${TEAM_ID}`,
    );
    expect(screen.getByRole("link", { name: "All teams" })).toHaveAttribute("href", "/teams");
  });

  it("still shows the members if the team name can't be loaded", async () => {
    fakeGateway({
      "GET /api/teams": () => apiError(500, "INTERNAL", "Something went wrong"),
      [members]: () => json(200, memberList(member(ada, "OWNER"))),
    });
    renderView();

    expect(await screen.findByText(ada.email)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Members" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to teams" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("treats a rejected team id like a team that isn't there", async () => {
    fakeGateway({
      "GET /api/teams": () => json(200, { items: [] }),
      [members]: () => apiError(400, "VALIDATION_FAILED", "Check the request"),
    });
    renderView();

    expect(await screen.findByText(/not a member/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /teams/i })).toHaveAttribute("href", "/teams");
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
  });
});
