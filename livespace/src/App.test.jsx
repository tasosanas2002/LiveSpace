import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { test, expect } from "vitest";
import { Mark } from "./Frontend/Brand";

test("renders the Livespace brand mark", () => {
  render(<Mark title="Livespace" />);
  expect(screen.getByRole("img", { name: "Livespace" })).toBeInTheDocument();
});
