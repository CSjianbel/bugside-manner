import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CasePage } from "@/components/case-page";
import { TicketForm } from "@/components/ticket-form";
import { apiError, CASE_ID, caseView, fakeServer, json, networkFailure, report } from "./helpers";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const ROUTE = "POST /api/cases";
const message = () => screen.getByRole("textbox", { name: "Client's message" });
const email = () => screen.getByRole("textbox", { name: /sender's email/i });
const submit = () => screen.getByRole("button", { name: /investigat/i });

beforeEach(() => push.mockReset());

describe("pasting a ticket", () => {
  it("opens a case with the message and goes to its page", async () => {
    const server = fakeServer({ [ROUTE]: () => json(201, caseView()) });
    const user = userEvent.setup();
    render(<TicketForm />);

    await user.click(message());
    await user.paste("My task is gone.");
    await user.click(submit());

    await waitFor(() => expect(push).toHaveBeenCalledWith(`/cases/${CASE_ID}`));
    expect(server.calls).toEqual([{ route: ROUTE, body: { message: "My task is gone." } }]);
  });

  it("shows the new case at once, and loads it afresh the next time", async () => {
    const server = fakeServer({ [ROUTE]: () => json(201, caseView()) });
    const user = userEvent.setup();
    const form = render(<TicketForm />);
    await user.type(message(), "Help");
    await user.click(submit());
    await waitFor(() => expect(push).toHaveBeenCalled());
    form.unmount();

    const page = render(<CasePage id={CASE_ID} />);
    expect(screen.getByRole("status")).toHaveTextContent("Investigating");
    page.unmount();

    server.routes[`GET /api/cases/${CASE_ID}`] = () =>
      json(200, caseView({ status: "done", report }));
    render(<CasePage id={CASE_ID} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(await screen.findByText(report.summary)).toBeInTheDocument();
  });

  it("sends the sender's email when there is one", async () => {
    const server = fakeServer({ [ROUTE]: () => json(201, caseView()) });
    const user = userEvent.setup();
    render(<TicketForm />);

    await user.type(message(), "Help");
    await user.type(email(), " ada@example.test ");
    await user.click(submit());

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(server.calls[0]!.body).toEqual({ message: "Help", senderEmail: "ada@example.test" });
  });

  it.each([
    ["an empty message", "", "", message, "Paste the client's message."],
    [
      "a message that is too long",
      "x".repeat(20_001),
      "",
      message,
      "This message is too long. Keep it under 20,000 characters.",
    ],
    ["a bad email", "Help", "ada", email, "Enter a valid email address, or leave it empty."],
  ])("refuses %s next to the field", async (_label, text, sender, field, error) => {
    const server = fakeServer({});
    const user = userEvent.setup();
    render(<TicketForm />);

    await user.click(message());
    if (text) await user.paste(text);
    if (sender) await user.type(email(), sender);
    await user.click(submit());

    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription(expect.stringContaining(error));
    expect(field()).toHaveFocus();
    expect(server.calls).toEqual([]);
  });

  it.each([
    ["the server refuses it", () => apiError(413, "This message is too long."), "too long"],
    ["the server can't be reached", networkFailure, "npm run dev:triage"],
    ["the reply makes no sense", () => new Response("<html>", { status: 502 }), "unexpected"],
  ])("keeps the text and can be sent again when %s", async (_label, respond, shown) => {
    const server = fakeServer({ [ROUTE]: respond });
    const user = userEvent.setup();
    render(<TicketForm />);
    await user.type(message(), "Help");

    await user.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent(shown);
    expect(message()).toHaveValue("Help");
    server.routes[ROUTE] = () => json(201, caseView());
    await user.click(submit());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("opens one case when the button is pressed twice", async () => {
    let answer!: (res: Response) => void;
    const server = fakeServer({ [ROUTE]: () => new Promise((resolve) => (answer = resolve)) });
    const user = userEvent.setup();
    render(<TicketForm />);
    await user.type(message(), "Help");

    await user.click(submit());
    await user.click(submit());

    expect(server.calls).toHaveLength(1);
    answer(json(201, caseView()));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  });
});
