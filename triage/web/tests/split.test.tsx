import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { Split } from "@/components/split";

it("names the product in the header, as the way back to the start", () => {
  render(<Split title="Any page">Content</Split>);

  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(within(nav).getByRole("link", { name: "Bugside Manner" })).toHaveAttribute("href", "/");
});
