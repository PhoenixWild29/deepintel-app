// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { AmbushMarketMap, type AmbushMarketMapData } from "./AmbushMarketMap";
(globalThis as typeof globalThis & { React: typeof React }).React = React;
afterEach(cleanup);
const BEER_MARKETS: AmbushMarketMapData = {
  order: ["la", "mia"],
  byMarket: {
    la: { label: "Los Angeles", score: 9, brands: [
      { brand: "Modelo", intensity: 5, note: "LAFC partnership" },
      { brand: "Corona", intensity: 4, note: "" },
    ] },
    mia: { label: "Miami", score: 12, brands: [
      { brand: "Modelo", intensity: 5, note: "exclusive cerveza of Inter Miami" },
      { brand: "Corona", intensity: 4, note: "" }, { brand: "Heineken", intensity: 3, note: "" },
    ] },
  },
};
describe("AmbushMarketMap", () => {
  it("ranks beer markets, shows pips, and expands details", async () => {
    render(React.createElement(AmbushMarketMap, { markets: BEER_MARKETS }));
    expect(screen.getByRole("heading", { name: "MARKET BY MARKET" })).toBeTruthy();
    expect(screen.getByText("HEAT 12")).toBeTruthy();
    expect(screen.getAllByRole("img", { name: /of 5 intensity/ })).not.toHaveLength(0);
    const miami = screen.getByRole("button", { name: /Miami/ });
    expect(miami.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(miami);
    expect(miami.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("exclusive cerveza of Inter Miami")).toBeTruthy();
  });
  it("renders the muted empty state", () => {
    render(React.createElement(AmbushMarketMap, { markets: { order: [], byMarket: {} } }));
    expect(screen.getByText("Market presence not yet mapped for this category.")).toBeTruthy();
    expect(screen.queryByText("11 host markets")).toBeNull();
  });
});
