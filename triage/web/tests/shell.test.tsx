import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { Shell } from "@/components/shell";

it("names the product in the header, as the way back to the start", () => {
  render(<Shell title="Any page">Content</Shell>);

  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(within(nav).getByRole("link", { name: "Bugside Manner" })).toHaveAttribute("href", "/");
});
