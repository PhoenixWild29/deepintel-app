// @vitest-environment jsdom

import React from "react";
import {
  act,
  cleanup,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AmbushRadar from "./AmbushRadar";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

const API_CATEGORIES = [
  {
    id: "payments",
    label: "PAYMENTS",
    property: "FIFA World Cup 2026",
    official: "Visa",
    headlineNum: "12.9%",
    headlineText: "share of voice captured by a non-sponsor",
    bars: [
      {
        label: "Visa, official",
        value: "Rights held",
        widthPct: 23,
        side: "official",
      },
    ],
    signals: [
      {
        id: "signal-uuid",
        ambusher: "Mastercard",
        official: "Visa",
        grade: "strongest",
        confidence: 0.91,
        usageType: "Decentralized bank spend-race",
        assets: "Travel packages",
        geography: "MENA",
        platform: "Retail-bank co-marketing",
        headline:
          "Mastercard drives World Cup spend-races through local banks",
        summary: "A coordinated partner-bank campaign.",
        reasoning: "Sustained and coordinated.",
        provenance: [
          {
            channel: "Riad Bank campaign site",
            verified: true,
            note: "Partner-bank owned page",
          },
        ],
        corroboration: "Multiple partner banks.",
        calibration: "Strongest-grade exemplar.",
        reviewState: "confirmed",
      },
    ],
    activation: {
      headline: "Visa activation",
      assets: "Cashless stadiums",
      landing: "Distribution is winning.",
      quality: "diluted",
    },
  },
  {
    id: "apparel",
    label: "APPAREL",
    property: "FIFA World Cup",
    official: "Adidas",
    headlineNum: "30% vs 14%",
    headlineText: "Nike out-buzzed Adidas",
    bars: [],
    signals: [],
    activation: {
      headline: "Adidas activation",
      assets: "Match ball",
      landing: "Owns the pitch.",
      quality: "at_risk",
    },
  },
];

function mockApiResponse() {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      json: async () => ({ categories: API_CATEGORIES }),
    })
  );
}

beforeEach(() => mockApiResponse());

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AmbushRadar API-backed surface", () => {
  it("renders loading before populating categories returned by the API", async () => {
    let resolveFetch!: (value: {
      json: () => Promise<{ categories: typeof API_CATEGORIES }>;
    }) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          })
      )
    );

    render(React.createElement(AmbushRadar));

    expect(screen.getByText("Loading ambush radar…")).toBeTruthy();

    await act(async () => {
      resolveFetch({
        json: async () => ({ categories: API_CATEGORIES }),
      });
    });

    expect(
      await screen.findByRole("button", {
        name: "PAYMENTS: Visa versus the field",
      })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Mastercard drives World Cup spend-races through local banks"
      )
    ).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith("/api/ambush/signals");
  });

  it("traps focus in the signal dialog, closes on Escape, and restores focus", async () => {
    const user = userEvent.setup();
    render(React.createElement(AmbushRadar));

    const trigger = await screen.findByRole("button", {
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

    const payments = await screen.findByRole("button", {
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
