// @vitest-environment jsdom

import React from "react";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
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
    attribution: {
      pct_correct: 61,
      territory: "US",
      method: "survey",
      reading_date: "2026-07-10",
      sample_size: 400,
    },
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
        id: "pay-mc",
        recordId: "11111111-1111-4111-8111-111111111111",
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
        media_assets: [
          {
            kind: "image",
            url: "https://cdn.test/mastercard.jpg",
            caption: "Mastercard campaign creative",
            source_channel: "press.test",
            verified: false,
            captured_at: "2026-07-16T12:00:00Z",
          },
        ],
        rightsAssessment: {
          strength: "strong",
          reasoning: "Category-exclusive conflict with Visa's financial-services sponsorship.",
          conflictCategory: "financial_services",
          conflictingSponsorshipId: "visa-deal",
          reviewedAt: "2026-08-09T12:00:00Z",
        },
      },
      {
        id: "pay-paypal",
        recordId: "22222222-2222-4222-8222-222222222222",
        ambusher: "PayPal",
        official: "Visa",
        grade: "strong",
        confidence: 0.72,
        usageType: "Platform-led social presence",
        assets: "Creator activity",
        geography: "US",
        platform: "Social",
        headline: "PayPal leads payment-brand engagement",
        summary: "A pending engagement signal.",
        reasoning: "Meaningful mindshare pressure.",
        provenance: [
          {
            channel: "PayPal verified social",
            verified: true,
            note: "Brand-owned posts",
          },
        ],
        corroboration: "Sustained engagement.",
        calibration: "Pending reviewer calibration.",
        reviewState: "pending",
        media_assets: [],
        rightsAssessment: null,
      },
    ],
    activation: {
      headline: "Visa activation",
      assets: "Cashless stadiums",
      landing: "Distribution is winning.",
      quality: "diluted",
      integration_score: 70,
      placement_count: 18,
      reading_date: "2026-07-10",
    },
  },
  {
    id: "apparel",
    label: "APPAREL",
    property: "FIFA World Cup",
    official: "Adidas",
    headlineNum: "30% vs 14%",
    headlineText: "Nike out-buzzed Adidas",
    attribution: null,
    bars: [],
    signals: [{
      id: "app-nike",
      recordId: "33333333-3333-4333-8333-333333333333",
      ambusher: "Nike",
      official: "Adidas",
      grade: "strongest",
      confidence: 0.88,
      usageType: "Athlete-led creative",
      assets: "Brand films",
      geography: "Global",
      platform: "Social",
      headline: "Nike wins attention without official rights",
      summary: "Nike captured more conversation than Adidas.",
      reasoning: "No IP infringement was required to create the association.",
      provenance: [{ channel: "Nike brand channel", verified: true, note: "Owned creative" }],
      corroboration: "Measured across tournament coverage.",
      calibration: "Confusion and rights remain independent.",
      reviewState: "confirmed",
      media_assets: [],
      rightsAssessment: {
        strength: "weak",
        reasoning: "No category-exclusive sponsorship on record matches apparel for this property.",
        conflictCategory: null,
        conflictingSponsorshipId: null,
        reviewedAt: "2026-08-09T12:00:00Z",
      },
    }],
    activation: {
      headline: "Adidas activation",
      assets: "Match ball",
      landing: "Owns the pitch.",
      quality: "at_risk",
      integration_score: null,
      placement_count: null,
    },
  },
];

const LANDSCAPE_CATEGORIES = API_CATEGORIES.map((category) => ({
  category: { id: category.id },
  risk_factor: {
    score: 0,
    level: "LOW",
    raw: 0,
    ceiling: 134,
    breakdown: {},
  },
  watchlist: [],
}));

function mockApiResponse() {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve({ ok: true, json: async () => ({ ok: true }) });
      }
      if (init?.method === "HEAD") return Promise.resolve({ ok: false });
      return Promise.resolve({
        ok: true,
        json: async () => ({
          categories:
            input === "/api/ambush/landscape"
              ? LANDSCAPE_CATEGORIES
              : API_CATEGORIES,
        }),
      });
    })
  );
}

beforeEach(() => {
  mockApiResponse();
  vi.stubGlobal("SpeechSynthesisUtterance", class {
    rate = 1;
    voice: SpeechSynthesisVoice | null = null;
    onend: (() => void) | null = null;
    constructor(public text: string) {}
  });
  vi.stubGlobal("speechSynthesis", {
    getVoices: vi.fn(() => []),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    speak: vi.fn(),
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
  });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AmbushRadar API-backed surface", () => {
  it("renders loading before populating categories returned by the API", async () => {
    let resolveSignals!: (value: {
      json: () => Promise<{ categories: typeof API_CATEGORIES }>;
    }) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input === "/api/ambush/landscape") {
          return Promise.resolve({
            ok: true,
            json: async () => ({ categories: LANDSCAPE_CATEGORIES }),
          });
        }
        return new Promise((resolve) => {
          resolveSignals = resolve;
        });
      })
    );

    render(React.createElement(AmbushRadar));

    expect(screen.getByText("Loading ambush radar…")).toBeTruthy();

    await act(async () => {
      resolveSignals({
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
    expect(fetch).toHaveBeenCalledWith("/api/ambush/landscape");
    expect(
      screen.getByText(
        "COMPETITOR & AMBUSH RADAR · LIVE PIPELINE + SEEDED CASE STUDIES"
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Competitor field not yet mapped for this category. Risk Factor activates when the watchlist is seeded."
      )
    ).toBeTruthy();
  });

  it("keeps the signals surface available when the landscape request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input === "/api/ambush/landscape") {
          return Promise.reject(new Error("Landscape unavailable"));
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({ categories: API_CATEGORIES }),
        });
      })
    );

    render(React.createElement(AmbushRadar));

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
    expect(
      screen.queryByRole("heading", { name: "RISK FACTOR" })
    ).toBeNull();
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
    expect(within(trigger).getByText("CREATIVE CAPTURED")).toBeTruthy();
    expect(within(dialog).getByText("CAPTURED CREATIVE")).toBeTruthy();
    expect(within(dialog).getByRole("img", { name: "Mastercard campaign creative" })).toBeTruthy();
    expect(
      within(dialog).queryByRole("button", { name: "Confirm ambush" })
    ).toBeNull();
    expect(
      within(dialog).queryByRole("button", { name: "Dismiss" })
    ).toBeNull();

    await user.tab();
    expect(document.activeElement).toBe(closeButton);

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(closeButton);

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("reviews a pending signal and replaces the actions with its resolved badge", async () => {
    let resolveReview!: (value: {
      ok: boolean;
      json: () => Promise<{ ok: boolean }>;
    }) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((_input: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          return new Promise((resolve) => {
            resolveReview = resolve;
          });
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({
            categories:
              _input === "/api/ambush/landscape"
                ? LANDSCAPE_CATEGORIES
                : API_CATEGORIES,
          }),
        });
      })
    );
    const user = userEvent.setup();
    render(React.createElement(AmbushRadar));

    const trigger = await screen.findByRole("button", {
      name: /PayPal leads payment-brand engagement/i,
    });
    await user.click(trigger);

    const dialog = screen.getByRole("dialog", {
      name: /PayPal leads payment-brand engagement/i,
    });
    expect(within(dialog).queryByText("CAPTURED CREATIVE")).toBeNull();
    const confirm = within(dialog).getByRole("button", {
      name: "Confirm ambush",
    });
    const dismiss = within(dialog).getByRole("button", { name: "Dismiss" });

    await user.click(confirm);

    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    expect((dismiss as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      resolveReview({ ok: true, json: async () => ({ ok: true }) });
    });

    await waitFor(() => {
      expect(
        within(dialog).queryByRole("button", { name: "Confirm ambush" })
      ).toBeNull();
    });
    expect(
      within(dialog).queryByRole("button", { name: "Dismiss" })
    ).toBeNull();
    expect(within(dialog).getAllByText("HUMAN-CONFIRMED")).toHaveLength(2);
    expect(within(dialog).getByText("Review recorded.")).toBeTruthy();
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Close" })
    );
    expect(fetch).toHaveBeenCalledWith(
      "/api/ambush/signals/22222222-2222-4222-8222-222222222222",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm" }),
      }
    );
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

  it("snapshots the independent Nike axes without legal-conclusion language", async () => {
    const user = userEvent.setup();
    render(React.createElement(AmbushRadar));
    await user.click(await screen.findByRole("button", {
      name: "APPAREL: Adidas versus the field",
    }));
    const trigger = screen.getByRole("button", {
      name: /Nike wins attention without official rights/i,
    });
    const axes = within(trigger).getByTestId("signal-axes-app-nike");
    const copy = {
      confusionAxis: within(axes).getByText("CONFUSION / TIMING").textContent,
      confusionGrade: within(axes).getByText("STRONGEST SIGNAL").textContent,
      rightsAxis: within(axes).getByText("RIGHTS CONFLICT").textContent,
      rightsStrength: within(axes).getByText("weak").textContent,
      rightsReason: within(axes).getByText(/No category-exclusive sponsorship on record/).textContent,
    };
    expect(copy).toMatchInlineSnapshot(`
      {
        "confusionAxis": "CONFUSION / TIMING",
        "confusionGrade": "STRONGEST SIGNAL",
        "rightsAxis": "RIGHTS CONFLICT",
        "rightsReason": "No category-exclusive sponsorship on record matches apparel for this property.",
        "rightsStrength": "weak",
      }
    `);

    await user.click(trigger);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\b(illegal|infringement|violation)\b/i);
    expect(screen.getByText(/no protected-IP use was required/i)).toBeTruthy();
  });

  it("shows survey attribution and the no-reading fallback by category", async () => {
    const user = userEvent.setup();
    render(React.createElement(AmbushRadar));

    expect(await screen.findByText("ATTRIBUTION (SURVEY)")).toBeTruthy();
    expect(screen.getByText("61%")).toBeTruthy();
    expect(screen.getByText("survey, US, 2026-07-10, n=400")).toBeTruthy();
    expect(screen.getByText("SHARE OF VOICE (LIVE PROXY)")).toBeTruthy();

    await user.click(screen.getByRole("button", {
      name: "APPAREL: Adidas versus the field",
    }));
    expect(screen.getByText("No survey attribution reading yet for this category.")).toBeTruthy();
    expect(screen.queryByText("ATTRIBUTION (SURVEY)")).toBeNull();
  });

  it("shows activation metrics when present and omits null metrics", async () => {
    const user = userEvent.setup();
    render(React.createElement(AmbushRadar));

    expect(await screen.findByText("70/100")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Integration score" }).getAttribute("aria-valuenow")).toBe("70");
    expect(screen.getByText("OBSERVED PLACEMENTS").nextElementSibling?.textContent).toBe("18");

    await user.click(screen.getByRole("button", { name: "APPAREL: Adidas versus the field" }));
    expect(screen.queryByText("INTEGRATION SCORE")).toBeNull();
    expect(screen.queryByText("OBSERVED PLACEMENTS")).toBeNull();
  });

  it("opens, plays, pauses, and closes the guided tour", async () => {
    const user = userEvent.setup();
    render(React.createElement(AmbushRadar));

    await user.click(await screen.findByRole("button", { name: "GUIDED TOUR" }));
    expect(screen.getByRole("region", { name: "Guided tour player" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Play guided tour" }));
    expect(await screen.findByRole("button", { name: "Pause guided tour" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Close guided tour" }));
    expect(screen.queryByRole("region", { name: "Guided tour player" })).toBeNull();
  });
});
