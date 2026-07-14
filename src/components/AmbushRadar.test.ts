// @vitest-environment jsdom

import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import AmbushRadar from "./AmbushRadar";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

afterEach(() => cleanup());

describe("AmbushRadar accessibility", () => {
  it("traps focus in the signal dialog, closes on Escape, and restores focus", async () => {
    const user = userEvent.setup();
    render(React.createElement(AmbushRadar));

    const trigger = screen.getByRole("button", {
      name: /Mastercard drives World Cup spend-races through local banks/i,
    });

    await user.click(trigger);

    const dialog = screen.getByRole("dialog", {
      name: /Mastercard drives World Cup spend-races through local banks/i,
    });
    const closeButton = within(dialog).getByRole("button", { name: "Close" });

    expect(document.activeElement).toBe(closeButton);

    await user.tab();
    expect(document.activeElement).toBe(closeButton);

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(closeButton);

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("exposes clean category names and pressed state", async () => {
    const user = userEvent.setup();
    render(React.createElement(AmbushRadar));

    const payments = screen.getByRole("button", {
      name: "PAYMENTS: Visa versus the field",
    });
    const apparel = screen.getByRole("button", {
      name: "APPAREL: Adidas versus the field",
    });

    expect(payments.getAttribute("aria-pressed")).toBe("true");
    expect(apparel.getAttribute("aria-pressed")).toBe("false");

    await user.click(apparel);

    expect(payments.getAttribute("aria-pressed")).toBe("false");
    expect(apparel.getAttribute("aria-pressed")).toBe("true");
  });
});
